/**
 * Diagnostics page (/debug) — internal support tool. A user hitting
 * "Could not load this folder" or accounts stuck in cache is sent here; the
 * page probes every layer the app depends on and builds a copy-pastable
 * report for support:
 *
 *   Environment   — UA/language, localStorage & cookies, online status
 *   Connectivity  — main API host, clock skew, caller IP identity, upload
 *                   service, and (only when the main API fails) every API
 *                   server directly — the domain-block vs IP-ban tell
 *   Accounts      — request signer (wt.obf.js), each cached account's token
 *                   verified against the API, throwaway guest mint + verify
 *   Content       — the public test folder through the REAL getFolder(),
 *                   reproducing the file manager's exact request
 *
 * Strictly read-only: cached accounts are verified, never mutated (the
 * account service's drop-on-invalid logic is deliberately bypassed), and
 * the throwaway guest account is never attached to the store. Tokens are
 * masked in the UI and the report. robots: noindex, no nav entry.
 */
import { $, escapeHtml, icon, refreshIcons } from '../core/dom.js';
import { API_BASE_URL, IS_PROD_HOST } from '../core/config.js';
import { apiFetch, ApiError } from '../services/api.js';
import { getFolder } from '../services/contents.js';
import { listAccounts, getActiveAccount } from '../accounts/accountStore.js';
import { generateWT } from '../core/wt.js';
import { toast } from '../ui/toast.js';

/** Public test folder every content probe uses (gofile.io/d/2mQuIL). */
const TEST_CONTENT_ID = '2mQuIL';

/**
 * Production API servers, probed directly when the main API host fails:
 * - all of them fine but the main host dead = the DOMAIN is filtered
 *   (DNS/hosts/antivirus/ad-blocker);
 * - a few dead with the rest fine = the caller's IP is most likely
 *   temporarily banned on those servers (an invalid website-token signature
 *   triggers an automatic 1h network ban) or selectively blocked.
 */
const DIRECT_API_HOSTS = [
  'api-eu-par-1.gofile.io',
  'api-eu-gra-1.gofile.io',
  'api-eu-rbx-1.gofile.io',
  'api-na-phx-1.gofile.io',
  'api-na-nyc-1.gofile.io',
  'api-ap-sgp-1.gofile.io',
  'api-ap-sgp-2.gofile.io',
  'api-ap-hkg-1.gofile.io',
  'api-ap-tyo-1.gofile.io',
  'api-ap-tyo-2.gofile.io',
  'api-ap-tyo-3.gofile.io',
  'api-ap-syd-1.gofile.io',
  'api-sa-sao-1.gofile.io',
];

/** upload.gofile.io — asked which storage server answers it (GeoDNS pick). */
const UPLOAD_INFO_URL = 'https://upload.gofile.io/getInfo';

const PROBE_TIMEOUT_MS = 6_000;
const API_CALL_TIMEOUT_MS = 10_000;

/**
 * The request signature (X-Website-Token) is a hash of a 4-hour time window
 * and the server only accepts the current and previous window — a client
 * clock AHEAD of the server mints future-window tokens that never validate,
 * and an invalid signature is an instant 1h IP ban. Warn early, fail hard.
 */
const SKEW_WARN_MS = 5 * 60_000;
const SKEW_FAIL_MS = 60 * 60_000;

