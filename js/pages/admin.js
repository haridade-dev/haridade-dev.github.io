/** Admin page (/admin) — internal console. URL-only (no nav entry), noindex. */
import { $, escapeHtml, formatBytes, formatCount, formatDate, icon, refreshIcons } from '../core/dom.js';
import { popup } from '../ui/popup.js';
import { toast } from '../ui/toast.js';
import { jsonTree } from '../ui/jsonTree.js';
import { accountsReady } from '../accounts/accountService.js';
import { getActiveAccount, store } from '../accounts/accountStore.js';
import { ApiError } from '../services/api.js';
import {
  getAdminInfo,
  generateGovReport,
  generateVisitorsReport,
  addPremium,
  addCredit,
  downgradeToStandard,
} from '../services/admin.js';

const isStaff = (account) => account?.isModerator === true || account?.isAdmin === true;

const UUID_RE = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/;
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const MD5_RE = /\b[0-9a-fA-F]{32}\b/;
const IPV4_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;

const BTN_SM = 'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const BTN_SECONDARY_SM = `${BTN_SM} border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 hover:text-white`;

const REPORTS = {
  gov: {
    title: 'Government report',
    icon: 'file-text',
    blurb: 'Full account and content history report — deleted files included. Paste IP addresses, IDs, links or codes (one per line) — duplicate accounts are merged. IP searches scan retained records and can take 5 minutes or more; keep this page open. Each matched account gets its full available history. IPv6 must match the stored spelling.',
    placeholder: 'IP address, account ID, content ID, share code or HariFile link — one per line…',
    emptyError: 'Enter an IP address, account ID, content ID or share code.',
    multiline: true,
    filename: (query) => govReportFilename(query),
  },
  visitors: {
    title: 'Visitors report (24h)',
    icon: 'users',
    blurb: 'Every authenticated download of a folder — or made by an account — over the last 24 hours.',
    placeholder: 'Folder ID or account ID…',
    emptyError: 'Enter a folder ID or an account ID.',
    filename: (query) => `visitors_report_${safeName(query)}.txt`,
  },
};

let view = null;

function safeName(query) {
  return (query || 'report').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) || 'report';
}

function firstQueryToken(query) {
  const token = (query || '').split(/[\s,;]+/).filter(Boolean)[0] || 'report';
  return token.match(/gofile\.io\/d\/([a-z0-9]{8}|[a-z0-9]{6})/i)?.[1] ?? token;
}

function govReportFilename(query) {
  const isBatch = (query || '').split(/[\s,;]+/).filter(Boolean).length > 1;
  if (isBatch) return 'gov_report_batch.txt';
  return `gov_report_${safeName(firstQueryToken(query))}.txt`;
}

function extractQuery(raw) {
  const text = raw.trim();
  if (!text) return '';
  return text.match(UUID_RE)?.[0] ?? text.match(EMAIL_RE)?.[0] ?? text.match(MD5_RE)?.[0] ?? text.match(IPV4_RE)?.[0] ?? text;
}

function resultKind(data) {
  if (Array.isArray(data)) return 'matches';
  if (data && typeof data === 'object') {
    if (data.tier && data._id) return 'account';
    if (data.type === 'folder' || data.type === 'file') return 'content';
    if (data.dataCount !== undefined || 'ipinfo' in data) return 'ip';
  }
  return 'raw';
}

function apiErrorText(error) {
  if (error instanceof ApiError) {
    if (error.apiMessage) return error.apiMessage;
    if (error.kind === 'invalid') return 'Admin access required — the token was rejected.';
    if (error.kind === 'transient') return 'Network error — please try again.';
    return error.apiStatus ?? 'Request failed.';
  }
  return 'Request failed — please try again.';
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success({ title: 'Copied to clipboard' });
  } catch {
    toast.error({ title: 'Could not copy' });
  }
}

