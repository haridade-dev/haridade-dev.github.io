/**
 * Upload tray — the global upload UI, mounted once by the shell and living
 * outside #page, so uploads stay visible and keep running across navigation.
 *
 * Structural changes (new job, state transitions, file settles) re-render the
 * panel; byte progress is patched in place on every animation frame (the
 * engine's 'progress' events are unthrottled) and a 1s ticker keeps clocks,
 * ETAs and stalled speeds truthful between events; re-renders preserve list
 * scroll and keyboard focus. While expanded it joins the layer stack
 * (Escape/browser Back collapse it, popups stack above).
 *
 * The bottom-right corner is shared with the back-to-top FAB: body classes
 * (upload-tray-visible / upload-tray-expanded) let the CSS shift it above
 * the pill and hide it while the panel is open.
 */
import { escapeHtml, formatBytes, formatCount, icon, refreshIcons } from '../core/dom.js';
import { pushLayer, removeLayer, layerZ } from '../core/layers.js';
import { toast } from '../ui/toast.js';
import { getAccount } from '../accounts/accountStore.js';
import {
  listJobs,
  jobStats,
  formatDuration,
  cancelJob,
  cancelFile,
  retryJob,
  retryFile,
  clearJob,
  clearFinishedJobs,
  onUploadEvent,
  shareTargetFor,
} from './uploadService.js';
import { openQuickShareSuccess } from './quickShareSuccess.js';