const STATUS_STYLES = {
  pending: { label: 'Pending', iconName: 'timer', cls: 'bg-white/5 text-slate-400 ring-white/10' },
  running: { label: 'Running', iconName: 'loader-circle', cls: 'bg-amber-500/10 text-amber-300 ring-amber-500/25' },
  ok: { label: 'OK', iconName: 'check', cls: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25' },
  info: { label: 'Info', iconName: 'info', cls: 'bg-brand-500/10 text-brand-300 ring-brand-500/25' },
  warn: { label: 'Warning', iconName: 'triangle-alert', cls: 'bg-amber-500/10 text-amber-300 ring-amber-500/25' },
  fail: { label: 'Failed', iconName: 'x', cls: 'bg-red-500/10 text-red-300 ring-red-500/25' },
  skip: { label: 'Skipped', iconName: 'minus', cls: 'bg-white/5 text-slate-500 ring-white/10' },
};

const VERDICT_STYLES = {
  fail: { iconName: 'octagon-x', cls: 'bg-red-500/10 text-red-400 ring-red-500/25' },
  warn: { iconName: 'triangle-alert', cls: 'bg-amber-500/10 text-amber-400 ring-amber-500/25' },
  ok: { iconName: 'circle-check', cls: 'bg-emerald-500/10 text-emerald-400 ring-emerald-500/25' },
};

function statusPillHtml(state) {
  const { label, iconName, cls } = STATUS_STYLES[state] ?? STATUS_STYLES.pending;
  return `<span class="inline-flex w-24 items-center justify-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${cls}">
    ${icon(iconName, `size-3${state === 'running' ? ' animate-spin' : ''}`)}${label}
  </span>`;
}

const formatMs = (ms) => (ms == null ? '' : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);

/** Tokens never leave this page unmasked — reports get pasted to support. */
function maskToken(token) {
  if (typeof token !== 'string' || token.length === 0) return '(none)';
  return `${token.slice(0, 4)}… (${token.length} chars)`;
}

function checkRowHtml(id, name, hint) {
  return `
    <li data-check-row="${id}" class="px-4 py-3.5 sm:px-5">
      <div class="flex items-start gap-3">
        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium text-white">${name}</p>
          <p class="mt-0.5 text-xs text-slate-500">${hint}</p>
          <p data-detail class="mt-1.5 hidden text-xs leading-relaxed text-slate-400"></p>
          <div data-lines class="mt-1 space-y-0.5"></div>
        </div>
        <div class="flex shrink-0 items-center gap-3 pt-0.5">
          <span data-latency class="hidden text-xs tabular-nums text-slate-500"></span>
          <span data-status>${statusPillHtml('pending')}</span>
        </div>
      </div>
    </li>`;
}

function sectionHtml(label, rows) {
  return `
    <section class="panel overflow-hidden" aria-label="${label}">
      <h2 class="border-b border-white/[0.06] px-4 py-4 text-base font-semibold text-white sm:px-5">${label}</h2>
      <ul class="divide-y divide-white/[0.06]">${rows.map((row) => checkRowHtml(...row)).join('')}</ul>
    </section>`;
}

/** Hoisted so onUnmount can run the teardown created in onMount. */
let teardown = null;

export const debugPage = {
  title: 'Connection Diagnostics',
  description:
    'Test every layer HariFile depends on from your browser — API reachability, accounts, content loading — and build a report for support.',
  // Internal support tool — not for search indexes.
  robots: 'noindex',

  render() {
    const apiHost = new URL(API_BASE_URL).host;
    return `
      <div class="mx-auto max-w-4xl">
        <header class="mb-8 text-center sm:mb-10">
          <span class="mb-5 inline-flex size-14 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-400 ring-1 ring-brand-500/25">
            ${icon('stethoscope', 'size-7')}
          </span>
          <h1 class="text-2xl font-bold tracking-tight text-white sm:text-3xl">Connection diagnostics</h1>
          <p class="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-400">
            This page tests every layer HariFile depends on — API reachability, your accounts, content
            loading — and builds a report you can send to support. Press Run diagnostics —
            it never changes anything on your accounts.
          </p>
        </header>

        <div class="space-y-5">
          <section class="panel p-5 sm:p-6" aria-label="Diagnostics controls">
            <div class="flex flex-col gap-4 sm:flex-row sm:items-center">
              <button type="button" data-start class="btn-primary shrink-0">
                ${icon('play', 'size-4')} <span>Run diagnostics</span>
              </button>
              <ul class="list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-slate-400 marker:text-slate-600">
                <li>Read-only: cached accounts are verified, never modified. The throwaway guest account is not saved, and tokens are masked in the report.</li>
                <li>Seeing an error right now? Re-run while it happens, then send the report through the
                  <a href="/contact" class="font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300">contact page</a>.</li>
                <li>Testing speed to each region instead? Use the
                  <a href="/speedtest" class="font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300">server speed test</a>.</li>
              </ul>
            </div>
          </section>

          <section data-verdict-panel class="panel hidden p-5 sm:p-6" aria-label="Diagnosis">
            <h2 class="flex items-center gap-2.5 text-base font-semibold text-white">
              ${icon('clipboard-check', 'size-4.5 text-brand-400')} Diagnosis
            </h2>
            <ul data-verdict-list class="mt-4 space-y-3"></ul>
          </section>

          ${sectionHtml('Environment', [
            ['env-browser', 'Browser', 'The user agent and language sent with every request'],
            ['env-storage', 'Storage & cookies', 'Accounts persist in localStorage — blocked storage loses them on every visit'],
            ['env-online', 'Online status', 'What the browser itself reports about the connection'],
          ])}

          ${sectionHtml('Connectivity', [
            ['net-api', 'Main API', `${apiHost} must answer {"status":"ok",…} — the app talks to this host for everything`],
            ['net-direct', 'Direct API servers', `Fallback when ${apiHost} fails: tells a domain block apart from an IP ban`],
            ['net-clock', 'Clock skew', 'Requests are signed with a 4-hour time window — a wrong clock invalidates the signature'],
            ['net-ipinfo', 'Your network identity', 'The IP, country and network the API sees — support needs this to check bans'],
            ['net-upload', 'Upload service', 'upload.gofile.io — browsing can work while uploads are blocked'],
          ])}

          ${sectionHtml('Accounts', [
            ['acc-wt', 'Request signer', 'The script that signs content requests (ad/script blockers can strip it)'],
            ['acc-cached', 'Cached accounts', 'Every account stored in this browser, verified against the API'],
            ['acc-guest', 'Guest account creation', 'The app mints a guest account on first visit — this proves it works'],
          ])}

          ${sectionHtml('Content', [
            ['content-test', 'Test folder', `The public folder gofile.io/d/${TEST_CONTENT_ID}, loaded exactly like the file manager loads yours`],
          ])}

          <section data-report-panel class="panel hidden overflow-hidden" aria-label="Report">
            <div class="flex flex-wrap items-center gap-3 border-b border-white/[0.06] px-4 py-4 sm:px-5">
              <h2 class="flex-1 text-base font-semibold text-white">Report</h2>
              <button type="button" data-copy class="btn-secondary">${icon('clipboard', 'size-4')} <span>Copy</span></button>
              <button type="button" data-download class="btn-secondary">${icon('download', 'size-4')} <span>Download .txt</span></button>
            </div>
            <pre data-report class="max-h-96 overflow-auto whitespace-pre-wrap break-all px-4 py-4 font-mono text-[11px] leading-relaxed text-slate-400 sm:px-5"></pre>
          </section>
        </div>
      </div>
    `;
  },

  onMount(outlet) {
    const startButton = $('[data-start]', outlet);
    const verdictPanel = $('[data-verdict-panel]', outlet);
    const verdictList = $('[data-verdict-list]', outlet);
    const reportPanel = $('[data-report-panel]', outlet);
    const reportEl = $('[data-report]', outlet);
    const copyButton = $('[data-copy]', outlet);
    const downloadButton = $('[data-download]', outlet);
    if (!startButton || !verdictPanel || !verdictList || !reportPanel || !reportEl) return;

    const apiHost = new URL(API_BASE_URL).host;
    const fullRun = new URLSearchParams(location.search).get('full') === '1';

    /** Records of the current run: check id -> { status, detail, latencyMs, lines }. */
    let records = new Map();
    /** Cross-check facts the verdict engine and the report read. */
    let ctx = {};
    let reportText = '';
    let run = null;

    function trackAbort(targetRun, callback) {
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

    function rowEl(id) {
      return $(`[data-check-row="${id}"]`, outlet);
    }

    function setCheck(id, status, { detail, latencyMs, lines } = {}) {
      records.set(id, { status, detail, latencyMs, lines });
      const row = rowEl(id);
      if (!row) return;
      const statusSlot = $('[data-status]', row);
      if (statusSlot) statusSlot.innerHTML = statusPillHtml(status);
      const latencySlot = $('[data-latency]', row);
      if (latencySlot) {
        latencySlot.classList.toggle('hidden', latencyMs == null);
        if (latencyMs != null) latencySlot.textContent = formatMs(latencyMs);
      }
      const detailSlot = $('[data-detail]', row);
      if (detailSlot) {
        detailSlot.classList.toggle('hidden', !detail);
        detailSlot.textContent = detail ?? '';
      }
      const linesSlot = $('[data-lines]', row);
      if (linesSlot) {
        linesSlot.innerHTML = '';
        for (const line of lines ?? []) {
          const el = document.createElement('p');
          el.className = `break-all font-mono text-[11px] leading-relaxed ${
            line.tone === 'ok' ? 'text-emerald-300/80' : line.tone === 'fail' ? 'text-red-300/80' : 'text-slate-500'
          }`;
          el.textContent = line.text;
          linesSlot.append(el);
        }
      }
      refreshIcons(); // new icon placeholders landed after the router's initial pass
    }

    const statusOf = (id) => records.get(id)?.status;

    function setRunning(running) {
      startButton.innerHTML = running
        ? `${icon('square', 'size-4')} <span>Stop</span>`
        : `${icon('play', 'size-4')} <span>Run diagnostics</span>`;
      startButton.classList.toggle('btn-primary', !running);
      startButton.classList.toggle('btn-secondary', running);
      refreshIcons();
    }

    /**
     * fetch() that never throws: resolves with ok/httpStatus/latencyMs/json/
     * serverDate, or ok:false + kind ('timeout' | 'network' | 'aborted').
     */
    async function probe(targetRun, url, { timeout = PROBE_TIMEOUT_MS } = {}) {
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeout);
      const untrack = trackAbort(targetRun, () => {
        clearTimeout(timer);
        controller.abort();
      });
      const startedAt = performance.now();
      try {
        const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
        const text = await response.text();
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          /* a proxy/gateway error page is not JSON — json stays null */
        }
        return {
          ok: true,
          httpStatus: response.status,
          latencyMs: Math.round(performance.now() - startedAt),
          json,
          // Only readable cross-origin once the API sends
          // Access-Control-Expose-Headers: Date (gofileServer CORS block).
          serverDate: response.headers.get('date'),
        };
      } catch {
        return {
          ok: false,
          latencyMs: Math.round(performance.now() - startedAt),
          kind: targetRun.aborted ? 'aborted' : timedOut ? 'timeout' : 'network',
        };
      } finally {
        clearTimeout(timer);
        untrack();
      }
    }

    /** Human detail line for a thrown ApiError, with its classification. */
    function apiErrorDetail(error) {
      if (!(error instanceof ApiError)) return error?.message ?? 'Unknown error';
      const bits = [];
      if (error.httpStatus) bits.push(`HTTP ${error.httpStatus}`);
      if (error.apiStatus) bits.push(error.apiStatus);
      const base = bits.length ? bits.join(' · ') : error.message;
      if (error.kind === 'rateLimit') return `${base} — rate-limited: wait a minute, then retry`;
      if (error.kind === 'invalid') return `${base} — the server rejected these credentials`;
      if (error.kind === 'transient' && !error.httpStatus) {
        return 'Network error — the request never completed (block, reset or timeout)';
      }
      return error.apiMessage ? `${base} · ${error.apiMessage}` : base;
    }

    function probeFailDetail(result) {
      if (result.kind === 'timeout') {
        return `No answer within ${PROBE_TIMEOUT_MS / 1000} s — dropped packets (typical of an IP ban or a silent block)`;
      }
      return 'Connection failed — DNS resolution, a reset, or an interceptor (antivirus/ad-blocker) blocking it';
    }

    // ---------------------------------------------------------------- checks

    function checkEnvironment() {
      setCheck('env-browser', 'info', {
        detail: `${navigator.userAgent} · language ${navigator.language || 'unknown'}`,
      });

      let storageOk = false;
      try {
        const key = 'gofile.debug.storageTest';
        localStorage.setItem(key, '1');
        storageOk = localStorage.getItem(key) === '1';
        localStorage.removeItem(key);
      } catch {
        storageOk = false;
      }
      const cookiesOk = navigator.cookieEnabled === true;
      ctx.storage = { localStorage: storageOk, cookies: cookiesOk };
      setCheck(
        'env-storage',
        storageOk && cookiesOk ? 'ok' : storageOk || cookiesOk ? 'warn' : 'fail',
        {
          detail: `localStorage: ${storageOk ? 'available' : 'BLOCKED'} · cookies: ${cookiesOk ? 'enabled' : 'BLOCKED'}${
            storageOk ? '' : ' — accounts cannot persist between visits without localStorage'
          }`,
        }
      );

      const online = navigator.onLine !== false;
      ctx.online = online;
      setCheck('env-online', online ? 'ok' : 'fail', {
        detail: online ? 'The browser reports a network connection' : 'The browser reports being OFFLINE',
      });
    }

    async function checkMainApi(targetRun) {
      const result = await probe(targetRun, `${API_BASE_URL}/`);
      ctx.apiProbe = result;
      if (targetRun.aborted) return;
      const server = result.json?.data;
      if (result.ok && result.json?.status === 'ok' && typeof server === 'string') {
        ctx.apiServer = server;
        setCheck('net-api', 'ok', {
          detail: `${apiHost} answered correctly — routed to server ${server}`,
          latencyMs: result.latencyMs,
        });
      } else if (result.ok) {
        setCheck('net-api', 'fail', {
          detail: `${apiHost} answered HTTP ${result.httpStatus} but not the expected payload — something is intercepting the response (proxy, antivirus)`,
          latencyMs: result.latencyMs,
        });
      } else {
        setCheck('net-api', 'fail', { detail: `${apiHost}: ${probeFailDetail(result)}`, latencyMs: result.latencyMs });
      }
    }

    async function checkDirectServers(targetRun) {
      const results = await Promise.all(
        DIRECT_API_HOSTS.map(async (host) => ({ host, ...(await probe(targetRun, `https://${host}/`)) }))
      );
      if (targetRun.aborted) return;
      ctx.directResults = results;
      const reachable = results.filter((r) => r.ok && r.json?.status === 'ok' && r.json?.data === r.host.slice(0, -'.gofile.io'.length));
      setCheck('net-direct', reachable.length === results.length ? 'ok' : reachable.length === 0 ? 'fail' : 'warn', {
        detail: `${reachable.length} of ${results.length} API servers answered directly`,
        lines: results.map((r) => ({
          text: `${r.host} — ${
            r.ok && r.json?.status === 'ok'
              ? `OK (${typeof r.json.data === 'string' ? r.json.data : 'unexpected payload'}, ${formatMs(r.latencyMs)})`
              : r.ok
                ? `answered HTTP ${r.httpStatus} with an unexpected payload`
                : r.kind === 'timeout'
                  ? 'TIMEOUT — no answer'
                  : 'FAILED — connection error'
          }`,
          tone: r.ok && r.json?.status === 'ok' ? 'ok' : 'fail',
        })),
      });
    }

    function checkClockSkew() {
      // The Date header of the first successful API probe (main host, else
      // any direct server) is the reference clock.
      const candidates = [ctx.apiProbe, ...(ctx.directResults ?? [])];
      const reference = candidates.find((r) => r?.ok && r.serverDate);
      if (!reference) {
        setCheck('net-clock', 'skip', {
          detail: 'The API does not expose its clock to the browser yet — skew check unavailable',
        });
        return;
      }
      const skewMs = Date.now() - Date.parse(reference.serverDate); // > 0: client AHEAD
      ctx.skewMs = skewMs;
      const abs = Math.abs(skewMs);
      const phrase = skewMs >= 0 ? 'ahead of' : 'behind';
      const magnitude = abs >= 60_000 ? `${(abs / 60_000).toFixed(1)} min` : `${(abs / 1000).toFixed(1)} s`;
      if (abs > SKEW_FAIL_MS) {
        setCheck('net-clock', 'fail', {
          detail: `Your clock is ${magnitude} ${phrase} the server — request signatures cannot validate: fix the date/time, then wait one hour (a ban may already be active)`,
        });
      } else if (abs > SKEW_WARN_MS) {
        setCheck('net-clock', 'warn', {
          detail: `Your clock is ${magnitude} ${phrase} the server — fine now, but it can cross a signature window boundary; enable automatic time sync`,
        });
      } else {
        setCheck('net-clock', 'ok', { detail: `Your clock matches the server (${magnitude} ${phrase})` });
      }
    }

    async function checkIpInfo(targetRun) {
      // The main API first; when it is blocked, any direct server that
      // answered still reveals the caller's IP identity for the report.
      try {
        const info = await apiFetch('/ipinfo', { timeout: API_CALL_TIMEOUT_MS });
        if (targetRun.aborted) return;
        ctx.ipInfo = info;
        setCheck('net-ipinfo', 'info', {
          detail: `${info.ip ?? '?'} · ${info.country ?? '?'} · ${[info.asnName, info.asnNumber].filter(Boolean).join(' · ') || '?'} · ${info.cidr ?? '?'}`,
        });
        return;
      } catch {
        /* fall through to direct servers */
      }
      const direct = (ctx.directResults ?? []).find((r) => r.ok && r.json?.status === 'ok');
      if (direct) {
        const result = await probe(targetRun, `https://${direct.host}/ipinfo`);
        if (targetRun.aborted) return;
        if (result.ok && result.json?.status === 'ok' && result.json.data) {
          const info = result.json.data;
          ctx.ipInfo = info;
          setCheck('net-ipinfo', 'info', {
            detail: `${info.ip ?? '?'} · ${info.country ?? '?'} · ${[info.asnName, info.asnNumber].filter(Boolean).join(' · ') || '?'} · ${info.cidr ?? '?'} (via ${direct.host})`,
          });
          return;
        }
      }
      if (targetRun.aborted) return;
      setCheck('net-ipinfo', 'skip', { detail: 'No API server answered — the network identity could not be determined' });
    }

    async function checkUploadService(targetRun) {
      const result = await probe(targetRun, UPLOAD_INFO_URL);
      ctx.upload = result;
      if (targetRun.aborted) return;
      const server = result.json?.data?.server;
      if (result.ok && typeof server === 'string') {
        setCheck('net-upload', 'ok', {
          detail: `upload.gofile.io answered — your uploads would be routed to ${server}`,
          latencyMs: result.latencyMs,
        });
      } else {
        setCheck('net-upload', 'warn', {
          detail: result.ok
            ? `upload.gofile.io answered HTTP ${result.httpStatus} with an unexpected payload`
            : `upload.gofile.io: ${probeFailDetail(result)} — uploads would fail even if browsing works`,
          latencyMs: result.latencyMs,
        });
      }
    }

    async function checkSigner() {
      try {
        // generateWT (core/wt.js) is an async bridge — without the await the
        // sample is a Promise and the hex check below always fails.
        const sample = await generateWT('0'.repeat(32));
        if (typeof sample === 'string' && /^[0-9a-f]{64}$/.test(sample)) {
          ctx.wtOk = true;
          setCheck('acc-wt', 'ok', { detail: 'The request-signing script is loaded and produces valid signatures' });
          return;
        }
        throw new Error('unexpected output');
      } catch (error) {
        ctx.wtOk = false;
        if (error?.code === 'appExpired') {
          // Deliberate gate (core/wt.js), not a broken signer: the page has
          // been open too long and signing is blocked until it is refreshed.
          setCheck('acc-wt', 'fail', {
            detail: 'The page has been open for over 6 hours — request signing is intentionally blocked until the page is refreshed',
          });
          return;
        }
        setCheck('acc-wt', 'fail', {
          detail: `The signing script failed (${error?.message ?? 'unknown'}) — an ad/script blocker likely stripped it; content requests cannot be signed, and the server bans invalid signatures`,
        });
      }
    }

    async function checkCachedAccounts(targetRun) {
      const accounts = listAccounts();
      ctx.cachedResults = [];
      if (accounts.length === 0) {
        setCheck('acc-cached', 'info', { detail: 'No account is stored in this browser' });
        return;
      }
      for (const account of accounts) {
        if (targetRun.aborted) return;
        const startedAt = performance.now();
        let entry;
        try {
          // apiFetch directly — NOT the account service: a diagnostic must
          // never mutate the store (the service drops rejected tokens).
          const data = await apiFetch('/accounts/website', { token: account.token, timeout: API_CALL_TIMEOUT_MS });
          entry = {
            outcome: 'valid',
            id: account.id,
            email: data.email ?? account.email,
            tier: data.tier ?? account.tier,
            latencyMs: Math.round(performance.now() - startedAt),
          };
        } catch (error) {
          entry = {
            outcome: error instanceof ApiError && error.kind === 'invalid' ? 'invalid' : 'unverified',
            id: account.id,
            email: account.email,
            tier: account.tier,
            latencyMs: Math.round(performance.now() - startedAt),
            detail: apiErrorDetail(error),
          };
        }
        ctx.cachedResults.push(entry);
      }
      if (targetRun.aborted) return;
      const invalid = ctx.cachedResults.filter((r) => r.outcome === 'invalid').length;
      const unverified = ctx.cachedResults.filter((r) => r.outcome === 'unverified').length;
      setCheck('acc-cached', invalid || unverified ? (invalid ? 'fail' : 'warn') : 'ok', {
        detail:
          invalid || unverified
            ? `${ctx.cachedResults.length - invalid - unverified} valid · ${invalid} rejected by the server · ${unverified} could not be verified`
            : `${ctx.cachedResults.length} cached account${ctx.cachedResults.length > 1 ? 's' : ''}, all verified`,
        lines: ctx.cachedResults.map((r) => ({
          text: `${r.email ?? '(no email)'} — tier ${r.tier ?? '?'} · token ${maskToken(
            accounts.find((a) => a.id === r.id)?.token
          )} — ${
            r.outcome === 'valid'
              ? `VALID (${formatMs(r.latencyMs)})`
              : r.outcome === 'invalid'
                ? `REJECTED — ${r.detail}`
                : `UNVERIFIED — ${r.detail}`
          }`,
          tone: r.outcome === 'valid' ? 'ok' : 'fail',
        })),
      });
    }

    async function checkGuestCreation(targetRun) {
      const startedAt = performance.now();
      try {
        // Same pair of calls the account service makes — minus the store:
        // the throwaway guest is never attached to this browser. The token
        // survives only on ctx so the content check can sign with it.
        const created = await apiFetch('/accounts', { method: 'POST', timeout: API_CALL_TIMEOUT_MS });
        if (targetRun.aborted) return;
        ctx.guestToken = created.token;
        const data = await apiFetch('/accounts/website', { token: created.token, timeout: API_CALL_TIMEOUT_MS });
        ctx.guest = {
          outcome: 'valid',
          id: data.id ?? created.id,
          latencyMs: Math.round(performance.now() - startedAt),
        };
        setCheck('acc-guest', 'ok', {
          detail: `A throwaway guest account was created and verified (id ${data.id ?? created.id}) — it was not saved`,
          latencyMs: ctx.guest.latencyMs,
        });
      } catch (error) {
        if (targetRun.aborted) return;
        ctx.guest = { outcome: 'error', detail: apiErrorDetail(error), latencyMs: Math.round(performance.now() - startedAt) };
        setCheck('acc-guest', 'fail', { detail: ctx.guest.detail, latencyMs: ctx.guest.latencyMs });
      }
    }

    async function checkContent(targetRun) {
      // Token preference: the active account, then any VALID cached one,
      // then the throwaway guest — never a token the API already rejected.
      const active = getActiveAccount();
      const cached = ctx.cachedResults ?? [];
      const validIds = new Set(cached.filter((r) => r.outcome === 'valid').map((r) => r.id));
      let token = null;
      let tokenLabel = null;
      if (active && validIds.has(active.id)) {
        token = active.token;
        tokenLabel = `active account (${active.email ?? active.id})`;
      } else {
        const fallback = listAccounts().find((a) => validIds.has(a.id));
        if (fallback) {
          token = fallback.token;
          tokenLabel = `cached account (${fallback.email ?? fallback.id})`;
        } else if (ctx.guest?.outcome === 'valid' && ctx.guestToken) {
          token = ctx.guestToken;
          tokenLabel = 'throwaway guest account';
        }
      }
      if (!token) {
        setCheck('content-test', 'skip', {
          detail: 'No working account token is available — the folder request cannot be signed',
        });
        return;
      }
      const startedAt = performance.now();
      try {
        // The REAL getFolder — same query, same headers (Authorization,
        // X-Website-Token, X-BL) as the file manager behind /d/:contentId.
        const { data } = await getFolder(token, TEST_CONTENT_ID);
        if (targetRun.aborted) return;
        const latencyMs = Math.round(performance.now() - startedAt);
        if (data?.canAccess === false) {
          const gate = data.passwordStatus ?? (data.public === false ? 'not public' : 'restricted');
          ctx.content = { outcome: 'gate', detail: gate, latencyMs };
          setCheck('content-test', 'warn', {
            detail: `The folder answered but reports an access gate (${gate}) — the request pipeline itself works`,
            latencyMs,
          });
          return;
        }
        const children = data?.children ? Object.keys(data.children).length : 0;
        ctx.content = { outcome: 'ok', name: data?.name, children, latencyMs };
        setCheck('content-test', 'ok', {
          detail: `Folder "${data?.name ?? '?'}" loaded with ${children} item${children === 1 ? '' : 's'} — signed as the ${tokenLabel}`,
          latencyMs,
        });
      } catch (error) {
        if (targetRun.aborted) return;
        const latencyMs = Math.round(performance.now() - startedAt);
        ctx.content = { outcome: 'error', detail: apiErrorDetail(error), latencyMs };
        setCheck('content-test', 'fail', { detail: ctx.content.detail, latencyMs });
      }
    }

    // -------------------------------------------------------------- verdicts

    function computeVerdicts() {
      const verdicts = [];
      const push = (severity, title, body) => verdicts.push({ severity, title, body });

      if (ctx.online === false) {
        push('fail', 'The browser reports no network connection', 'Check the connection (or VPN) and run the diagnostics again.');
      }

      const apiOk = statusOf('net-api') === 'ok';
      if (!apiOk && ctx.directResults) {
        const reachable = ctx.directResults.filter((r) => r.ok && r.json?.status === 'ok').length;
        const total = ctx.directResults.length;
        if (reachable === 0) {
          push(
            'fail',
            'No HariFile server is reachable from this connection',
            `${apiHost} and all ${total} API servers failed. The whole gofile.io infrastructure is blocked for you: check the internet connection itself, then VPN, firewall, antivirus web protection — or the ISP/country blocks gofile.io entirely.`
          );
        } else if (reachable < total) {
          push(
            'fail',
            `${apiHost} is unreachable and ${total - reachable} of ${total} direct servers fail too`,
            'A partial pattern usually means your IP is TEMPORARILY BANNED on the failing servers (an invalid request signature triggers an automatic one-hour ban) — or your network blocks specific hosts. Wait one hour, fix any clock skew, disable User-Agent-spoofing extensions, then retry. Another network (mobile hotspot) confirms it instantly.'
          );
        } else {
          push(
            'fail',
            `${apiHost} is blocked, but every API server answers directly`,
            'The domain itself is being filtered: DNS manipulation, a hosts-file entry, antivirus "web shield", or an ad/privacy blocker. Switch DNS to 1.1.1.1 or 8.8.8.8, disable web protection for gofile.io, and check the hosts file.'
          );
        }
      }

      if (statusOf('net-clock') === 'fail') {
        push(
          'fail',
          'The system clock is too far off',
          'Content requests are signed with a 4-hour time window; this clock falls outside it, so every signature is invalid — and invalid signatures trigger an automatic one-hour IP ban. Enable automatic date/time, then wait for the ban to expire.'
        );
      } else if (statusOf('net-clock') === 'warn') {
        push('warn', 'The system clock drifts', 'It still validates today, but a larger drift breaks request signatures. Enable automatic date/time synchronization.');
      }

      if (statusOf('acc-wt') === 'fail') {
        push(
          'fail',
          'The request-signing script is missing or blocked',
          'An ad/script blocker (or a strict browser policy) stripped a required script, so content requests go out unsigned and get rejected — with an automatic one-hour IP ban on top. Whitelist gofile.io in the blocker and reload.'
        );
      }

      if (ctx.storage && ctx.storage.localStorage === false) {
        push('warn', 'Browser storage is blocked', 'Accounts cannot persist between visits without localStorage — every visit starts as a fresh guest. Allow site data for gofile.io.');
      }

      const invalidAccounts = (ctx.cachedResults ?? []).filter((r) => r.outcome === 'invalid');
      if (invalidAccounts.length > 0) {
        push(
          'warn',
          `${invalidAccounts.length} cached account${invalidAccounts.length > 1 ? 's were' : ' was'} rejected by the server`,
          'The stored tokens are stale (rotated or deleted server-side). The app removes them automatically; log in again with your email to reattach the account.'
        );
      }
      const unverifiedAccounts = (ctx.cachedResults ?? []).filter((r) => r.outcome === 'unverified');
      if (apiOk && unverifiedAccounts.length > 0) {
        push(
          'warn',
          `${unverifiedAccounts.length} cached account${unverifiedAccounts.length > 1 ? 's' : ''} could not be verified`,
          'The API answers but these verifications failed — usually a transient error or a rate limit. They stay cached; re-run the diagnostics in a minute.'
        );
      }

      if (apiOk && statusOf('acc-guest') === 'fail') {
        push(
          'fail',
          'Account creation failed although the API answers',
          `Guest account minting returned: ${ctx.guest?.detail ?? 'unknown error'}. This usually means the account-creation rate limit was hit — wait a minute and re-run. Otherwise send this report to support.`
        );
      }

      if (apiOk && statusOf('content-test') === 'fail') {
        push(
          'fail',
          'The test folder could not be loaded although the API answers',
          `The exact request the file manager makes failed with: ${ctx.content?.detail ?? 'unknown error'}. A rate limit is the common cause — wait a minute and re-run. If it persists, send this report to support.`
        );
      }

      if (statusOf('net-upload') === 'warn') {
        push('warn', 'The upload service is unreachable', 'upload.gofile.io does not answer correctly — uploads would fail even though browsing works. The same blockers apply as for the API domain.');
      }

      if (verdicts.length === 0) {
        push(
          'ok',
          'No problem detected',
          'Every layer the app depends on answered correctly. If you still see errors they are intermittent — re-run this page while the problem is happening and send the report to support.'
        );
      } else if (!verdicts.some((v) => v.severity === 'fail')) {
        push('ok', 'Nothing blocking detected', 'Only warnings — HariFile should work. If it does not, re-run while the problem happens and send the report to support.');
      }
      return verdicts;
    }

    function renderVerdicts(verdicts) {
      verdictList.innerHTML = verdicts
        .map((v) => {
          const style = VERDICT_STYLES[v.severity] ?? VERDICT_STYLES.warn;
          return `
          <li class="flex items-start gap-3">
            <span class="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg ring-1 ${style.cls}">
              ${icon(style.iconName, 'size-4')}
            </span>
            <div class="min-w-0">
              <p class="text-sm font-semibold text-white">${escapeHtml(v.title)}</p>
              <p class="mt-0.5 text-xs leading-relaxed text-slate-400">${escapeHtml(v.body)}</p>
            </div>
          </li>`;
        })
        .join('');
      verdictPanel.classList.remove('hidden');
      refreshIcons();
    }

    // ---------------------------------------------------------------- report

    const REPORT_LABELS = {
      'env-browser': 'Browser',
      'env-storage': 'Storage & cookies',
      'env-online': 'Online status',
      'net-api': 'Main API',
      'net-direct': 'Direct API servers',
      'net-clock': 'Clock skew',
      'net-ipinfo': 'Network identity',
      'net-upload': 'Upload service',
      'acc-wt': 'Request signer',
      'acc-cached': 'Cached accounts',
      'acc-guest': 'Guest account creation',
      'content-test': 'Test folder',
    };

    function buildReport(verdicts, { stopped = false } = {}) {
      const lines = [];
      lines.push(`HariFile diagnostics report — ${new Date().toISOString()}${stopped ? ' (stopped before completion)' : ''}`);
      lines.push(`Page: ${location.origin}/debug · API: ${API_BASE_URL} · host: ${location.hostname} (${IS_PROD_HOST ? 'production' : 'non-production'})`);
      lines.push('');
      lines.push('ENVIRONMENT');
      lines.push(`Browser: ${navigator.userAgent}`);
      lines.push(`Language: ${navigator.language || '?'} · Platform: ${navigator.platform || '?'}`);
      lines.push(
        `Online: ${ctx.online === false ? 'no' : 'yes'} · localStorage: ${ctx.storage?.localStorage === false ? 'BLOCKED' : 'ok'} · cookies: ${
          ctx.storage?.cookies === false ? 'BLOCKED' : 'ok'
        }`
      );
      lines.push('');
      if (ctx.ipInfo) {
        lines.push('YOUR NETWORK');
        lines.push(
          `IP: ${ctx.ipInfo.ip ?? '?'} · ${ctx.ipInfo.country ?? '?'} · ${[ctx.ipInfo.asnName, ctx.ipInfo.asnNumber].filter(Boolean).join(' · ') || '?'} · ${ctx.ipInfo.cidr ?? '?'}`
        );
        lines.push('');
      }
      lines.push('CHECKS');
      for (const [id, label] of Object.entries(REPORT_LABELS)) {
        const record = records.get(id);
        if (!record) continue;
        const latency = record.latencyMs != null ? ` (${formatMs(record.latencyMs)})` : '';
        lines.push(`[${record.status.toUpperCase()}] ${label}${latency}${record.detail ? ` — ${record.detail}` : ''}`);
        for (const line of record.lines ?? []) lines.push(`  ${line.text}`);
      }
      lines.push('');
      lines.push('ACCOUNTS');
      const cached = ctx.cachedResults ?? [];
      lines.push(`Cached accounts: ${cached.length}`);
      for (const account of cached) {
        lines.push(
          `- ${account.email ?? '(no email)'} · tier ${account.tier ?? '?'} · id ${account.id ?? '?'} — ${account.outcome.toUpperCase()}${account.detail ? ` (${account.detail})` : ''}`
        );
      }
      if (ctx.guest) {
        lines.push(
          ctx.guest.outcome === 'valid'
            ? `Throwaway guest: created and verified (id ${ctx.guest.id}) — not saved`
            : `Throwaway guest: FAILED — ${ctx.guest.detail}`
        );
      }
      lines.push('');
      lines.push('DIAGNOSIS');
      for (const v of verdicts) lines.push(`[${v.severity.toUpperCase()}] ${v.title} — ${v.body}`);
      lines.push('');
      lines.push('JSON');
      lines.push(
        JSON.stringify({
          generatedAt: new Date().toISOString(),
          stopped,
          page: `${location.origin}/debug`,
          apiBaseUrl: API_BASE_URL,
          host: location.hostname,
          productionHost: IS_PROD_HOST,
          userAgent: navigator.userAgent,
          language: navigator.language,
          platform: navigator.platform,
          online: ctx.online,
          storage: ctx.storage,
          ipInfo: ctx.ipInfo ?? null,
          apiServer: ctx.apiServer ?? null,
          skewMs: ctx.skewMs ?? null,
          checks: Object.fromEntries(records),
          directServers: (ctx.directResults ?? []).map((r) => ({
            host: r.host,
            ok: r.ok && r.json?.status === 'ok',
            httpStatus: r.httpStatus ?? null,
            latencyMs: r.latencyMs,
            kind: r.kind ?? null,
          })),
          accounts: cached.map((a) => ({ id: a.id, email: a.email, tier: a.tier, outcome: a.outcome, detail: a.detail ?? null })),
          guest: ctx.guest ? { outcome: ctx.guest.outcome, id: ctx.guest.id ?? null, detail: ctx.guest.detail ?? null } : null,
          content: ctx.content ?? null,
          upload: ctx.upload ? { ok: ctx.upload.ok === true, httpStatus: ctx.upload.httpStatus ?? null, kind: ctx.upload.kind ?? null } : null,
          verdicts,
        })
      );
      return lines.join('\n');
    }

    // ------------------------------------------------------------------ run

    async function startRun() {
      if (run && !run.settled) return; // a run is in flight or still unwinding
      const currentRun = { aborted: false, settled: false, abortCallbacks: new Set() };
      run = currentRun;
      records = new Map();
      ctx = {};
      reportText = '';

      for (const id of Object.keys(REPORT_LABELS)) setCheck(id, 'pending', {});
      verdictPanel.classList.add('hidden');
      reportPanel.classList.add('hidden');
      setRunning(true);

      const finish = (stopped) => {
        stopRun(currentRun);
        currentRun.settled = true;
        setRunning(false);
        if (stopped) {
          // Rows that never settled must not keep a spinning "Running" pill.
          for (const [id, record] of records) {
            if (record.status === 'running' || record.status === 'pending') setCheck(id, 'skip', { detail: 'Not completed — run stopped' });
          }
        }
        const verdicts = computeVerdicts();
        renderVerdicts(verdicts);
        reportText = buildReport(verdicts, { stopped });
        reportEl.textContent = reportText;
        reportPanel.classList.remove('hidden');
      };

      try {
        checkEnvironment();

        setCheck('net-api', 'running', {});
        await checkMainApi(currentRun);
        if (currentRun.aborted) return finish(true);

        // The direct-server sweep: only when the main host failed (its whole
        // point is the differential), or on demand with ?full=1.
        if (statusOf('net-api') !== 'ok' || fullRun) {
          setCheck('net-direct', 'running', {});
          await checkDirectServers(currentRun);
        } else {
          setCheck('net-direct', 'skip', { detail: `${apiHost} answered — the fallback test is not needed (force it with ?full=1)` });
        }
        if (currentRun.aborted) return finish(true);

        checkClockSkew();

        setCheck('net-ipinfo', 'running', {});
        setCheck('net-upload', 'running', {});
        await Promise.all([checkIpInfo(currentRun), checkUploadService(currentRun)]);
        if (currentRun.aborted) return finish(true);

        await checkSigner();

        setCheck('acc-cached', 'running', {});
        await checkCachedAccounts(currentRun);
        if (currentRun.aborted) return finish(true);

        setCheck('acc-guest', 'running', {});
        await checkGuestCreation(currentRun);
        if (currentRun.aborted) return finish(true);

        setCheck('content-test', 'running', {});
        await checkContent(currentRun);
        if (currentRun.aborted) return finish(true);

        finish(false);
      } catch (error) {
        console.error('[debug] run failed:', error);
        finish(true);
      }
    }

    async function copyReport() {
      if (!reportText) return;
      let ok;
      try {
        await navigator.clipboard.writeText(reportText);
        ok = true;
      } catch {
        // execCommand fallback — the async clipboard API needs a secure context/permission.
        const area = document.createElement('textarea');
        area.value = reportText;
        area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
        document.body.append(area);
        area.select();
        try {
          ok = document.execCommand('copy');
        } catch {
          ok = false;
        }
        area.remove();
      }
      if (ok) toast.success('Report copied to clipboard');
      else toast.error('Clipboard unavailable — copy it manually');
    }

    function downloadReport() {
      if (!reportText) return;
      const blob = new Blob([reportText], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `gofile-diagnostics-${new Date().toISOString().replaceAll(':', '-')}.txt`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    startButton.addEventListener('click', () => {
      if (run && !run.settled) stopRun(run);
      else startRun();
    });
    copyButton?.addEventListener('click', copyReport);
    downloadButton?.addEventListener('click', downloadReport);

    teardown = () => {
      stopRun(run);
      if (run) run.settled = true;
    };
  },

  onUnmount() {
    teardown?.();
    teardown = null;
  },
};