function downloadText(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename; // download anchors bypass the SPA router
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sumDeep(value) {
  if (typeof value === 'number') return value;
  if (value && typeof value === 'object') return Object.values(value).reduce((total, entry) => total + sumDeep(entry), 0);
  return 0;
}

// ---------- HTML fragments ----------

function copyButton(value, label) {
  return `<button type="button" data-action="copy" data-copy="${escapeHtml(value)}" title="Copy ${label}" aria-label="Copy ${label}"
    class="inline-flex shrink-0 items-center text-slate-500 transition-colors hover:text-white">${icon('copy', 'size-3')}</button>`;
}

function dlRow(label, valueHtml) {
  return `
    <div class="min-w-0">
      <dt class="text-[10px] font-semibold uppercase tracking-wide text-slate-600">${label}</dt>
      <dd class="mt-0.5 flex items-center gap-1.5 text-slate-300">${valueHtml}</dd>
    </div>`;
}

function tierBadgeHtml(doc) {
  if (doc.tier === 'premium') {
    let desc = '';
    if (doc.premiumType === 'subscription') {
      desc = `subscription${doc.subscriptionProvider ? ` (${doc.subscriptionProvider})` : ''}`;
      if (doc.subscriptionProvider === 'internal' && doc.subscriptionEndDate) {
        const days = Math.max(0, Math.ceil((doc.subscriptionEndDate - Date.now() / 1000) / 86400));
        desc += ` — ${days} day${days === 1 ? '' : 's'} left`;
      }
    } else if (doc.premiumType === 'credit') {
      desc = `pay-as-you-go (credit: ${doc.credit != null ? `$${doc.credit}` : '?'})`;
    }
    return `<span class="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/25">${icon('crown', 'size-3 text-amber-400')} Premium${desc ? ` · ${escapeHtml(desc)}` : ''}</span>`;
  }
  const label = doc.tier === 'guest' ? 'Guest' : 'Standard';
  return `<span class="inline-flex items-center gap-1.5 rounded-full bg-slate-500/10 px-2.5 py-0.5 text-xs font-semibold text-slate-300 ring-1 ring-slate-500/25">${icon('user', 'size-3')} ${label}</span>`;
}

function accountSummaryHtml(doc) {
  const email = typeof doc.email === 'string' ? doc.email : null;
  return `
    <section class="panel p-4 sm:p-5">
      <div class="flex flex-wrap items-center gap-3">
        <span class="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/10 text-brand-400 ring-1 ring-brand-500/25">${icon('user', 'size-5')}</span>
        <div class="min-w-0 flex-1">
          <p class="flex items-center gap-1.5 text-sm font-semibold text-white">
            <span class="truncate">${escapeHtml(email ?? 'Guest account')}</span>
            ${email ? copyButton(email, 'email') : ''}
          </p>
          <p class="mt-0.5 flex items-center gap-1.5 font-mono text-xs text-slate-500">
            <span class="truncate">${escapeHtml(doc._id)}</span>
            ${copyButton(doc._id, 'account ID')}
          </p>
        </div>
        ${tierBadgeHtml(doc)}
      </div>
      <dl class="mt-4 grid gap-x-6 gap-y-3 text-xs sm:grid-cols-3">
        ${dlRow('Created', escapeHtml(formatDate(doc.createTime) || '—'))}
        ${doc.createIp ? dlRow('Created from IP', `<span class="font-mono">${escapeHtml(doc.createIp)}</span> ${copyButton(doc.createIp, 'IP address')}`) : ''}
        ${doc.rootFolder ? dlRow('Root folder', `<span class="min-w-0 truncate font-mono">${escapeHtml(doc.rootFolder)}</span> ${copyButton(doc.rootFolder, 'root folder ID')}`) : ''}
        ${doc.subscriptionEndDate ? dlRow('Subscription ends', escapeHtml(formatDate(doc.subscriptionEndDate))) : ''}
        ${doc.credit != null ? dlRow('Credit', `$${escapeHtml(String(doc.credit))}`) : ''}
      </dl>
      ${doc.tier === 'guest' ? `<p class="mt-3 text-xs text-slate-600">Guest account — premium, credit and downgrade actions are unavailable.</p>` : ''}
    </section>`;
}

function contentSummaryHtml(doc) {
  const isFolder = doc.type === 'folder';
  return `
    <section class="panel p-4 sm:p-5">
      <div class="flex flex-wrap items-center gap-3">
        <span class="inline-flex size-10 shrink-0 items-center justify-center rounded-xl ${isFolder ? 'bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/25' : 'bg-sky-500/10 text-sky-400 ring-1 ring-sky-500/25'}">${icon(isFolder ? 'folder' : 'file', 'size-5')}</span>
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-semibold text-white">${escapeHtml(doc.name || 'Unnamed')}</p>
          <p class="mt-0.5 flex items-center gap-1.5 font-mono text-xs text-slate-500">
            <span class="truncate">${escapeHtml(doc._id)}</span>
            ${copyButton(doc._id, 'content ID')}
          </p>
        </div>
        <span class="rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${isFolder ? 'bg-amber-500/10 text-amber-300 ring-amber-500/25' : 'bg-sky-500/10 text-sky-300 ring-sky-500/25'}">${isFolder ? 'Folder' : 'File'}</span>
      </div>
      <dl class="mt-4 grid gap-x-6 gap-y-3 text-xs sm:grid-cols-3">
        ${doc.owner ? dlRow('Owner', `
          <span class="min-w-0 truncate font-mono">${escapeHtml(doc.owner)}</span>
          ${copyButton(doc.owner, 'owner account ID')}
          <button type="button" data-action="lookup" data-lookup="${escapeHtml(doc.owner)}" class="${BTN_SECONDARY_SM} ml-1 shrink-0">${icon('search', 'size-3')} Look up</button>`) : ''}
        ${doc.code ? dlRow('Share link', `<a href="/d/${escapeHtml(doc.code)}" class="truncate font-mono text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300">/d/${escapeHtml(doc.code)}</a>`) : ''}
        ${dlRow('Created', escapeHtml(formatDate(doc.createTime) || '—'))}
        ${!isFolder && doc.size != null ? dlRow('Size', escapeHtml(formatBytes(doc.size))) : ''}
        ${!isFolder && doc.md5 ? dlRow('MD5', `<span class="min-w-0 truncate font-mono">${escapeHtml(doc.md5)}</span> ${copyButton(doc.md5, 'MD5')}`) : ''}
        ${doc.createIp ? dlRow('Uploaded from IP', `<span class="font-mono">${escapeHtml(doc.createIp)}</span> ${copyButton(doc.createIp, 'IP address')}`) : ''}
      </dl>
    </section>`;
}

function matchesSummaryHtml(docs, query) {
  const shown = docs.slice(0, 5);
  return `
    <section class="panel p-4 sm:p-5">
      <div class="flex items-center gap-3">
        <span class="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-500/25">${icon('hash', 'size-5')}</span>
        <div class="min-w-0">
          <p class="text-sm font-semibold text-white">${formatCount(docs.length)} content${docs.length === 1 ? '' : 's'} match this MD5</p>
          <p class="mt-0.5 flex items-center gap-1.5 font-mono text-xs text-slate-500">
            <span class="break-all">${escapeHtml(query)}</span>
            ${copyButton(query, 'MD5')}
          </p>
        </div>
      </div>
      <ul class="mt-3 space-y-1.5">
        ${shown.map((doc) => `
          <li class="flex items-center gap-2 text-xs text-slate-400">
            ${icon(doc.type === 'folder' ? 'folder' : 'file', `size-3.5 shrink-0 ${doc.type === 'folder' ? 'text-amber-400' : 'text-slate-500'}`)}
            <span class="min-w-0 truncate">${escapeHtml(doc.name || 'Unnamed')}</span>
            ${doc.size != null ? `<span class="shrink-0 text-slate-600">${escapeHtml(formatBytes(doc.size))}</span>` : ''}
            ${doc.owner ? `<button type="button" data-action="lookup" data-lookup="${escapeHtml(doc.owner)}" title="Look up the owner account" class="ml-auto inline-flex shrink-0 items-center gap-1 text-slate-500 transition-colors hover:text-white">${icon('user-search', 'size-3.5')} <span class="hidden sm:inline">Owner</span></button>` : ''}
          </li>`).join('')}
        ${docs.length > shown.length ? `<li class="pt-0.5 text-center text-slate-600">+ ${formatCount(docs.length - shown.length)} more in the raw result</li>` : ''}
      </ul>
    </section>`;
}

function ipSummaryHtml(doc) {
  const netblock = doc.ipinfo ?? null;
  const traffic = sumDeep(doc.dataCount?.website);
  return `
    <section class="panel p-4 sm:p-5">
      <div class="flex flex-wrap items-center gap-3">
        <span class="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/10 text-violet-400 ring-1 ring-violet-500/25">${icon('globe', 'size-5')}</span>
        <div class="min-w-0 flex-1">
          <p class="flex items-center gap-1.5 font-mono text-sm font-semibold text-white">
            <span class="truncate">${escapeHtml(doc._id)}</span>
            ${copyButton(doc._id, 'IP address')}
          </p>
          <p class="mt-0.5 text-xs text-slate-500">IP traffic record</p>
        </div>
      </div>
      <dl class="mt-4 grid gap-x-6 gap-y-3 text-xs sm:grid-cols-3">
        ${dlRow('Recorded traffic (website)', traffic > 0 ? escapeHtml(formatBytes(traffic)) : '—')}
        ${dlRow('Last update', escapeHtml(formatDate(doc.lastUpdate) || '—'))}
        ${netblock?.asnName ? dlRow('ASN', `${escapeHtml(netblock.asnName)}${netblock.asnNumber ? ` <span class="text-slate-500">(${escapeHtml(netblock.asnNumber)})</span>` : ''}`) : ''}
        ${netblock?.country ? dlRow('Country', escapeHtml(netblock.country)) : ''}
        ${netblock?.cidr ? dlRow('Netblock', `<span class="font-mono">${escapeHtml(netblock.cidr)}</span>${netblock.netblockName ? ` <span class="min-w-0 truncate text-slate-500">${escapeHtml(netblock.netblockName)}</span>` : ''}`) : ''}
      </dl>
      ${!netblock ? `<p class="mt-3 text-xs text-slate-600">No netblock information available for this IP.</p>` : ''}
    </section>`;
}

function summaryHtml(data, query) {
  switch (resultKind(data)) {
    case 'account': return accountSummaryHtml(data);
    case 'content': return contentSummaryHtml(data);
    case 'matches': return matchesSummaryHtml(data, query);
    case 'ip': return ipSummaryHtml(data);
    default: return '';
  }
}

function accountActionsHtml(doc) {
  if (resultKind(doc) !== 'account' || doc.tier === 'guest') return '';
  return `
    <section class="panel border-brand-500/20 bg-brand-500/[0.04] p-4 sm:p-5" data-actions>
      <h2 class="flex items-center gap-2 text-sm font-semibold text-white">${icon('zap', 'size-4 text-brand-400')} Account actions</h2>
      <div class="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3">
        <form data-action-form="premium" class="flex items-center gap-2">
          <input data-premium-days type="number" min="1" max="36500" step="1" value="365" aria-label="Premium days"
            class="input w-20 px-2 py-1.5 text-center text-xs">
          <span class="text-xs text-slate-500">days</span>
          <button type="submit" class="${BTN_SM} bg-emerald-600 text-white hover:bg-emerald-500">${icon('crown', 'size-3.5')} Add premium</button>
        </form>
        <form data-action-form="credit" class="flex items-center gap-2">
          <div class="relative">
            <span class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-500">$</span>
            <input data-credit-amount type="number" min="1" step="1" placeholder="0" aria-label="Credit amount"
              class="input w-24 py-1.5 pl-6 pr-2 text-xs">
          </div>
          <button type="submit" class="${BTN_SM} bg-brand-600 text-white hover:bg-brand-500">${icon('plus', 'size-3.5')} Add credit</button>
        </form>
        ${doc.tier === 'premium' ? `
          <form data-action-form="downgrade" class="sm:ml-auto">
            <button type="submit" class="${BTN_SM} bg-red-600 text-white hover:bg-red-500">${icon('arrow-down', 'size-3.5')} Downgrade</button>
          </form>` : ''}
      </div>
      <p class="mt-3 text-xs leading-relaxed text-slate-600">Premium grants an internal subscription (3 TB storage / 5 TB traffic) and emails the user — credit too. Downgrade removes every premium field silently.</p>
      <p data-actions-error class="mt-2 hidden text-xs font-medium text-red-400" role="alert"></p>
    </section>`;
}

function reportPanelHtml(kind) {
  const cfg = REPORTS[kind];
  const inputHtml = cfg.multiline
    ? `<textarea data-report-input class="input min-h-20 flex-1 resize-y font-mono text-xs" rows="3" placeholder="${cfg.placeholder}" autocomplete="off" spellcheck="false"></textarea>`
    : `<input data-report-input type="text" class="input flex-1" placeholder="${cfg.placeholder}" autocomplete="off" spellcheck="false">`;
  return `
    <section class="panel p-4 sm:p-5" data-report-panel="${kind}">
      <h2 class="flex items-center gap-2 text-sm font-semibold text-white">${icon(cfg.icon, 'size-4 text-brand-400')} ${cfg.title}</h2>
      <p class="mt-1 text-xs text-slate-500">${cfg.blurb}</p>
      ${cfg.multiline ? `<p class="mt-1 text-xs text-slate-600">Tip: press Ctrl+Enter (Cmd+Enter on macOS) to generate.</p>` : ''}
      <form data-report-form class="mt-3 flex flex-col gap-2 sm:flex-row${cfg.multiline ? ' sm:items-start' : ''}">
        ${inputHtml}
        <button type="submit" class="btn-secondary shrink-0" data-report-button>${icon(cfg.icon, 'size-4')} Generate report</button>
      </form>
      <p data-report-error class="mt-2 hidden text-xs font-medium text-red-400" role="alert"></p>
      <div data-report-result class="mt-4 hidden">
        <div class="mb-2 flex items-center gap-2">
          <span data-report-meta class="text-xs text-slate-500"></span>
          <div class="ml-auto flex gap-1.5">
            <button type="button" data-action="report-copy" class="${BTN_SECONDARY_SM}">${icon('copy', 'size-3.5')} Copy</button>
            <button type="button" data-action="report-download" class="${BTN_SECONDARY_SM}">${icon('download', 'size-3.5')} Download .txt</button>
          </div>
        </div>
        <pre data-report-text class="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-white/10 bg-surface-base/60 p-3.5 font-mono text-xs leading-relaxed text-slate-300"></pre>
      </div>
    </section>`;
}

function deniedHtml() {
  return `
    <div class="panel flex flex-col items-center gap-4 px-6 py-16 text-center">
      <span class="inline-flex size-14 items-center justify-center rounded-2xl bg-red-500/10 text-red-400 ring-1 ring-red-500/25">${icon('shield-off', 'size-7')}</span>
      <div>
        <h2 class="text-lg font-semibold text-white">Admin access required</h2>
        <p class="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-400">
          The active account does not have staff rights. Switch to a staff account from the sidebar to use the admin console.
        </p>
      </div>
    </div>`;
}

function pageHtml() {
  return `
    <div class="mx-auto max-w-4xl">
      <header class="mb-6 sm:mb-8">
        <span class="inline-flex size-12 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-400 ring-1 ring-brand-500/25">${icon('terminal', 'size-6')}</span>
        <h1 class="mt-3 text-xl font-bold tracking-tight text-white sm:text-2xl">Admin</h1>
        <p class="mt-1 text-xs text-slate-500 sm:text-sm">Look up any account, content, hash or IP — run account actions and reports.</p>
      </header>

      <div data-denied class="hidden">${deniedHtml()}</div>

      <div data-main class="space-y-5">
        <section class="panel p-4 sm:p-5" aria-label="Search">
          <form data-search-form class="flex flex-col gap-2 sm:flex-row">
            <label class="relative block min-w-0 flex-1">
              ${icon('search', 'pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500')}
              <input data-search-input type="search" class="input pl-9" placeholder="Email, account ID, content ID, MD5 or IP address…" autocomplete="off" spellcheck="false">
            </label>
            <button type="submit" class="btn-primary shrink-0" data-search-button>${icon('search', 'size-4')} Search</button>
          </form>
          <p class="mt-2 text-xs text-slate-600">Paste anything — the ID, email, hash or IP is extracted automatically.</p>
        </section>

        <div data-search-result aria-live="polite"></div>

        ${reportPanelHtml('gov')}
        ${reportPanelHtml('visitors')}
      </div>
    </div>`;
}

// ---------- Painting ----------

function paintAccess() {
  if (!view) return;
  $('[data-denied]', view.root)?.classList.toggle('hidden', !view.denied);
  $('[data-main]', view.root)?.classList.toggle('hidden', view.denied);
  refreshIcons();
}

function paintSearch() {
  if (!view) return;
  const region = $('[data-search-result]', view.root);
  if (!region) return;
  const search = view.search;

  if (search.state === 'idle') {
    region.innerHTML = '';
    return;
  }
  if (search.state === 'loading') {
    region.innerHTML = `
      <div class="panel flex items-center gap-3 px-5 py-6">
        ${icon('loader-circle', 'size-5 animate-spin text-brand-400')}
        <p class="text-sm text-slate-400">Searching…</p>
      </div>`;
    refreshIcons();
    return;
  }
  if (search.state === 'error') {
    region.innerHTML = `
      <div class="panel flex items-start gap-3 border-red-500/25 px-5 py-4">
        ${icon('triangle-alert', 'size-5 shrink-0 text-red-400')}
        <div class="min-w-0">
          <h2 class="text-sm font-semibold text-red-400">Search failed</h2>
          <p class="mt-0.5 break-words text-xs text-slate-400">${escapeHtml(search.message)}</p>
        </div>
      </div>`;
    refreshIcons();
    return;
  }

  region.innerHTML = `
    <div class="space-y-4">
      ${summaryHtml(search.data, search.query)}
      ${accountActionsHtml(search.data)}
      <section class="panel p-4 sm:p-5">
        <div class="mb-3 flex items-center gap-2">
          <h2 class="flex items-center gap-2 text-sm font-semibold text-white">${icon('braces', 'size-4 text-brand-400')} Raw result</h2>
          <div class="ml-auto">
            <button type="button" data-action="copy-json" class="${BTN_SECONDARY_SM}">${icon('copy', 'size-3.5')} Copy JSON</button>
          </div>
        </div>
        <div data-json-tree class="rounded-xl border border-white/10 bg-surface-base/60 p-3"></div>
      </section>
    </div>`;
  $('[data-json-tree]', region).appendChild(jsonTree(search.data, { expandDepth: 1 }));
  refreshIcons();
}

function paintReport(kind) {
  if (!view) return;
  const panel = $(`[data-report-panel="${kind}"]`, view.root);
  if (!panel) return;
  const state = view.reports[kind];
  const cfg = REPORTS[kind];

  const button = $('[data-report-button]', panel);
  const input = $('[data-report-input]', panel);
  const errorEl = $('[data-report-error]', panel);
  const resultBox = $('[data-report-result]', panel);
  const loading = state.state === 'loading';

  button.disabled = loading;
  input.disabled = loading;
  button.innerHTML = loading
    ? `${icon('loader-circle', 'size-4 animate-spin')} Generating…`
    : `${icon(cfg.icon, 'size-4')} Generate report`;

  errorEl.classList.toggle('hidden', !state.message);
  errorEl.textContent = state.message ?? '';

  const hasResult = state.state === 'ok';
  resultBox.classList.toggle('hidden', !hasResult);
  if (hasResult) {
    $('[data-report-text]', resultBox).textContent = state.text;
    const lines = state.text === '' ? 0 : state.text.split('\n').length;
    $('[data-report-meta]', resultBox).textContent = `${formatCount(lines)} lines · ${formatBytes(state.text.length)}`;
  }
  refreshIcons();
}

// ---------- Search ----------

async function runSearch() {
  const input = $('[data-search-input]', view.root);
  const search = view.search;
  const query = extractQuery(input.value);
  input.value = query;

  if (!query) {
    search.state = 'error';
    search.message = 'Enter an email, account ID, content ID, MD5 or IP address.';
    paintSearch();
    return;
  }

  search.state = 'loading';
  search.query = query;
  search.data = null;
  search.message = null;
  const seq = ++search.seq;
  paintSearch();

  try {
    const data = await getAdminInfo(getActiveAccount()?.token, query);
    if (!view || search !== view.search || seq !== search.seq) return;
    search.state = 'ok';
    search.data = data;
  } catch (error) {
    if (!view || search !== view.search || seq !== search.seq) return;
    if (error instanceof ApiError && error.kind === 'invalid') {
      view.denied = true;
      paintAccess();
    }
    search.state = 'error';
    search.message = apiErrorText(error);
  }
  paintSearch();
}

// ---------- Account actions ----------

function showActionsError(message) {
  const el = $('[data-actions-error]', view?.root);
  if (!el) return;
  el.textContent = message;
  el.classList.remove('hidden');
}

function setActionsDisabled(disabled) {
  const panel = $('[data-actions]', view?.root);
  if (!panel) return;
  panel.classList.toggle('pointer-events-none', disabled);
  panel.classList.toggle('opacity-60', disabled);
}

async function runAccountAction(kind, form) {
  const doc = view.search.state === 'ok' ? view.search.data : null;
  if (!doc || view.actionRunning) return;
  const accountId = doc._id;
  const email = doc.email || accountId;

  let days;
  let amount;
  if (kind === 'premium') {
    days = parseInt($('[data-premium-days]', form).value, 10);
    if (!Number.isInteger(days) || days < 1 || days > 36500) {
      showActionsError('Days must be between 1 and 36500.');
      return;
    }
    const label = days === 365 ? '1 year' : `${formatCount(days)} days`;
    const confirmed = await popup.confirm({
      title: 'Add premium?',
      message: `Add ${label} of premium (internal subscription, 3 TB storage / 5 TB traffic) to ${email}? An email is sent to the user.`,
      confirmText: 'Add premium',
    });
    if (!confirmed || !view) return;
  } else if (kind === 'credit') {
    amount = parseFloat($('[data-credit-amount]', form).value);
    if (!Number.isFinite(amount) || amount <= 0) {
      showActionsError('Enter a valid positive amount.');
      return;
    }
    const confirmed = await popup.confirm({
      title: 'Add credit?',
      message: `Add $${amount} credit to ${email}? An email is sent to the user.`,
      confirmText: 'Add credit',
    });
    if (!confirmed || !view) return;
  } else {
    const confirmed = await popup.confirm({
      title: 'Downgrade to standard?',
      message: `Remove every premium field from ${email}? No email is sent.`,
      confirmText: 'Downgrade',
      danger: true,
    });
    if (!confirmed || !view) return;
  }

  view.actionRunning = true;
  setActionsDisabled(true);
  $('[data-actions-error]', view.root)?.classList.add('hidden');
  const titles = { premium: 'Upgrading…', credit: 'Adding credit…', downgrade: 'Downgrading…' };
  const busy = toast.busy({ title: titles[kind] });

  try {
    const token = getActiveAccount()?.token;
    if (kind === 'premium') await addPremium(token, accountId, days);
    else if (kind === 'credit') await addCredit(token, accountId, amount);
    else await downgradeToStandard(token, accountId);
    busy.succeed({ title: { premium: 'Premium added', credit: 'Credit added', downgrade: 'Account downgraded' }[kind] });
  } catch (error) {
    busy.fail({ title: 'Action failed', message: apiErrorText(error) });
    if (!view) return;
    view.actionRunning = false;
    setActionsDisabled(false);
    return;
  }

  if (!view) return;
  view.actionRunning = false;
  runSearch();
}

// ---------- Reports ----------

async function runReport(kind) {
  const panel = $(`[data-report-panel="${kind}"]`, view.root);
  const state = view.reports[kind];
  const cfg = REPORTS[kind];
  const query = $('[data-report-input]', panel).value.trim();

  if (!query) {
    state.state = 'idle';
    state.message = cfg.emptyError;
    paintReport(kind);
    return;
  }

  state.state = 'loading';
  state.message = null;
  state.query = query;
  const seq = ++state.seq;
  paintReport(kind);

  try {
    const token = getActiveAccount()?.token;
    const text = kind === 'gov' ? await generateGovReport(token, query) : await generateVisitorsReport(token, query);
    if (!view || state !== view.reports[kind] || seq !== state.seq) return;
    state.state = 'ok';
    state.text = text;
  } catch (error) {
    if (!view || state !== view.reports[kind] || seq !== state.seq) return;
    if (error instanceof ApiError && error.kind === 'invalid') {
      view.denied = true;
      paintAccess();
    }
    state.state = 'error';
    state.message = apiErrorText(error);
  }
  paintReport(kind);
}

// ---------- Events ----------

function onRootClick(event) {
  if (!view) return;
  const el = event.target.closest('[data-action]');
  if (!el || !view.root.contains(el)) return;

  switch (el.dataset.action) {
    case 'copy':
      copyText(el.dataset.copy ?? '');
      return;
    case 'copy-json':
      if (view.search.state === 'ok') copyText(JSON.stringify(view.search.data, null, 2));
      return;
    case 'lookup': {
      const input = $('[data-search-input]', view.root);
      if (input && el.dataset.lookup) {
        input.value = el.dataset.lookup;
        runSearch();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    case 'report-copy':
    case 'report-download': {
      const kind = el.closest('[data-report-panel]')?.dataset.reportPanel;
      const state = kind && view.reports[kind];
      if (!state || state.state !== 'ok') return;
      if (el.dataset.action === 'report-copy') copyText(state.text);
      else downloadText(REPORTS[kind].filename(state.query), state.text);
      return;
    }
  }
}

function onRootSubmit(event) {
  if (!view || view.denied) return;
  const form = event.target;
  event.preventDefault();
  if (form.matches('[data-search-form]')) runSearch();
  else if (form.matches('[data-report-form]')) runReport(form.closest('[data-report-panel]')?.dataset.reportPanel);
  else if (form.matches('[data-action-form]')) runAccountAction(form.dataset.actionForm, form);
}

// Ctrl+Enter / Cmd+Enter submits a report form from its (multiline) input.
function onRootKeydown(event) {
  if (!view || view.denied) return;
  if (event.key !== 'Enter' || (!event.ctrlKey && !event.metaKey)) return;
  const el = event.target.closest('[data-report-input]');
  if (!el || !view.root.contains(el)) return;
  event.preventDefault();
  el.closest('form')?.requestSubmit();
}

function freshSearch() {
  return { state: 'idle', query: '', data: null, message: null, seq: 0 };
}

function freshReports() {
  return {
    gov: { state: 'idle', query: '', text: '', message: null, seq: 0 },
    visitors: { state: 'idle', query: '', text: '', message: null, seq: 0 },
  };
}

function resetForAccount(account) {
  view.accountId = account?.id ?? null;
  view.denied = !isStaff(account);
  view.search = freshSearch();
  view.reports = freshReports();
  view.actionRunning = false;
  paintAccess();
  paintSearch();
  paintReport('gov');
  paintReport('visitors');
}

function onAccountChange() {
  if (!view) return;
  const account = getActiveAccount();
  if ((account?.id ?? null) !== view.accountId) resetForAccount(account);
}

export const adminPage = {
  title: 'Admin',
  description: 'Internal admin console.',
  robots: 'noindex',

  render() {
    return pageHtml();
  },

  async onMount(outlet) {
    view = {
      root: outlet.firstElementChild ?? outlet,
      accountId: null,
      denied: false,
      search: freshSearch(),
      reports: freshReports(),
      actionRunning: false,
      unsubs: [],
    };

    view.root.addEventListener('click', onRootClick);
    view.root.addEventListener('submit', onRootSubmit);
    view.root.addEventListener('keydown', onRootKeydown);

    await accountsReady;
    if (!view) return;
    resetForAccount(getActiveAccount());

    view.unsubs.push(store.subscribe('activeId', onAccountChange));
  },

  onUnmount() {
    if (!view) return;
    for (const unsub of view.unsubs) unsub();
    view = null;
  },
};