const STATE_BADGES = {
  preparing: { label: 'Preparing', classes: 'bg-slate-500/10 text-slate-300 ring-white/15' },
  running: { label: 'Uploading', classes: 'bg-brand-500/10 text-brand-300 ring-brand-500/25' },
  done: { label: 'Complete', classes: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25' },
  failed: { label: 'Failed', classes: 'bg-red-500/10 text-red-300 ring-red-500/25' },
  cancelled: { label: 'Cancelled', classes: 'bg-slate-500/10 text-slate-400 ring-white/15' },
};

const FILE_ROW_CAP = 8; // in-flight + failed rows rendered per job

let root = null;
let expanded = false;
let layer = null;
const expandedJobs = new Set();
let ticker = null;
let rafId = 0;
const pendingProgress = new Set();

const isActive = (job) => job.state === 'running' || job.state === 'preparing';
const hasFailedFiles = (job) => job.failedCount > 0 || job.cancelledCount > 0;

function jobHref(job) {
  if (job.folderCode) return `/d/${job.folderCode}`;
  if (job.folderId) return `/d/${job.folderId}`;
  return null;
}

function accountChipHtml(job) {
  const removed = !getAccount(job.accountId);
  return `
    <span class="flex min-w-0 items-center gap-1.5 rounded-full bg-white/5 py-0.5 pl-0.5 pr-2 ring-1 ring-white/10 ${removed ? 'opacity-60' : ''}"
          title="${escapeHtml(job.accountName)}${removed ? ' (removed from this device)' : ''}">
      <img src="${job.accountIcon}" alt="" class="size-4 shrink-0 rounded-full" />
      <span class="max-w-24 truncate text-[10px] font-medium text-slate-300">${escapeHtml(job.accountName)}${removed ? ' (removed)' : ''}</span>
    </span>`;
}

/** Pinned-upload-proxy chip: a region pinned in the profile preferences stays
    visible on the card while it applies — a temporary pin must not be
    silently forgotten. */
function regionChipHtml(job) {
  if (!job.uploadRegion) return '';
  return `
    <span class="flex min-w-0 items-center gap-1 rounded-full bg-sky-500/10 py-0.5 pl-1.5 pr-2 ring-1 ring-sky-500/25"
          title="Upload proxy pinned in the profile preferences: ${escapeHtml(job.uploadRegion.host)}">
      ${icon('globe', 'size-3 shrink-0 text-sky-300')}
      <span class="max-w-28 truncate text-[10px] font-medium text-sky-200">${escapeHtml(job.uploadRegion.label)}</span>
    </span>`;
}

/** Plain-text stats line (templates escape it, in-place updates textContent it). */
function statsLine(job, stats) {
  const parts = [];
  if (job.state === 'running') {
    // Every byte is on the wire but the server is still finalizing files:
    // say so, or the job looks stalled at 100%.
    if (stats.processingCount > 0 && stats.uploadingCount === 0) {
      parts.push(`Processing on the server… (${formatCount(stats.processingCount)} file${stats.processingCount > 1 ? 's' : ''})`);
      parts.push(`elapsed ${formatDuration(stats.elapsedMs)}`);
      return parts.join(' · ');
    }
    if (stats.speed > 0) parts.push(`${formatBytes(stats.speed)}/s`);
    if (stats.avgSpeed > 0) parts.push(`avg ${formatBytes(stats.avgSpeed)}/s`);
    if (stats.etaSeconds != null) parts.push(`ETA ${formatDuration(stats.etaSeconds * 1000)}`);
    parts.push(`elapsed ${formatDuration(stats.elapsedMs)}`);
    parts.push(`${formatCount(job.doneCount)}/${formatCount(job.totalCount)} files`);
    if (stats.processingCount > 0) parts.push(`${formatCount(stats.processingCount)} processing`);
  } else {
    parts.push(`${formatCount(job.doneCount)} file${job.doneCount === 1 ? '' : 's'}`);
    parts.push(formatBytes(stats.bytesDone));
    if (stats.elapsedMs > 0) parts.push(`in ${formatDuration(stats.elapsedMs)}`);
    if (stats.avgSpeed > 0) parts.push(`avg ${formatBytes(stats.avgSpeed)}/s`);
    const servers = [...new Set(job.files.filter((f) => f.state === 'done' && f.server).map((f) => f.server))];
    if (servers.length > 0) parts.push(servers.join(', '));
  }
  return parts.join(' · ');
}

function aggregateRatio(jobs) {
  const active = jobs.filter(isActive);
  const done = active.reduce((sum, job) => sum + jobStats(job).bytesDone, 0);
  const total = active.reduce((sum, job) => sum + job.totalBytes, 0);
  return total > 0 ? done / total : 0;
}

function fileRowHtml(entry) {
  const ratio = entry.size > 0 ? entry.loaded / entry.size : 0;
  let status;
  if (entry.state === 'processing') {
    status = `<span class="flex items-center gap-1 text-brand-300">${icon('loader-circle', 'size-3 animate-spin')} Processing…</span>`;
  } else if (entry.state === 'uploading') {
    status = `<span class="tabular-nums text-slate-400" data-ut-file-pct="${entry.id}">${Math.floor(ratio * 100)}%</span>`;
  } else if (entry.state === 'failed') {
    status = `<span class="min-w-0 truncate text-red-300" title="${escapeHtml(entry.error ?? '')}">${escapeHtml(entry.error ?? 'Failed')}</span>`;
  } else {
    status = '<span class="text-slate-500">Cancelled</span>';
  }

  return `
    <li class="py-1.5">
      <div class="flex items-center gap-2 text-[11px]">
        <span class="min-w-0 flex-1 truncate text-slate-300" title="${escapeHtml(entry.name)}">${escapeHtml(entry.name)}</span>
        <span class="shrink-0 text-slate-500">${formatBytes(entry.size)}</span>
        <span class="flex w-36 min-w-0 shrink-0 items-center justify-end gap-1.5 text-right">${status}
          ${entry.state === 'failed' || entry.state === 'cancelled'
            ? `<button type="button" class="icon-btn !size-6" data-ut-retry-file="${entry.id}" title="Retry this file" aria-label="Retry this file">${icon('rotate-cw', 'size-3.5')}</button>`
            : ''}
          ${entry.state === 'uploading' || entry.state === 'processing'
            ? `<button type="button" class="icon-btn !size-6" data-ut-cancel-file="${entry.id}" title="Cancel this file" aria-label="Cancel this file">${icon('x', 'size-3.5')}</button>`
            : ''}
        </span>
      </div>
      ${entry.state === 'uploading' || entry.state === 'processing'
        ? `<div class="mt-1 h-1 overflow-hidden rounded-full bg-white/5">
             <div class="h-full rounded-full ${entry.state === 'processing' ? 'bg-brand-300' : 'bg-brand-400'}" data-ut-file-bar="${entry.id}" style="width: ${ratio * 100}%"></div>
           </div>`
        : ''}
    </li>`;
}

function filesDetailHtml(job) {
  const interesting = job.files.filter(
    (entry) => entry.state === 'uploading' || entry.state === 'processing' || entry.state === 'failed' || entry.state === 'cancelled'
  );
  const shown = interesting.slice(0, FILE_ROW_CAP);
  const queuedCount = job.files.filter((entry) => entry.state === 'queued').length;
  const hiddenCount = interesting.length - shown.length;

  const lines = [];
  if (shown.length > 0) lines.push(`<ul class="divide-y divide-white/5">${shown.map(fileRowHtml).join('')}</ul>`);
  if (hiddenCount > 0) lines.push(`<p class="pt-1 text-[11px] text-slate-500">+ ${formatCount(hiddenCount)} more active or failed</p>`);
  if (queuedCount > 0) lines.push(`<p class="pt-1 text-[11px] text-slate-500">+ ${formatCount(queuedCount)} queued</p>`);
  if (job.doneCount > 0) lines.push(`<p class="pt-1 text-[11px] text-emerald-300/80">${formatCount(job.doneCount)} uploaded</p>`);
  return lines.join('');
}

function quickshareDoneHtml(job) {
  // Same rule as the success modal (shareTargetFor): a single-file job shares
  // the file's own page, anything else the created folder. The card title
  // keeps linking to the folder regardless.
  const target = shareTargetFor(job);
  const isFile = target.kind === 'file';
  const shareUrl = `${location.origin}${target.url}`;
  return `
    <div class="mt-3 space-y-2.5">
      <div class="flex items-center gap-1.5">
        <input type="text" readonly value="${escapeHtml(shareUrl)}" class="input !px-2.5 !py-1.5 font-mono text-[11px]" data-ut-share-url />
        <button type="button" class="btn-secondary shrink-0 !px-2.5 !py-1.5 text-[11px]" data-ut-copy="${job.id}">${icon('copy', 'size-3.5')} Copy</button>
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <a href="${escapeHtml(target.url)}" class="btn-primary !px-3 !py-1.5 text-[11px]">${icon(isFile ? 'file' : 'folder-open', 'size-3.5')} ${isFile ? 'Open file' : 'Open folder'}</a>
        <button type="button" class="btn-secondary !px-3 !py-1.5 text-[11px]" data-ut-details-modal="${job.id}">${icon('chart-column', 'size-3.5')} Stats &amp; QR</button>
      </div>
    </div>`;
}

function jobCardHtml(job) {
  const stats = jobStats(job);
  // All bytes sent, responses pending: the server is finalizing the files.
  const processingOnly = job.state === 'running' && stats.processingCount > 0 && stats.uploadingCount === 0;
  const badge = STATE_BADGES[job.state];
  const partial = job.state === 'done' && hasFailedFiles(job);
  const href = jobHref(job);
  const isExpanded = expandedJobs.has(job.id);
  const kindIcon = job.kind === 'quickshare' ? 'share-2' : 'folder-up';

  const title = job.folderName ?? (job.state === 'preparing' ? 'New public folder' : 'Folder');
  const titleHtml = href
    ? `<a href="${escapeHtml(href)}" class="truncate font-semibold text-white hover:text-brand-300 hover:underline" title="${escapeHtml(title)}">${escapeHtml(title)}</a>`
    : `<span class="truncate font-semibold text-white">${escapeHtml(title)}</span>`;

  let bodyHtml = '';
  if (job.state === 'preparing') {
    bodyHtml = `
      <div class="mt-3 flex items-center gap-2 text-xs text-slate-400">
        ${icon('loader-circle', 'size-4 animate-spin text-brand-300')} Creating the destination folder…
      </div>`;
  } else if (job.state === 'running') {
    bodyHtml = `
      <div class="mt-2.5">
        <div class="flex items-center gap-2">
          <div class="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/5">
            <div class="h-full rounded-full bg-brand-400 ${processingOnly ? 'animate-pulse' : ''}" data-ut-bar="${job.id}" style="width: ${stats.ratio * 100}%"></div>
          </div>
          <span class="shrink-0 text-[11px] font-semibold tabular-nums text-brand-300" data-ut-pct="${job.id}">${Math.floor(stats.ratio * 100)}%</span>
        </div>
      </div>`;
  } else if (job.state === 'failed' && job.error) {
    bodyHtml = `<p class="mt-2 text-xs text-red-300">${escapeHtml(job.error)}</p>`;
  } else if (job.state === 'cancelled') {
    // Avoids "0 files · 0 B … uploaded before cancellation" when nothing made it.
    bodyHtml = `<p class="mt-2 text-[11px] text-slate-500">${escapeHtml(
      job.doneCount > 0
        ? `${formatCount(job.doneCount)} file${job.doneCount === 1 ? '' : 's'} (${formatBytes(stats.bytesDone)}) uploaded before cancellation`
        : 'Cancelled before anything uploaded'
    )}</p>`;
  }

  // Spinner while the server finalizes files — the same blue loader
  // treatment as the file rows, more visible than the bar pulse alone.
  if (job.state === 'running') {
    bodyHtml += `
      <p class="mt-1.5 flex items-center gap-1.5 text-[11px] ${processingOnly ? 'text-brand-300' : 'text-slate-400'}" data-ut-stats-line="${job.id}">
        <span class="${processingOnly ? '' : 'hidden'} shrink-0" data-ut-proc-icon="${job.id}">${icon('loader-circle', 'size-3 animate-spin')}</span>
        <span class="min-w-0 truncate" data-ut-stats="${job.id}">${escapeHtml(statsLine(job, stats))}</span>
      </p>`;
  } else if ((job.state === 'done' || job.state === 'failed') && !job.error) {
    bodyHtml += `<p class="mt-1.5 truncate text-[11px] text-slate-400" data-ut-stats="${job.id}">${escapeHtml(statsLine(job, stats))}</p>`;
  }
  if (partial) {
    bodyHtml += `<p class="mt-1.5 text-[11px] text-amber-300">${icon('triangle-alert', 'mr-0.5 inline size-3')} ${formatCount(job.failedCount + job.cancelledCount)} file${job.failedCount + job.cancelledCount > 1 ? 's' : ''} failed — retry is one click away.</p>`;
  }
  if (job.kind === 'quickshare' && job.state === 'done') bodyHtml += quickshareDoneHtml(job);

  return `
    <article class="rounded-xl border border-white/10 bg-surface-raised/80 p-3.5" data-ut-job="${job.id}">
      <div class="flex items-start gap-2.5">
        <span class="flex size-8 shrink-0 items-center justify-center rounded-lg ${
          job.state === 'done'
            ? partial
              ? 'bg-amber-500/10 text-amber-300 ring-1 ring-amber-500/25'
              : 'bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-500/25'
            : job.state === 'failed'
              ? 'bg-red-500/10 text-red-300 ring-1 ring-red-500/25'
              : 'bg-brand-500/10 text-brand-300 ring-1 ring-brand-500/25'
        }">
          ${icon(job.state === 'done' ? (partial ? 'triangle-alert' : 'check') : job.state === 'failed' ? 'octagon-x' : kindIcon, 'size-4')}
        </span>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            ${titleHtml}
            <span class="shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ring-1 ${badge.classes}">${badge.label}</span>
          </div>
          <div class="mt-1 flex items-center gap-1.5">${accountChipHtml(job)}${regionChipHtml(job)}</div>
        </div>
        <div class="flex shrink-0 items-center">
          ${isActive(job) ? `<button type="button" class="icon-btn !size-7" data-ut-cancel="${job.id}" title="Cancel this upload" aria-label="Cancel this upload">${icon('x', 'size-4')}</button>` : ''}
          ${!isActive(job) && (hasFailedFiles(job) || job.state === 'failed') ? `<button type="button" class="icon-btn !size-7" data-ut-retry="${job.id}" title="Retry" aria-label="Retry">${icon('rotate-cw', 'size-4')}</button>` : ''}
          ${!isActive(job) ? `<button type="button" class="icon-btn !size-7" data-ut-clear="${job.id}" title="Dismiss" aria-label="Dismiss">${icon('trash-2', 'size-4')}</button>` : ''}
        </div>
      </div>
      ${bodyHtml}
      <div class="mt-1.5">
        <button type="button" class="flex items-center gap-1 text-[11px] font-medium text-slate-500 transition-colors hover:text-white" data-ut-toggle-files="${job.id}">
          ${icon('chevron-right', `size-3.5 transition-transform ${isExpanded ? 'rotate-90' : ''}`)} Files (${formatCount(job.totalCount)})
        </button>
        ${isExpanded ? `<div class="mt-1 max-h-48 overflow-y-auto pr-1">${filesDetailHtml(job)}</div>` : ''}
      </div>
    </article>`;
}

function panelHtml() {
  const jobs = listJobs().reverse();
  const active = jobs.filter(isActive);
  const finishedCount = jobs.length - active.length;
  const aggregateSpeed = active.reduce((sum, job) => sum + jobStats(job).speed, 0);
  const aggregatePct = Math.floor(aggregateRatio(jobs) * 100);

  return `
    <div class="pointer-events-auto flex max-h-[min(36rem,calc(100dvh-5.5rem))] w-[min(26rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-white/10 bg-surface-overlay shadow-lg shadow-black/50" role="dialog" aria-label="Uploads">
      <header class="flex shrink-0 items-center gap-2 border-b border-white/10 px-4 py-3">
        <span class="flex size-8 items-center justify-center rounded-lg bg-brand-500/10 text-brand-300 ring-1 ring-brand-500/25">
          ${icon('cloud-upload', 'size-4')}
        </span>
        <div class="min-w-0 flex-1">
          <p class="text-sm font-semibold text-white">Uploads</p>
          <p class="truncate text-[11px] text-slate-400" data-ut-aggregate>${
            active.length > 0
              ? escapeHtml(`${formatCount(active.length)} active · ${aggregatePct}% · ${formatBytes(aggregateSpeed)}/s`)
              : escapeHtml(`${formatCount(finishedCount)} finished`)
          }</p>
        </div>
        ${finishedCount > 0 ? `<button type="button" class="icon-btn !size-8" data-ut-clear-finished title="Clear finished uploads" aria-label="Clear finished uploads">${icon('list-x', 'size-4.5')}</button>` : ''}
        <button type="button" class="icon-btn !size-8" data-ut-collapse title="Collapse" aria-label="Collapse">${icon('chevron-down', 'size-4.5')}</button>
      </header>
      <div class="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3" data-ut-list>
        ${jobs.map(jobCardHtml).join('')}
      </div>
    </div>`;
}

function pillHtml() {
  const jobs = listJobs();
  const allDone = !jobs.some(isActive);
  const ratio = aggregateRatio(jobs);
  return `
    <button type="button" data-ut-expand
            class="pointer-events-auto relative flex items-center gap-2.5 overflow-hidden rounded-full border border-white/10 bg-surface-overlay py-2.5 pl-3.5 pr-4 shadow-lg shadow-black/40 transition-colors duration-150 hover:border-white/20"
            aria-label="${allDone ? 'Show uploads' : `Uploading, ${Math.floor(ratio * 100)} percent`}">
      <span class="${allDone ? 'text-emerald-400' : 'text-brand-300'}">
        ${icon(allDone ? 'circle-check' : 'loader-circle', `size-5 ${allDone ? '' : 'animate-spin'}`)}
      </span>
      <span class="text-xs font-semibold text-white" data-ut-pill-label>${
        allDone ? 'Uploads' : `${Math.floor(ratio * 100)}%`
      }</span>
      ${jobs.length > 1 ? `<span class="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">${formatCount(jobs.length)}</span>` : ''}
      ${allDone ? '' : `<span class="absolute bottom-0 left-0 h-0.5 bg-brand-400" data-ut-pill-bar style="width: ${ratio * 100}%"></span>`}
    </button>`;
}

function syncChrome() {
  const visible = listJobs().length > 0;
  document.body.classList.toggle('upload-tray-visible', visible);
  document.body.classList.toggle('upload-tray-expanded', visible && expanded);
  if (root) root.classList.toggle('hidden', !visible);
  if (!visible && expanded) collapse();
  syncTicker();
}

/* Focus survives re-renders via data-attribute keys, scoped to the job card. */
const FOCUS_ATTRS = [
  'data-ut-expand',
  'data-ut-collapse',
  'data-ut-clear-finished',
  'data-ut-cancel',
  'data-ut-retry',
  'data-ut-clear',
  'data-ut-toggle-files',
  'data-ut-copy',
  'data-ut-details-modal',
  'data-ut-retry-file',
  'data-ut-cancel-file',
  'data-ut-share-url',
];

function focusSnapshot() {
  const active = document.activeElement;
  if (!active || !root?.contains(active)) return null;
  const jobCard = active.closest('[data-ut-job]');
  const scope = jobCard ? `[data-ut-job="${jobCard.dataset.utJob}"] ` : '';
  for (const attr of FOCUS_ATTRS) {
    if (!active.hasAttribute?.(attr)) continue;
    const value = active.getAttribute(attr);
    return { selector: `${scope}[${attr}${value ? `="${value}"` : ''}]`, jobId: jobCard?.dataset.utJob ?? null };
  }
  return null;
}

function renderAll() {
  if (!root) return;
  if (listJobs().length === 0) {
    root.innerHTML = '';
    syncChrome();
    return;
  }
  // The job list keeps its scroll position across structural re-renders.
  const listEl = root.querySelector('[data-ut-list]');
  const scrollTop = listEl?.scrollTop ?? 0;
  const focus = focusSnapshot();

  root.innerHTML = expanded ? panelHtml() : pillHtml();
  root.style.zIndex = expanded && layer ? String(layerZ(layer)) : '';

  const newList = root.querySelector('[data-ut-list]');
  if (newList) newList.scrollTop = scrollTop;

  if (focus) {
    // Gone controls (dismissed job, retried file): card toggle, then pill.
    const el =
      root.querySelector(focus.selector) ??
      (focus.jobId ? root.querySelector(`[data-ut-job="${focus.jobId}"] [data-ut-toggle-files]`) : null) ??
      (!expanded ? root.querySelector('[data-ut-expand]') : null);
    el?.focus({ preventScroll: true });
  }

  refreshIcons();
  syncChrome();
}

/* Structural re-renders are coalesced to one per animation frame: a batch of
   small files settles several files within the same few ms, and re-rendering
   per settle would churn the DOM for no visible difference. */
let renderRafId = 0;

function scheduleRenderAll() {
  if (renderRafId) return;
  renderRafId = requestAnimationFrame(() => {
    renderRafId = 0;
    renderAll();
  });
}

/** In-place progress patch: bars, percentages and stats lines, no re-render. */
function updateJobProgress(jobId) {
  if (!root) return;
  const job = listJobs().find((entry) => entry.id === jobId);
  if (!job) return;
  const stats = jobStats(job);

  const bar = root.querySelector(`[data-ut-bar="${jobId}"]`);
  if (bar) {
    bar.style.width = `${stats.ratio * 100}%`;
    bar.classList.toggle('animate-pulse', stats.processingCount > 0 && stats.uploadingCount === 0);
  }
  const pct = root.querySelector(`[data-ut-pct="${jobId}"]`);
  if (pct) pct.textContent = `${Math.floor(stats.ratio * 100)}%`;
  const statsEl = root.querySelector(`[data-ut-stats="${jobId}"]`);
  if (statsEl) statsEl.textContent = statsLine(job, stats);

  // The template renders the spinner too, but progress frames must flip it
  // between structural re-renders.
  const processingOnly = stats.processingCount > 0 && stats.uploadingCount === 0;
  const procIcon = root.querySelector(`[data-ut-proc-icon="${jobId}"]`);
  if (procIcon) procIcon.classList.toggle('hidden', !processingOnly);
  const line = root.querySelector(`[data-ut-stats-line="${jobId}"]`);
  if (line) {
    line.classList.toggle('text-brand-300', processingOnly);
    line.classList.toggle('text-slate-400', !processingOnly);
  }

  // Only in-flight entries have live row bits (never scan a 1000-file list).
  for (const entry of job.files) {
    if (entry.state !== 'uploading' && entry.state !== 'processing') continue;
    if (entry.size > 0) {
      const fileBar = root.querySelector(`[data-ut-file-bar="${entry.id}"]`);
      if (fileBar) fileBar.style.width = `${(entry.loaded / entry.size) * 100}%`;
      const filePct = root.querySelector(`[data-ut-file-pct="${entry.id}"]`);
      if (filePct) filePct.textContent = `${Math.floor((entry.loaded / entry.size) * 100)}%`;
    }
  }
}

function updatePill() {
  if (!root || expanded) return;
  const jobs = listJobs();
  // A late frame after the last settle must not clobber the settled pill.
  if (!jobs.some(isActive)) return;
  const ratio = aggregateRatio(jobs);
  const pct = Math.floor(ratio * 100);
  const label = root.querySelector('[data-ut-pill-label]');
  if (label) label.textContent = `${pct}%`;
  const bar = root.querySelector('[data-ut-pill-bar]');
  if (bar) bar.style.width = `${ratio * 100}%`;
  // The aria-label was baked at render time: keep it in sync with the label.
  const pill = root.querySelector('[data-ut-expand]');
  if (pill) pill.setAttribute('aria-label', `Uploading, ${pct} percent`);
}

function scheduleProgress(job) {
  pendingProgress.add(job.id);
  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    for (const id of pendingProgress) updateJobProgress(id);
    pendingProgress.clear();
    updatePill();
    // The aggregate header line (count, overall %, total speed) rides the same frames.
    const aggregate = root?.querySelector('[data-ut-aggregate]');
    if (aggregate) {
      const active = listJobs().filter(isActive);
      if (active.length > 0) {
        const speed = active.reduce((sum, job) => sum + jobStats(job).speed, 0);
        const pct = Math.floor(aggregateRatio(listJobs()) * 100);
        aggregate.textContent = `${formatCount(active.length)} active · ${pct}% · ${formatBytes(speed)}/s`;
      }
    }
  });
}

