/**
 * Upload engine — the global, UI-free owner of every upload job.
 *
 * Two upload kinds share one pipeline: 'quickshare' creates a PUBLIC
 * folder at the account root first, so the share link is known before the
 * first byte is sent (the upload endpoint would otherwise auto-create one
 * folder PER FILE); 'manager' targets the folder already open in the file
 * manager.
 *
 * Jobs snapshot everything they need at enqueue time (token, account,
 * destination, upload URL + region) so account switches, navigations and
 * preference changes never disturb a running upload — that's what makes
 * parallel multi-account uploads safe.
 *
 * Scheduling: GLOBAL_IN_FLIGHT / JOB_IN_FLIGHT caps with round-robin
 * between jobs, so a huge job never starves a small one.
 *
 * Per-file lifecycle: queued -> uploading -> processing (100% sent, the
 * server is still finalizing the file) -> done | failed | cancelled.
 *
 * File handles cannot survive a reload: a beforeunload guard warns while
 * any job is active; leaving anyway loses the uploads — by design.
 *
 * Stall watchdog: XHR has no timeout of its own, so a silently dead
 * connection is killed after STALL_UPLOAD_MS without progress
 * (STALL_PROCESSING_MS while finalizing) and retried as transient.
 *
 * Events (onUploadEvent): 'changed' (re-render), 'progress' (high frequency,
 * unthrottled — the UI coalesces with requestAnimationFrame), 'completed'
 * (terminal state).
 */
import { createFolder } from '../services/contents.js';
import { unreachableText } from '../services/api.js';
import { resolveUploadUrl, pinnedUploadRegion } from './uploadRegions.js';
import { accountDisplayName, accountIconUrl } from '../accounts/identity.js';
import { invalidateListingCache } from '../files/listingCache.js';

const GLOBAL_IN_FLIGHT = 6;
const JOB_IN_FLIGHT = 3;
const MAX_AUTO_RETRIES = 2;
const RETRY_DELAYS_MS = [2_000, 5_000];
const SPEED_WINDOW_MS = 3_000;
const STALL_UPLOAD_MS = 60_000; // no progress event for this long → the connection is dead
const STALL_PROCESSING_MS = 180_000; // server finalization taking this long → never coming back
const WATCHDOG_TICK_MS = 15_000;

// A single-file quick share hands out the file's own link; anything else the
// folder link. Kill-switch: flip to false to always share the folder.
const QUICKSHARE_FILE_SHARE = true;

let jobSeq = 0;
let fileSeq = 0;
const jobs = new Map();

const listeners = { changed: new Set(), progress: new Set(), completed: new Set() };

export function onUploadEvent(event, callback) {
  listeners[event]?.add(callback);
  return () => listeners[event]?.delete(callback);
}

function emit(event, job) {
  for (const callback of listeners[event] ?? []) {
    try {
      callback(job);
    } catch (error) {
      console.error(`[uploads] ${event} listener failed:`, error);
    }
  }
}

export function listJobs() {
  return [...jobs.values()];
}

/**
 * Pure read, safe to call at any frequency — the tray calls it on every
 * animation frame and a 1s ticker, so clocks and stalled speeds stay
 * truthful between progress events.
 */
export function jobStats(job) {
  const now = Date.now();
  let bytesDone = 0;
  let uploadingCount = 0;
  let processingCount = 0;
  for (const entry of job.files) {
    bytesDone += entry.state === 'done' ? entry.size : entry.loaded;
    if (entry.state === 'uploading') uploadingCount++;
    else if (entry.state === 'processing') processingCount++;
  }

  const elapsedMs = job.startedAt != null ? (job.finishedAt ?? now) - job.startedAt : 0;

  // Samples age out even without new events, so a stalled transfer decays
  // to 0 on the next tick instead of freezing at its last rate.
  const cutoff = now - SPEED_WINDOW_MS;
  while (job.speedSamples.length > 1 && job.speedSamples[0].t < cutoff) job.speedSamples.shift();
  let speed = 0;
  const first = job.speedSamples[0];
  const last = job.speedSamples[job.speedSamples.length - 1];
  if (first && last && last.t > first.t) {
    // Clamp: a retry resetting entry.loaded makes bytes non-monotonic.
    speed = Math.max(0, ((last.bytes - first.bytes) / (last.t - first.t)) * 1000);
  }

  const avgSpeed = elapsedMs > 0 ? (bytesDone / elapsedMs) * 1000 : 0;
  const remainingBytes = Math.max(0, job.totalBytes - bytesDone);
  const ratio =
    job.totalBytes > 0
      ? Math.min(1, bytesDone / job.totalBytes)
      : job.totalCount > 0
        ? (job.doneCount + job.failedCount + job.cancelledCount) / job.totalCount
        : 0;

  return {
    ratio,
    bytesDone,
    remainingBytes,
    speed,
    avgSpeed,
    elapsedMs,
    etaSeconds: speed > 0 && remainingBytes > 0 ? remainingBytes / speed : null,
    uploadingCount,
    processingCount,
  };
}

