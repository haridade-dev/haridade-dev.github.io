import { $, escapeHtml, formatBytes, icon, refreshIcons } from '../core/dom.js';
import { api } from '../services/api.js';
import { UPLOAD_REGIONS, regionById } from '../uploads/uploadRegions.js';

const PHASE_DURATION_MS = 10_000;
/** GET size: high enough that a fast link never finishes before the cap. */
const DOWNLOAD_SIZE_MB = 1024;
/** POST size: one shared Blob, aborted at the cap on slower links. */
const UPLOAD_SIZE_MB = 128;
const PING_SAMPLES = 3;
const PING_TIMEOUT_MS = 8_000;
/** Breather between regions so connections settle. */
const BETWEEN_REGIONS_MS = 300;
/** upload.gofile.io — asked which regional server answers it. */
const AUTOMATIC_ORIGIN = 'https://upload.gofile.io';
/** Server name -> region id, e.g. "eu-par". */
const SERVER_NAME_RE = /^[a-z]+-([a-z]{2})-([a-z]{3})-\d+$/;

const ALL_REGIONS = 'all';

/** Speeds follow the site's 1000-based SI convention (formatBytes, core/dom.js). */
function formatSpeed(bytesPerSecond) {
  return `${formatBytes(bytesPerSecond)}/s`;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * UPLOAD_SIZE_MB references to ONE shared 1 MB chunk — constant memory.
 * Zero-filled: the server discards the bytes unread, so content is irrelevant.
 */
function buildUploadBlob() {
  const chunk = new Uint8Array(1024 * 1024);
  return new Blob(Array.from({ length: UPLOAD_SIZE_MB }, () => chunk), { type: 'application/octet-stream' });
}

function speedtestUrl(origin, sizeMb) {
  // `r` + cache:'no-store': no intermediary or browser cache may answer.
  return `${origin}/speedtest?token=speedtest&size=${sizeMb}&r=${Date.now()}`;
}

const STATUS_STYLES = {
  'not-tested': { label: 'Not tested', iconName: 'minus', cls: 'bg-white/5 text-slate-500 ring-white/10' },
  pending: { label: 'Pending', iconName: 'timer', cls: 'bg-white/5 text-slate-400 ring-white/10' },
  testing: { label: 'Testing', iconName: 'loader-circle', cls: 'bg-amber-500/10 text-amber-300 ring-amber-500/25' },
  complete: { label: 'Complete', iconName: 'check', cls: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25' },
  failed: { label: 'Failed', iconName: 'x', cls: 'bg-red-500/10 text-red-300 ring-red-500/25' },
  skipped: { label: 'Skipped', iconName: 'minus', cls: 'bg-white/5 text-slate-500 ring-white/10' },
  stopped: { label: 'Stopped', iconName: 'square', cls: 'bg-white/5 text-slate-400 ring-white/10' },
};

function statusPillHtml(state) {
  const { label, iconName, cls } = STATUS_STYLES[state] ?? STATUS_STYLES['not-tested'];
  return `<span class="inline-flex w-24 items-center justify-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${cls}">
    ${icon(iconName, `size-3${state === 'testing' ? ' animate-spin' : ''}`)}${label}
  </span>`;
}

function metricCellHtml(metric, label) {
  return `
    <div class="min-w-0">
      <dt class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">${label}</dt>
      <dd data-metric="${metric}" class="mt-0.5 truncate text-sm font-semibold tabular-nums text-slate-400">–</dd>
    </div>`;
}

function regionRowHtml(region) {
  return `
    <li data-region-row="${region.id}" class="px-4 py-3.5 sm:px-5">
      <div class="flex flex-wrap items-center gap-x-6 gap-y-2.5">
        <div class="min-w-0 w-full sm:w-auto sm:flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="truncate text-sm font-medium text-white">${escapeHtml(region.label)}</span>
            <span data-geodns-badge title="The region HariFile's automatic routing (upload.gofile.io) currently selects for your connection"
                  class="hidden shrink-0 items-center gap-1 rounded-full bg-brand-500/10 px-2 py-0.5 text-[10px] font-semibold text-brand-300 ring-1 ring-brand-500/25">
              ${icon('locate-fixed', 'size-3')} Automatic pick
            </span>
            <span data-fastest-badge title="Fastest upload of this run — the metric that matters for the upload proxy choice"
                  class="hidden shrink-0 items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-500/25">
              ${icon('arrow-up', 'size-3')} Fastest upload
            </span>
          </div>
          <p class="mt-0.5 truncate text-xs text-slate-500">${escapeHtml(region.host)}</p>
        </div>
        <dl class="grid w-full grid-cols-3 gap-3 sm:w-auto sm:min-w-72">
          ${metricCellHtml('ping', 'Ping')}
          ${metricCellHtml('download', 'Download')}
          ${metricCellHtml('upload', 'Upload')}
        </dl>
        <div data-status class="shrink-0">${statusPillHtml('not-tested')}</div>
      </div>
    </li>`;
}

function networkInfoCardHtml() {
  const tile = (label, id) => `
    <div class="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
      <dt class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">${label}</dt>
      <dd id="${id}" class="mt-0.5 truncate text-sm font-medium text-white">…</dd>
    </div>`;
  return `
    <section data-network-card class="panel hidden p-5 sm:p-6" aria-label="Your network">
      <h2 class="flex items-center gap-2.5 text-base font-semibold text-white">
        ${icon('wifi', 'size-4.5 text-brand-400')} Your network
      </h2>
      <dl class="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        ${tile('IP address', 'st-net-ip')}
        ${tile('Country', 'st-net-country')}
        ${tile('Network', 'st-net-asn')}
        ${tile('CIDR', 'st-net-cidr')}
      </dl>
    </section>`;
}

/** Hoisted so onUnmount can run the teardown created in onMount. */
let teardown = null;

export const speedtestPage = {
  title: 'Speed Test',
  description:
    'Measure ping, download and upload speed between your connection and every HariFile region.',
  // Not for search indexes.
  robots: 'noindex',

  render() {
    return `
      <div class="mx-auto max-w-4xl">
        <header class="mb-8 text-center sm:mb-10">
          <span class="mb-5 inline-flex size-14 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-400 ring-1 ring-brand-500/25">
            ${icon('gauge', 'size-7')}
          </span>
          <h1 class="text-2xl font-bold tracking-tight text-white sm:text-3xl">Server speed test</h1>
          <p class="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-400">
            Measure the ping, download and upload speed between your connection and every HariFile
            region — and find out which upload proxy is fastest for you.
          </p>
        </header>

        <div class="space-y-5">
          <section class="panel p-5 sm:p-6" aria-label="Speed test controls">
            <div class="flex flex-col gap-4 sm:flex-row sm:items-end">
              <label class="min-w-0 flex-1">
                <span class="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">Region to test</span>
                <select data-region-select class="input">
                  <option value="${ALL_REGIONS}">All regions</option>
                  ${UPLOAD_REGIONS.map(
                    (region) => `<option value="${region.id}">${escapeHtml(region.label)}</option>`
                  ).join('')}
                </select>
              </label>
              <button type="button" data-start class="btn-primary shrink-0 sm:mb-0.5">
                ${icon('play', 'size-4')} <span>Start test</span>
              </button>
            </div>
            <ul class="mt-5 list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-slate-400 marker:text-slate-600">
              <li>Each region is tested in turn: ping (median of 3 requests), a ${PHASE_DURATION_MS / 1000}-second download, then an upload of up to ${UPLOAD_SIZE_MB} MB (capped at ${PHASE_DURATION_MS / 1000} seconds). Nothing is written to disk on either side.</li>
              <li>Speeds use the same 1000-based SI units as the rest of the site (MB/s, GB/s).</li>
              <li>The <span class="font-semibold text-slate-300">Automatic pick</span> badge marks the region HariFile's automatic routing selects for your connection.</li>
              <li>To force your uploads through a region, pin it in
                <a href="/myprofile" class="font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300">My Profile → Preferences</a>.
                Testing a region does not change where your uploads go.</li>
            </ul>
          </section>

          ${networkInfoCardHtml()}

          <section class="panel overflow-hidden" aria-label="Results">
            <div class="flex flex-wrap items-center gap-3 border-b border-white/[0.06] px-4 py-4 sm:px-5">
              <h2 class="flex-1 text-base font-semibold text-white">Results</h2>
              <p data-geodns-legend class="hidden text-[11px] text-slate-500">
                ${icon('locate-fixed', 'inline size-3 text-brand-400')} Automatic pick = the region our automatic routing selects for you
              </p>
            </div>

            <div data-all-failed class="hidden items-start gap-2.5 border-b border-red-500/20 bg-red-500/[0.06] px-4 py-3 text-xs leading-relaxed text-red-200 sm:px-5" role="alert">
              ${icon('triangle-alert', 'mt-0.5 size-4 shrink-0 text-red-400')}
              <span>Every test failed. Check your internet connection (VPNs and corporate firewalls can interfere) and try again in a few minutes.</span>
            </div>

            <ul class="divide-y divide-white/[0.06]">
              ${UPLOAD_REGIONS.map(regionRowHtml).join('')}
            </ul>

            <div data-progress class="hidden border-t border-white/[0.06] px-4 py-4 sm:px-5">
              <div class="flex items-center justify-between text-xs">
                <span data-progress-label class="font-medium text-slate-400">Testing regions…</span>
                <span data-progress-percent class="font-bold tabular-nums text-brand-400">0%</span>
              </div>
              <div class="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
                <div data-progress-bar class="h-full w-0 rounded-full bg-brand-500 transition-[width] duration-200"></div>
              </div>
              <p data-op class="mt-2 truncate font-mono text-[11px] text-slate-500"></p>
              <p role="status" aria-live="polite" class="sr-only" data-op-live></p>
            </div>
          </section>
        </div>
      </div>
    `;
  },

  onMount(outlet) {
    const select = $('[data-region-select]', outlet);
    const startButton = $('[data-start]', outlet);
    if (!select || !startButton) return;

    const progressEl = $('[data-progress]', outlet);
    const progressBar = $('[data-progress-bar]', outlet);
    const progressPercent = $('[data-progress-percent]', outlet);
    const progressLabel = $('[data-progress-label]', outlet);
    const opEl = $('[data-op]', outlet);
    const opLiveEl = $('[data-op-live]', outlet);
    const allFailedEl = $('[data-all-failed]', outlet);

    /**
     * The current run: { aborted, settled, abortCallbacks }. Every in-flight
     * request/timer of the run registers an abort callback so Stop and
     * onUnmount interrupt the run synchronously instead of waiting on network
     * stalls. `settled` blocks a new run until the previous one's async loop
     * has fully unwound (its tail still owns the UI until then).
     */
    let run = null;
    /** Auxiliary fetches (network info, automatic-region detection), aborted on unmount. */
    const auxiliaryControllers = new Set();
    let autostartTimer = null;
    let uploadBlob = null;
    let completedFraction = 0;
    let totalPhases = 1;

    const sleep = (ms, targetRun) =>
      new Promise((resolve) => {
        const timer = setTimeout(() => {
          targetRun.abortCallbacks.delete(wake);
          resolve();
        }, ms);
        const wake = () => {
          clearTimeout(timer);
          resolve();
        };
        targetRun.abortCallbacks.add(wake);
      });

    function trackAbortTarget(targetRun, callback) {
      targetRun.abortCallbacks.add(callback);
      return () => targetRun.abortCallbacks.delete(callback);
    }

    function stopRun(targetRun) {
      if (!targetRun || targetRun.aborted) return;
      targetRun.aborted = true;
      for (const callback of [...targetRun.abortCallbacks]) {
        try {
          callback();
        } catch {
          /* abort targets are idempotent; a stop must never throw */
        }
      }
      targetRun.abortCallbacks.clear();
    }

    function rowEl(regionId) {
      return $(`[data-region-row="${regionId}"]`, outlet);
    }

    function setRowStatus(regionId, state) {
      const slot = $('[data-status]', rowEl(regionId));
      if (!slot) return;
      slot.innerHTML = statusPillHtml(state);
      refreshIcons(); // new icon placeholders landed after the router's initial pass
    }

    function setRowMetric(regionId, metric, text, { failed = false } = {}) {
      const cell = $(`[data-metric="${metric}"]`, rowEl(regionId));
      if (!cell) return;
      cell.textContent = text ?? '–';
      cell.classList.toggle('text-red-400', failed);
      cell.classList.toggle('text-white', !failed && text != null);
      cell.classList.toggle('text-slate-400', !failed && text == null);
    }

    function setBadge(regionId, kind, visible) {
      const badge = $(`[data-${kind}-badge]`, rowEl(regionId));
      if (!badge) return;
      badge.classList.toggle('hidden', !visible);
      badge.classList.toggle('inline-flex', visible);
    }

    function resetRow(regionId, { selected }) {
      for (const metric of ['ping', 'download', 'upload']) setRowMetric(regionId, metric, null);
      setBadge(regionId, 'fastest', false);
      setRowStatus(regionId, selected ? 'pending' : 'skipped');
    }

    /** rAF-throttled live patch of the current-operation line (visual only —
     *  screen readers get phase changes through data-op-live instead). */
    let opRaf = 0;
    let opPending = '';
    function patchOp(text) {
      opPending = text;
      if (opRaf) return;
      opRaf = requestAnimationFrame(() => {
        opRaf = 0;
        if (opEl) opEl.textContent = opPending;
      });
    }

    function patchOverall(fraction, label) {
      const percent = Math.min(100, Math.round(fraction * 100));
      if (progressBar) progressBar.style.width = `${percent}%`;
      if (progressPercent) progressPercent.textContent = `${percent}%`;
      if (label && progressLabel) progressLabel.textContent = label;
    }

    function announce(text) {
      if (opLiveEl) opLiveEl.textContent = text;
    }

    function setRunning(running) {
      startButton.innerHTML = running
        ? `${icon('square', 'size-4')} <span>Stop test</span>`
        : `${icon('play', 'size-4')} <span>Start test</span>`;
      startButton.classList.toggle('btn-primary', !running);
      startButton.classList.toggle('btn-secondary', running);
      select.disabled = running;
      refreshIcons();
    }

    async function pingFetch(targetRun, origin) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
      const untrack = trackAbortTarget(targetRun, () => {
        clearTimeout(timeout);
        controller.abort();
      });
      try {
        await fetch(speedtestUrl(origin, 0), { cache: 'no-store', signal: controller.signal });
      } finally {
        clearTimeout(timeout);
        untrack();
      }
    }

    async function measurePing(targetRun, origin) {
      // Warmup: DNS/TCP/TLS establishment must not pollute the RTT samples.
      await pingFetch(targetRun, origin);
      const samples = [];
      for (let i = 0; i < PING_SAMPLES; i++) {
        if (targetRun.aborted) throw new Error('aborted');
        const startedAt = performance.now();
        await pingFetch(targetRun, origin);
        samples.push(performance.now() - startedAt);
      }
      return median(samples);
    }

    /**
     * Download: stream reader, counting and DISCARDING chunks — constant
     * memory however fast the link is. The deadline aborts the fetch; the
     * bytes received so far still yield a valid measurement.
     */
    async function measureDownload(targetRun, origin) {
      const controller = new AbortController();
      const deadline = setTimeout(() => controller.abort(), PHASE_DURATION_MS);
      const untrack = trackAbortTarget(targetRun, () => {
        clearTimeout(deadline);
        controller.abort();
      });
      const startedAt = performance.now();
      let bytes = 0;
      try {
        const response = await fetch(speedtestUrl(origin, DOWNLOAD_SIZE_MB), {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const reader = response.body?.getReader();
        if (!reader) throw new Error('ReadableStream unavailable');
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          const elapsed = Math.max(performance.now() - startedAt, 1);
          patchOp(`Downloading from ${origin.slice(8)} — ${formatSpeed(bytes / (elapsed / 1000))}`);
          patchOverall(completedFraction + Math.min(elapsed / PHASE_DURATION_MS, 1) / totalPhases, null);
        }
      } catch (error) {
        // The 10s deadline abort is the happy path on slow links; anything
        // else — including a user stop — is a failure/abort.
        if (!controller.signal.aborted || targetRun.aborted || bytes === 0) throw error;
      } finally {
        clearTimeout(deadline);
        untrack();
      }
      return bytes / (Math.max(performance.now() - startedAt, 1) / 1000);
    }

    /**
     * Upload: XHR is the only API with upload progress support everywhere
     * (fetch duplex streaming is Chromium-only and HTTP/2-only). Aborted at
     * the same 10s cap; a fast link that finishes early is measured on its
     * real elapsed time.
     */
    function measureUpload(targetRun, origin) {
      return new Promise((resolve, reject) => {
        uploadBlob ??= buildUploadBlob();
        const xhr = new XMLHttpRequest();
        const deadline = setTimeout(() => xhr.abort(), PHASE_DURATION_MS);
        const untrack = trackAbortTarget(targetRun, () => {
          clearTimeout(deadline);
          xhr.abort();
        });
        const startedAt = performance.now();
        let bytesSent = 0;
        const settle = (callback, value) => {
          clearTimeout(deadline);
          untrack();
          callback(value);
        };

        xhr.upload.onprogress = (event) => {
          if (!event.lengthComputable) return;
          bytesSent = event.loaded;
          const elapsed = Math.max(performance.now() - startedAt, 1);
          patchOp(`Uploading to ${origin.slice(8)} — ${formatSpeed(bytesSent / (elapsed / 1000))}`);
          patchOverall(completedFraction + Math.min(elapsed / PHASE_DURATION_MS, 1) / totalPhases, null);
        };
        xhr.onload = () => {
          if (targetRun.aborted) return settle(reject, new Error('aborted'));
          if (xhr.status < 200 || xhr.status >= 300) return settle(reject, new Error(`HTTP ${xhr.status}`));
          settle(resolve, uploadBlob.size / (Math.max(performance.now() - startedAt, 1) / 1000));
        };
        xhr.onerror = () => settle(reject, new Error('Network error'));
        xhr.ontimeout = () => settle(reject, new Error('Timed out'));
        xhr.onabort = () => {
          if (targetRun.aborted) return settle(reject, new Error('aborted'));
          // The 10s deadline abort: the bytes sent so far are the measurement.
          if (bytesSent > 0) return settle(resolve, bytesSent / (Math.max(performance.now() - startedAt, 1) / 1000));
          settle(reject, new Error('Aborted before any data was sent'));
        };

        xhr.open('POST', speedtestUrl(origin, UPLOAD_SIZE_MB), true);
        xhr.setRequestHeader('Content-Type', 'application/octet-stream');
        xhr.timeout = PHASE_DURATION_MS + 10_000; // backstop only; the deadline above governs
        xhr.send(uploadBlob);
      });
    }

    const PHASES = [
      { label: 'Ping', metric: 'ping', measure: measurePing, format: (value) => `${Math.round(value)} ms` },
      { label: 'Download', metric: 'download', measure: measureDownload, format: formatSpeed },
      { label: 'Upload', metric: 'upload', measure: measureUpload, format: formatSpeed },
    ];

    function selectedRegions() {
      const region = regionById(select.value);
      return region ? [region] : UPLOAD_REGIONS;
    }

    async function startRun() {
      if (run && !run.settled) return; // a run is in flight or still unwinding
      const currentRun = { aborted: false, settled: false, abortCallbacks: new Set() };
      run = currentRun;

      const targets = selectedRegions();
      totalPhases = targets.length * PHASES.length;
      completedFraction = 0;
      const uploadSpeeds = new Map();

      allFailedEl?.classList.add('hidden');
      allFailedEl?.classList.remove('flex');
      for (const region of UPLOAD_REGIONS) resetRow(region.id, { selected: targets.includes(region) });
      setRunning(true);
      progressEl?.classList.remove('hidden');
      patchOverall(0, 'Testing regions…');
      patchOp('Starting…');

      let succeeded = 0;
      for (let i = 0; i < targets.length && !currentRun.aborted; i++) {
        const region = targets[i];
        const origin = `https://${region.host}`;
        let regionFailed = false;

        for (let p = 0; p < PHASES.length && !currentRun.aborted; p++) {
          const phase = PHASES[p];
          setRowStatus(region.id, 'testing');
          patchOp(`${phase.label} — ${region.host}`);
          announce(`Testing ${phase.label.toLowerCase()} for ${region.label}`);
          try {
            const value = await phase.measure(currentRun, origin);
            if (currentRun.aborted) break;
            setRowMetric(region.id, phase.metric, phase.format(value));
            if (phase.metric === 'upload') uploadSpeeds.set(region.id, value);
          } catch {
            if (currentRun.aborted) break;
            setRowMetric(region.id, phase.metric, 'Failed', { failed: true });
            regionFailed = true;
          }
          completedFraction = (i * PHASES.length + p + 1) / totalPhases;
          patchOverall(completedFraction, null);
        }

        if (currentRun.aborted) break;
        setRowStatus(region.id, regionFailed ? 'failed' : 'complete');
        if (!regionFailed) succeeded++;
        if (i < targets.length - 1) await sleep(BETWEEN_REGIONS_MS, currentRun);
      }

      const wasStopped = currentRun.aborted;
      stopRun(currentRun);
      currentRun.settled = true;
      setRunning(false);

      if (wasStopped) {
        // Rows that never settled must not keep a spinning "Testing" pill.
        for (const region of targets) {
          const status = $('[data-status]', rowEl(region.id));
          if (status && /Testing|Pending/.test(status.textContent)) setRowStatus(region.id, 'stopped');
        }
        patchOverall(completedFraction, 'Test stopped');
        patchOp('Test stopped.');
        announce('Speed test stopped.');
        return;
      }

      patchOverall(1, 'Test complete');
      patchOp('');
      announce(`Speed test complete. ${succeeded} of ${targets.length} region${targets.length > 1 ? 's' : ''} succeeded.`);

      if (succeeded === 0) {
        allFailedEl?.classList.remove('hidden');
        allFailedEl?.classList.add('flex');
        return;
      }

      // Informational highlight (multi-region runs with enough data): the
      // best upload — the metric that matters for the upload-proxy choice.
      if (targets.length > 1 && uploadSpeeds.size > 1) {
        let bestId = null;
        let bestSpeed = 0;
        for (const [regionId, speed] of uploadSpeeds) {
          if (speed > bestSpeed) {
            bestSpeed = speed;
            bestId = regionId;
          }
        }
        if (bestId) setBadge(bestId, 'fastest', true);
      }
    }

    async function loadNetworkInfo() {
      const card = $('[data-network-card]', outlet);
      try {
        const info = await api.getIpInfo();
        const values = {
          'st-net-ip': info.ip,
          'st-net-country': info.country,
          'st-net-asn': [info.asnName, info.asnNumber].filter(Boolean).join(' · '),
          'st-net-cidr': info.cidr,
        };
        let any = false;
        for (const [id, value] of Object.entries(values)) {
          const el = $(`#${id}`, outlet);
          if (!el) continue;
          el.textContent = value || 'Unknown'; // textContent: no escaping needed
          if (value) any = true;
        }
        if (any) card?.classList.remove('hidden');
      } catch {
        /* the card stays hidden — the test itself does not need it */
      }
    }

    /**
     * Badge the region the automatic pick selects for this connection.
     * Some servers answer with an unparseable name — retry before giving up
     * silently.
     */
    async function detectAutomaticRegion() {
      const controller = new AbortController();
      auxiliaryControllers.add(controller);
      for (let attempt = 0; attempt < 5 && !controller.signal.aborted; attempt++) {
        try {
          const response = await fetch(`${AUTOMATIC_ORIGIN}/getInfo`, {
            cache: 'no-store',
            signal: controller.signal,
          });
          const result = await response.json().catch(() => null);
          const serverName = result?.data?.server;
          const match = typeof serverName === 'string' && serverName.match(SERVER_NAME_RE);
          if (match) {
            const region = regionById(`${match[1]}-${match[2]}`);
            if (region) {
              setBadge(region.id, 'geodns', true);
              $('[data-geodns-legend]', outlet)?.classList.remove('hidden');
            }
            return;
          }
        } catch {
          if (controller.signal.aborted) return;
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }

    const params = new URLSearchParams(location.search);
    const serverParam = params.get('server');
    select.value = serverParam && regionById(serverParam) ? serverParam : ALL_REGIONS;

    select.addEventListener('change', () => {
      // Keep the URL shareable without history spam; autostart is single-use.
      const url = new URL(location.href);
      if (select.value === ALL_REGIONS) url.searchParams.delete('server');
      else url.searchParams.set('server', select.value);
      url.searchParams.delete('autostart');
      history.replaceState(null, '', url.pathname + url.search);
    });

    startButton.addEventListener('click', () => {
      if (run && !run.settled) stopRun(run);
      else startRun();
    });

    loadNetworkInfo();
    detectAutomaticRegion();
    if (params.get('autostart') === '1' || params.get('autostart') === 'true') {
      // Let the page paint before the first request flies.
      autostartTimer = setTimeout(() => startRun(), 150);
    }

    teardown = () => {
      stopRun(run);
      if (run) run.settled = true;
      for (const controller of auxiliaryControllers) controller.abort();
      auxiliaryControllers.clear();
      if (autostartTimer) clearTimeout(autostartTimer);
      if (opRaf) cancelAnimationFrame(opRaf);
    };
  },

  onUnmount() {
    teardown?.();
    teardown = null;
  },
};