/* 1s ticker: elapsed clocks tick and stalled speeds decay even when no
   progress event fires. Runs only while something is active. */
function syncTicker() {
  const active = listJobs().some(isActive);
  if (active && ticker == null) {
    ticker = setInterval(() => {
      for (const job of listJobs()) if (isActive(job)) scheduleProgress(job);
    }, 1000);
  } else if (!active && ticker != null) {
    clearInterval(ticker);
    ticker = null;
  }
}

function expand() {
  if (expanded) return;
  expanded = true;
  layer = pushLayer({ onEscape: () => collapse() });
  renderAll();
}

function collapse() {
  if (!expanded) return;
  expanded = false;
  if (layer) {
    removeLayer(layer);
    layer = null;
  }
  renderAll();
}

function onClick(event) {
  const shareInput = event.target.closest('[data-ut-share-url]');
  if (shareInput) {
    shareInput.select();
    return;
  }

  const target = event.target.closest('[data-ut-expand], [data-ut-collapse], [data-ut-cancel], [data-ut-retry], [data-ut-clear], [data-ut-retry-file], [data-ut-cancel-file], [data-ut-toggle-files], [data-ut-clear-finished], [data-ut-copy], [data-ut-details-modal]');
  if (!target) return;

  const jobId =
    target.dataset.utCancel ?? target.dataset.utRetry ?? target.dataset.utClear ?? target.dataset.utToggleFiles ?? target.dataset.utCopy ?? target.dataset.utDetailsModal;

  if (target.hasAttribute('data-ut-expand')) {
    expand();
    // Keyboard focus lands inside the panel (invisible to mouse users: no :focus-visible).
    root.querySelector('[data-ut-collapse]')?.focus({ preventScroll: true });
  } else if (target.hasAttribute('data-ut-collapse')) collapse();
  else if (target.hasAttribute('data-ut-cancel')) cancelJob(jobId);
  else if (target.hasAttribute('data-ut-retry')) retryJob(jobId);
  else if (target.hasAttribute('data-ut-clear')) clearJob(jobId);
  else if (target.hasAttribute('data-ut-clear-finished')) clearFinishedJobs();
  else if (target.hasAttribute('data-ut-retry-file')) {
    const job = listJobs().find((entry) => entry.files.some((file) => file.id === target.dataset.utRetryFile));
    if (job) retryFile(job.id, target.dataset.utRetryFile);
  } else if (target.hasAttribute('data-ut-cancel-file')) {
    const job = listJobs().find((entry) => entry.files.some((file) => file.id === target.dataset.utCancelFile));
    if (job) cancelFile(job.id, target.dataset.utCancelFile);
  } else if (target.hasAttribute('data-ut-toggle-files')) {
    if (expandedJobs.has(jobId)) expandedJobs.delete(jobId);
    else expandedJobs.add(jobId);
    renderAll();
  } else if (target.hasAttribute('data-ut-copy')) {
    const input = root.querySelector(`[data-ut-job="${jobId}"] [data-ut-share-url]`);
    if (input) {
      navigator.clipboard
        .writeText(input.value)
        .then(() => toast.success('Share link copied'))
        .catch(() => toast.error('Clipboard unavailable — copy the link manually'));
    }
  } else if (target.hasAttribute('data-ut-details-modal')) {
    const job = listJobs().find((entry) => entry.id === jobId);
    if (job) openQuickShareSuccess(job);
  }
}