function pushSample(job) {
  let bytesDone = 0;
  for (const entry of job.files) bytesDone += entry.state === 'done' ? entry.size : entry.loaded;
  job.speedSamples.push({ t: Date.now(), bytes: bytesDone });
}

/**
 * Share target of a quick-share job (single source of truth for the tray
 * and the success modal): a job holding exactly ONE file shares the FILE's
 * own page (its share code, uuid fallback); anything else shares the created
 * folder. The containing folder always exists either way — it's where the
 * access settings live.
 */
export function shareTargetFor(job) {
  const single = job?.totalCount === 1 ? job.files[0] : null;
  if (QUICKSHARE_FILE_SHARE && single?.state === 'done' && single.contentId) {
    return { kind: 'file', url: `/d/${single.contentCode ?? single.contentId}` };
  }
  if (job?.folderCode) return { kind: 'folder', url: `/d/${job.folderCode}` };
  if (job?.folderId) return { kind: 'folder', url: `/d/${job.folderId}` };
  return { kind: 'folder', url: null };
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '0:00';
  const seconds = Math.floor(ms / 1000);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

/**
 * Create an upload job. kind 'manager' requires folderId (folderName is
 * display-only); kind 'quickshare' only needs the account — the destination
 * folder is created during the 'preparing' phase. Returns null when there
 * is nothing to upload.
 */
export function enqueueUpload({ kind, account, folderId = null, folderName = null, files }) {
  const list = [...(files ?? [])].filter((file) => file instanceof File);
  if (list.length === 0 || !account?.token) return null;

  const job = {
    id: `up-${++jobSeq}`,
    kind,
    // Account snapshot: uploads must survive account switches and removals.
    accountId: account.id,
    accountName: accountDisplayName(account),
    accountIcon: accountIconUrl(account),
    accountTier: account.tier,
    token: account.token,
    rootFolder: account.rootFolder,
    // Upload routing snapshotted at enqueue (uploadRegions.js): a mid-job
    // preference change only affects jobs enqueued afterwards.
    uploadUrl: resolveUploadUrl(),
    uploadRegion: pinnedUploadRegion(),
    folderId,
    folderName,
    folderCode: null,
    state: kind === 'quickshare' ? 'preparing' : 'running',
    error: null,
    cancelRequested: false,
    successShown: false, // the quick-share success modal opens only once
    files: list.map((file) => ({
      id: `uf-${++fileSeq}`,
      file,
      name: file.name,
      size: file.size,
      loaded: 0,
      state: 'queued',
      error: null,
      apiStatus: null,
      retries: 0,
      notBefore: 0,
      lastProgressAt: 0,
      xhr: null,
      server: null,
      md5: null,
      contentId: null,
      contentCode: null,
    })),
    totalBytes: list.reduce((sum, file) => sum + file.size, 0),
    totalCount: list.length,
    doneCount: 0,
    failedCount: 0,
    cancelledCount: 0,
    createdAt: Date.now(),
    startedAt: null, // first byte of the first file (prep time excluded)
    finishedAt: null,
    speedSamples: [],
  };

  jobs.set(job.id, job);
  emit('changed', job);

  if (kind === 'quickshare') prepareQuickShare(job, 0);
  else pump();

  return job;
}

/**
 * The quick-share destination: a fresh PUBLIC folder at the account root.
 * A failure here is retried once, then the job fails — retryJob() re-runs
 * this whole preparation (the File handles are still held, so the user
 * never re-selects).
 */
async function prepareQuickShare(job, attempt) {
  if (job.state !== 'preparing') return; // cancelled during the retry wait
  try {
    const data = await createFolder(job.token, job.rootFolder, undefined, true);
    // The root listing is now stale; invalidate before the cancel check — a
    // job cancelled mid-creation still leaves the (empty) folder on the account.
    invalidateListingCache();
    if (job.state !== 'preparing') return;
    job.folderId = data.id;
    job.folderCode = data.code;
    job.folderName = data.name;
    job.state = 'running';
    emit('changed', job);
    pump();
  } catch (error) {
    if (job.state !== 'preparing') return;
    const transient = error.kind === 'transient' || error.kind === 'rateLimit';
    if (transient && attempt < 1) {
      setTimeout(() => prepareQuickShare(job, attempt + 1), 3_000);
      return;
    }
    job.error = error.kind === 'transient'
      ? unreachableText().short
      : error.apiStatus && error.apiStatus !== 'error-noResponse' ? error.apiStatus : error.message;
    job.state = 'failed';
    job.finishedAt = Date.now();
    emit('changed', job);
    emit('completed', job);
  }
}

let rrCursor = 0;

const inFlightGlobal = () =>
  [...jobs.values()].reduce((sum, job) => sum + inFlightForJob(job), 0);

const inFlightForJob = (job) =>
  job.files.reduce((sum, entry) => sum + (entry.state === 'uploading' || entry.state === 'processing' ? 1 : 0), 0);

const nextQueued = (job) => {
  const now = Date.now();
  return job.files.find((entry) => entry.state === 'queued' && entry.notBefore <= now) ?? null;
};

function pickNextJob() {
  const running = [...jobs.values()].filter((job) => job.state === 'running');
  for (let scans = 0; scans < running.length; scans++) {
    rrCursor = (rrCursor + 1) % running.length;
    const job = running[rrCursor];
    if (inFlightForJob(job) < JOB_IN_FLIGHT && nextQueued(job)) return job;
  }
  return null;
}

function pump() {
  // Bounded by design: each iteration either starts a file or returns.
  while (inFlightGlobal() < GLOBAL_IN_FLIGHT) {
    const job = pickNextJob();
    if (!job) break;
    const entry = nextQueued(job);
    if (!entry) break; // defensive: pickNextJob already checked
    startFile(job, entry);
  }
  syncWatchdog();
}

let watchdog = null;

function checkStalls() {
  const now = Date.now();
  for (const job of jobs.values()) {
    if (job.state !== 'running') continue;
    for (const entry of job.files) {
      if (entry.state === 'uploading' && now - entry.lastProgressAt > STALL_UPLOAD_MS) {
        killStalled(job, entry, 'Connection stalled');
      } else if (entry.state === 'processing' && now - entry.lastProgressAt > STALL_PROCESSING_MS) {
        killStalled(job, entry, 'The server took too long to finalize the file');
      }
    }
  }
}

/** Settle as transient FIRST, then abort: the late abort event finds the entry already settled and is ignored. */
function killStalled(job, entry, error) {
  const xhr = entry.xhr;
  settleFile(job, entry, { ok: false, error, httpStatus: 0 });
  xhr?.abort();
}

function syncWatchdog() {
  if (inFlightGlobal() > 0 && watchdog == null) {
    watchdog = setInterval(checkStalls, WATCHDOG_TICK_MS);
  } else if (inFlightGlobal() === 0 && watchdog != null) {
    clearInterval(watchdog);
    watchdog = null;
  }
}

// XHR, not fetch: fetch has no upload-progress events.

function startFile(job, entry) {
  if (job.state !== 'running' || entry.state !== 'queued') return;
  entry.state = 'uploading';
  entry.error = null;
  entry.apiStatus = null;
  entry.loaded = 0;
  entry.lastProgressAt = Date.now();

  const xhr = new XMLHttpRequest();
  entry.xhr = xhr;

  // Field order matters: metadata first, the file last.
  const form = new FormData();
  form.append('token', job.token);
  form.append('folderId', job.folderId);
  if (entry.file.lastModified > 0) form.append('modTime', String(Math.floor(entry.file.lastModified / 1000)));
  form.append('file', entry.file, entry.name);

  xhr.upload.addEventListener('progress', (event) => {
    if (entry.state !== 'uploading' && entry.state !== 'processing') return;
    entry.lastProgressAt = Date.now(); // any event proves liveness — before the lengthComputable guard
    if (!event.lengthComputable) return;
    if (job.startedAt == null) job.startedAt = Date.now();
    entry.loaded = Math.min(event.loaded, entry.size);
    // All bytes are on the wire — the server is still finalizing the file:
    // the processing phase. A structural transition: re-render (once per
    // file), not a patch.
    if (entry.loaded >= entry.size && entry.size > 0 && entry.state === 'uploading') {
      entry.state = 'processing';
      emit('changed', job);
    }
    pushSample(job);
    emit('progress', job);
  });

  xhr.addEventListener('load', () => {
    let result = null;
    try {
      result = JSON.parse(xhr.responseText);
    } catch {
      /* a proxy/gateway error page is not JSON */
    }
    if (xhr.status >= 200 && xhr.status < 300 && result?.status === 'ok') {
      settleFile(job, entry, { ok: true, data: result.data ?? {} });
    } else {
      const apiStatus = result?.status ?? null;
      // error-limits carries a human-readable explanation in data.
      const message = (typeof result?.data === 'string' && result.data) || apiStatus || `HTTP ${xhr.status}`;
      settleFile(job, entry, { ok: false, error: message, apiStatus, httpStatus: xhr.status });
    }
  });
  xhr.addEventListener('error', () => settleFile(job, entry, { ok: false, error: 'Network error', httpStatus: 0 }));
  xhr.addEventListener('abort', () => settleFile(job, entry, { cancelled: true }));

  xhr.open('POST', job.uploadUrl);
  xhr.send(form);
  emit('changed', job);
}

/**
 * Transient = worth an automatic retry (network down, 5xx, 429). Other
 * statuses (error-limits, error-notOwner, ...) are fatal — re-sending the
 * same bytes would fail the same way.
 */
const isTransient = ({ apiStatus, httpStatus }) =>
  apiStatus == null || httpStatus === 0 || httpStatus === 429 || httpStatus >= 500;

function settleFile(job, entry, outcome) {
  // Late events (an abort landing after a job-level cancel) find the entry
  // already settled and are ignored.
  if (entry.state !== 'uploading' && entry.state !== 'processing') return;
  entry.xhr = null;

  if (outcome.cancelled || job.cancelRequested) {
    entry.state = 'cancelled';
  } else if (outcome.ok) {
    entry.state = 'done';
    entry.loaded = entry.size;
    entry.server = Array.isArray(outcome.data.servers) ? (outcome.data.servers[0] ?? null) : null;
    entry.md5 = outcome.data.md5 ?? null;
    entry.contentId = outcome.data.id ?? null;
    entry.contentCode = outcome.data.code ?? null;
  } else if (isTransient(outcome) && entry.retries < MAX_AUTO_RETRIES) {
    entry.retries++;
    entry.loaded = 0;
    entry.state = 'queued';
    entry.notBefore = Date.now() + (RETRY_DELAYS_MS[entry.retries - 1] ?? 5_000);
    job.speedSamples.length = 0; // bytes no longer grow monotonically after the reset
    setTimeout(() => pump(), RETRY_DELAYS_MS[entry.retries - 1] ?? 5_000);
  } else {
    entry.state = 'failed';
    entry.error = outcome.error;
    entry.apiStatus = outcome.apiStatus ?? null;
  }

  recount(job);
  emit('changed', job);
  pump();
  maybeFinalize(job);
}

function recount(job) {
  job.doneCount = 0;
  job.failedCount = 0;
  job.cancelledCount = 0;
  for (const entry of job.files) {
    if (entry.state === 'done') job.doneCount++;
    else if (entry.state === 'failed') job.failedCount++;
    else if (entry.state === 'cancelled') job.cancelledCount++;
  }
}

function maybeFinalize(job) {
  if (job.state !== 'running') return;
  const pending = job.files.some(
    (entry) => entry.state === 'queued' || entry.state === 'uploading' || entry.state === 'processing'
  );
  if (pending) return;
  job.finishedAt = Date.now();
  job.state = job.cancelRequested ? 'cancelled' : job.doneCount > 0 ? 'done' : 'failed';
  // Files landed in the destination folder: drop any cached listing of it.
  // (The manager's own 'completed' handler reloads only while it is still
  // viewing that folder — this covers every other case, e.g. the user
  // navigated away mid-upload.)
  if (job.doneCount > 0) invalidateListingCache();
  emit('changed', job);
  emit('completed', job);
}

/** Cancel everything still in flight or queued — already-done files stay done. */
export function cancelJob(jobId) {
  const job = jobs.get(jobId);
  if (!job || (job.state !== 'running' && job.state !== 'preparing')) return;
  job.cancelRequested = true;
  job.state = 'cancelled';
  job.finishedAt = Date.now();
  for (const entry of job.files) {
    if (entry.state === 'queued') entry.state = 'cancelled';
    else if (entry.state === 'uploading' || entry.state === 'processing') entry.xhr?.abort();
  }
  recount(job);
  if (job.doneCount > 0) invalidateListingCache(); // a partially-done job still changed the folder
  emit('changed', job);
  emit('completed', job);
  pump(); // freed global slots: other jobs may start
}

export function cancelFile(jobId, fileId) {
  const job = jobs.get(jobId);
  const entry = job?.files.find((file) => file.id === fileId);
  if (!job || !entry) return;
  if (entry.state === 'queued') entry.state = 'cancelled';
  else if (entry.state === 'uploading' || entry.state === 'processing') entry.xhr?.abort();
  else return;
  recount(job);
  emit('changed', job);
  pump();
  maybeFinalize(job);
}

/**
 * Re-run whatever can be re-run: a failed quick-share preparation starts
 * over, otherwise failed/cancelled files are re-queued (auto-retry budget
 * reset). The File handles are still held, so the user never re-selects.
 */
export function retryJob(jobId) {
  const job = jobs.get(jobId);
  if (!job || job.state === 'running' || job.state === 'preparing') return;

  if (job.kind === 'quickshare' && !job.folderId) {
    job.state = 'preparing';
    job.error = null;
    job.cancelRequested = false;
    job.finishedAt = null;
    emit('changed', job);
    prepareQuickShare(job, 0);
    return;
  }

  let requeued = 0;
  for (const entry of job.files) {
    if (entry.state !== 'failed' && entry.state !== 'cancelled') continue;
    entry.state = 'queued';
    entry.error = null;
    entry.apiStatus = null;
    entry.loaded = 0;
    entry.retries = 0;
    entry.notBefore = 0;
    requeued++;
  }
  if (requeued === 0) return;
  job.speedSamples.length = 0;
  job.state = 'running';
  job.cancelRequested = false;
  job.finishedAt = null;
  recount(job);
  emit('changed', job);
  pump();
}

export function retryFile(jobId, fileId) {
  const job = jobs.get(jobId);
  const entry = job?.files.find((file) => file.id === fileId);
  if (!job || !entry || (entry.state !== 'failed' && entry.state !== 'cancelled')) return;
  entry.state = 'queued';
  entry.error = null;
  entry.apiStatus = null;
  entry.loaded = 0;
  entry.retries = 0;
  entry.notBefore = 0;
  job.speedSamples.length = 0;
  if (job.state === 'done' || job.state === 'failed' || job.state === 'cancelled') {
    job.state = 'running';
    job.cancelRequested = false;
    job.finishedAt = null;
  }
  recount(job);
  emit('changed', job);
  pump();
}

export function clearJob(jobId) {
  const job = jobs.get(jobId);
  if (!job || job.state === 'running' || job.state === 'preparing') return;
  jobs.delete(jobId);
  emit('changed', job);
}

export function clearFinishedJobs() {
  for (const job of [...jobs.values()]) {
    if (job.state !== 'running' && job.state !== 'preparing') jobs.delete(job.id);
  }
  emit('changed', null);
}

/**
 * Files from a drop event, with directories cleanly rejected (recursive
 * folder upload is a later iteration). dataTransfer.items knows what is a
 * directory; dataTransfer.files does not — a dropped folder shows up there
 * as a bogus 0-byte "file" that would create junk on the account.
 */
export function filesFromDrop(dataTransfer) {
  const files = [];
  let skippedFolders = 0;
  const items = [...(dataTransfer?.items ?? [])];
  if (items.length > 0 && typeof items[0]?.webkitGetAsEntry === 'function') {
    for (const item of items) {
      if (item.kind !== 'file') continue;
      if (item.webkitGetAsEntry()?.isDirectory) {
        skippedFolders++;
        continue;
      }
      const file = item.getAsFile();
      if (file) files.push(file);
    }
    return { files, skippedFolders };
  }
  return { files: [...(dataTransfer?.files ?? [])], skippedFolders: 0 };
}

window.addEventListener('beforeunload', (event) => {
  const active = [...jobs.values()].some((job) => job.state === 'running' || job.state === 'preparing');
  if (!active) return;
  event.preventDefault();
  event.returnValue = '';
});