function onCompleted(job) {
  if (job.kind === 'quickshare') {
    if (job.state === 'done' && !job.successShown) {
      job.successShown = true;
      openQuickShareSuccess(job);
    } else if (job.state === 'done' && !hasFailedFiles(job)) {
      const target = shareTargetFor(job);
      toast.success('Remaining files uploaded', {
        actions: [{ label: target.kind === 'file' ? 'Open file' : 'Open folder', href: target.url ?? jobHref(job) }],
      });
    } else if (job.state === 'done') {
      // Post-modal retry failed again: doneCount > 0 keeps the job 'done', but the success toast would be a lie.
      toast({
        title: 'Some files still failing',
        message: `${formatCount(job.failedCount + job.cancelledCount)} of ${formatCount(job.totalCount)} files could not be uploaded.`,
        type: 'warning',
        duration: 8000,
        actions: [{ label: 'Retry failed', onClick: () => retryJob(job.id) }],
      });
    } else if (job.state === 'failed') {
      toast.error(job.error ? `Could not start the upload: ${job.error}` : 'Upload failed — all files failed', {
        title: 'Quick share failed',
        duration: 8000,
      });
    }
    return;
  }

  const destination = job.folderName ?? 'folder';
  if (job.state === 'done' && !hasFailedFiles(job)) {
    // The user may have navigated away mid-upload: keep the folder one click away.
    toast.success(`${formatCount(job.doneCount)} file${job.doneCount > 1 ? 's' : ''} uploaded to "${destination}"`, {
      actions: jobHref(job) ? [{ label: 'Open folder', href: jobHref(job) }] : [],
    });
  } else if (job.state === 'done') {
    toast({
      title: 'Upload finished with errors',
      message: `${formatCount(job.doneCount)} uploaded to "${destination}", ${formatCount(job.failedCount + job.cancelledCount)} failed.`,
      type: 'warning',
      duration: 8000,
      actions: [{ label: 'Retry failed', onClick: () => retryJob(job.id) }],
    });
  } else if (job.state === 'failed') {
    toast.error(`Upload to "${destination}" failed`, {
      duration: 8000,
      actions: [{ label: 'Retry', onClick: () => retryJob(job.id) }],
    });
  }
}

let previousCount = 0;

export function initUploadTray() {
  if (root) return;
  root = document.createElement('div');
  root.id = 'upload-tray';
  // z-30: under the mobile sidebar overlay (z-40); the expanded panel overrides with its layer z.
  root.className =
    'fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-30 hidden sm:right-[max(1.25rem,env(safe-area-inset-right))]';
  document.body.appendChild(root);
  root.addEventListener('click', onClick);

  onUploadEvent('changed', () => {
    const count = listJobs().length;
    // Every new batch opens the panel — the user just started an upload and
    // wants to see it (retries and clears never re-open it). When the panel
    // is already open, expand() would no-op without rendering, so the render
    // goes through scheduleRenderAll() — which also avoids replaying the
    // entrance animation.
    if (count > previousCount && !expanded) expand();
    else scheduleRenderAll();
    previousCount = count;
  });
  onUploadEvent('progress', (job) => scheduleProgress(job));
  onUploadEvent('completed', (job) => onCompleted(job));
}
