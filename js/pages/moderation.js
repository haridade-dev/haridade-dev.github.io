/** Moderation page (/moderation) — internal tool. URL-only (no nav entry), noindex. */
import { $, escapeHtml, formatBytes, formatCount, formatDate, formatRelativeTime, icon, refreshIcons } from '../core/dom.js';
import { popup } from '../ui/popup.js';
import { toast } from '../ui/toast.js';
import { accountsReady } from '../accounts/accountService.js';
import { getActiveAccount, store } from '../accounts/accountStore.js';
import { getReports, moderateReport, autoModerateReports } from '../services/reports.js';
import { getFolder, deleteContents } from '../services/contents.js';
import { ApiError } from '../services/api.js';

const CATEGORY_STYLES = {
  child_abuse: { label: 'Child abuse', cls: 'bg-red-500/10 text-red-300 ring-red-500/25' },
  terrorism: { label: 'Terrorism', cls: 'bg-orange-500/10 text-orange-300 ring-orange-500/25' },
  malware_phishing: { label: 'Malware / phishing', cls: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25' },
  copyright: { label: 'Copyright', cls: 'bg-yellow-500/10 text-yellow-300 ring-yellow-500/25' },
  harassment: { label: 'Harassment', cls: 'bg-fuchsia-500/10 text-fuchsia-300 ring-fuchsia-500/25' },
  other: { label: 'Other', cls: 'bg-slate-500/10 text-slate-300 ring-slate-500/25' },
};

const BTN_SM = 'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const BTN_DANGER_SM = `${BTN_SM} bg-red-600 text-white hover:bg-red-500`;
const BTN_SECONDARY_SM = `${BTN_SM} border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 hover:text-white`;
const BTN_GHOST_SM = `${BTN_SM} text-slate-400 hover:bg-white/5 hover:text-white`;

// Share links carry a share code (6 legacy / 8 new, case-sensitive) or a content uuid.
// The uuid alternative must stay first.
const LINK_TOKEN_RE = /d\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{8}|[a-z0-9]{6})\b/gi;
const RESOLVE_CONCURRENCY = 4;

const isStaff = (account) => account?.isModerator === true || account?.isAdmin === true;
// contentType is absent on reports older than file reporting — they all targeted folders.
const contentTypeOf = (report) => (report.contentType === 'file' ? 'file' : 'folder');
const contentKeyOf = (report) => report.contentId || report.folderCode || report.reportedLink || report.id;
const contentPathOf = (report) => `/d/${encodeURIComponent(report.folderCode || report.contentId || '')}`;

let view = null;

function groupSizes(reports) {
  const sizes = new Map();
  for (const r of reports) {
    const key = contentKeyOf(r);
    sizes.set(key, (sizes.get(key) ?? 0) + 1);
  }
  return sizes;
}

function matchesFilter(report, needle) {
  const haystack = [report.reporterEmail, report.ipAddress, report.comment, report.contentId, report.contentName, report.folderCode, report.reportedLink];
  return haystack.some((field) => typeof field === 'string' && field.toLowerCase().includes(needle));
}

function filteredReports() {
  const reports = view.reports ?? [];
  const needle = view.filter.trim().toLowerCase();
  return needle ? reports.filter((r) => matchesFilter(r, needle)) : reports;
}

function reporterGroups(reports) {
  const groups = new Map();
  for (const r of reports) {
    const key = (r.reporterEmail || '').toLowerCase() || '(anonymous)';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success({ title: 'Copied to clipboard' });
  } catch {
    toast.error({ title: 'Could not copy' });
  }
}

// ---------- HTML fragments ----------

function categoryChip(category) {
  const style = CATEGORY_STYLES[category] ?? CATEGORY_STYLES.other;
  return `<span class="rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${style.cls}">${style.label}</span>`;
}

function copyButton(value, label) {
  return `<button type="button" data-action="copy" data-copy="${escapeHtml(value)}" title="Copy ${label}" aria-label="Copy ${label}"
    class="inline-flex items-center text-slate-500 transition-colors hover:text-white">${icon('copy', 'size-3')}</button>`;
}

function previewHtml(key) {
  const entry = view.previews.get(key);
  if (!entry || entry.state === 'loading') {
    return `<div class="flex items-center gap-2 px-3 py-2.5 text-xs text-slate-500">${icon('loader-circle', 'size-3.5 animate-spin')} Loading content…</div>`;
  }
  if (entry.state === 'gone') {
    return `<p class="px-3 py-2.5 text-xs text-slate-500">Content already deleted or not found — the report can be resolved either way.</p>`;
  }
  if (entry.state === 'gate') {
    return `<p class="px-3 py-2.5 text-xs text-slate-500">Content exists but is not directly accessible (private, expired or password-protected).</p>`;
  }
  if (entry.state === 'error') {
    return `<p class="px-3 py-2.5 text-xs text-red-400">Could not load the content preview.</p>`;
  }

  const data = entry.data;
  const children = data.type === 'folder' ? Object.values(data.children ?? {}) : [];
  const shown = children.slice(0, 5);
  const total = data.childrenCount ?? children.length;
  return `
    <div class="px-3 py-2.5 text-xs">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span class="font-medium text-white">${icon(data.type === 'folder' ? 'folder' : 'file', 'inline size-3.5 text-amber-400')} ${escapeHtml(data.name || 'Unnamed')}</span>
        <span class="text-slate-500">Uploaded ${formatDate(data.createTime)}</span>
        ${data.type === 'folder' ? `<span class="text-slate-500">${formatCount(total)} item${total === 1 ? '' : 's'}</span>` : `<span class="text-slate-500">${formatBytes(data.size ?? 0)}</span>`}
      </div>
      ${shown.length > 0 ? `
        <ul class="mt-2 space-y-1">
          ${shown.map((child) => `
            <li class="flex items-center gap-2 text-slate-400">
              ${icon(child.type === 'folder' ? 'folder' : 'file', `size-3.5 shrink-0 ${child.type === 'folder' ? 'text-amber-400' : 'text-slate-500'}`)}
              <span class="min-w-0 truncate">${escapeHtml(child.name || 'Unnamed')}</span>
              <span class="ml-auto shrink-0 text-slate-600">${child.type === 'folder' ? `${formatCount(child.childrenCount ?? 0)} items` : formatBytes(child.size ?? 0)}</span>
              ${typeof child.downloadCount === 'number' ? `<span class="shrink-0 text-slate-600">${formatCount(child.downloadCount)} dl</span>` : ''}
            </li>`).join('')}
          ${total > shown.length ? `<li class="pt-0.5 text-center text-slate-600">+ ${formatCount(total - shown.length)} more</li>` : ''}
        </ul>` : ''}
    </div>`;
}

// File reports link to the file view (/d/{uuid}); the parent folder code stays as a
// context link. Folder reports keep the historic reportedLink.
function reportTargetHtml(report) {
  if (contentTypeOf(report) !== 'file' || !report.contentId) {
    return `<a href="${contentPathOf(report)}" class="mt-2.5 block break-all text-sm font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300">${escapeHtml(report.reportedLink || contentPathOf(report))}</a>`;
  }
  return `
    <div class="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <a href="/d/${encodeURIComponent(report.contentId)}" class="inline-flex min-w-0 items-center gap-1.5 text-sm font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300">
        ${icon('file', 'size-3.5 shrink-0')}<span class="min-w-0 break-all">${escapeHtml(report.contentName || 'Reported file')}</span>
      </a>
      ${report.folderCode ? `<a href="/d/${encodeURIComponent(report.folderCode)}" class="inline-flex items-center gap-1 text-xs text-slate-500 transition-colors hover:text-slate-300">${icon('folder', 'size-3')} Parent folder /d/${escapeHtml(report.folderCode)}</a>` : ''}
    </div>`;
}

function reportCardHtml(report, sizes) {
  const key = contentKeyOf(report);
  const count = sizes.get(key) ?? 1;
  const pending = view.pending.has(report.id);
  const reportedMs = Date.parse(report.reportedAt);
  const open = view.openPreviews.has(key);
  return `
    <article class="panel p-4 sm:p-5 ${pending ? 'pointer-events-none opacity-60' : ''}" data-report-id="${escapeHtml(report.id)}">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        ${categoryChip(report.category)}
        ${contentTypeOf(report) === 'file' ? `<span class="inline-flex items-center gap-1 rounded-full bg-brand-500/10 px-2 py-0.5 text-[10px] font-semibold text-brand-300 ring-1 ring-brand-500/25">${icon('file', 'size-2.5')} File</span>` : ''}
        ${count > 1 ? `<span class="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 ring-1 ring-amber-500/25">${count} reports on this content</span>` : ''}
        <span class="text-xs text-slate-500" title="${Number.isFinite(reportedMs) ? escapeHtml(new Date(reportedMs).toLocaleString()) : ''}">${Number.isFinite(reportedMs) ? formatRelativeTime(reportedMs) : ''}</span>
        <span class="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600" title="${escapeHtml(report.id)}">${escapeHtml(report.id.slice(0, 8))} ${copyButton(report.id, 'report ID')}</span>
        <div class="ml-auto flex flex-wrap items-center gap-1.5">
          <button type="button" data-action="preview" data-key="${escapeHtml(key)}" class="${BTN_GHOST_SM}" aria-expanded="${open}">
            ${icon('eye', 'size-3.5')} Preview ${icon(open ? 'chevron-up' : 'chevron-down', 'size-3')}
          </button>
          <button type="button" data-action="remove" class="${BTN_DANGER_SM}">${icon('trash-2', 'size-3.5')} Delete content</button>
          <button type="button" data-action="ignore" class="${BTN_SECONDARY_SM}">${icon('x', 'size-3.5')} Ignore</button>
          ${count > 1 ? `<button type="button" data-action="ignoreAll" class="${BTN_GHOST_SM}">${icon('ban', 'size-3.5')} Ignore all (${count})</button>` : ''}
        </div>
      </div>
      ${reportTargetHtml(report)}
      <dl class="mt-3 grid gap-x-6 gap-y-2 text-xs sm:grid-cols-3">
        <div class="min-w-0">
          <dt class="text-[10px] font-semibold uppercase tracking-wide text-slate-600">Reporter</dt>
          <dd class="mt-0.5 flex items-center gap-1.5 text-slate-300">
            <span class="min-w-0 truncate">${escapeHtml(report.reporterEmail || 'Anonymous')}</span>
            ${report.reporterEmail ? copyButton(report.reporterEmail, 'email') : ''}
          </dd>
        </div>
        <div class="min-w-0">
          <dt class="text-[10px] font-semibold uppercase tracking-wide text-slate-600">Reporter IP</dt>
          <dd class="mt-0.5 flex items-center gap-1.5 text-slate-300">
            <span class="min-w-0 truncate">${escapeHtml(report.ipAddress || 'Not available')}</span>
            ${report.ipAddress ? copyButton(report.ipAddress, 'IP address') : ''}
          </dd>
        </div>
        <div class="min-w-0">
          <dt class="text-[10px] font-semibold uppercase tracking-wide text-slate-600">${contentTypeOf(report) === 'file' ? 'File ID' : 'Content ID'}</dt>
          <dd class="mt-0.5 flex items-center gap-1.5 font-mono text-slate-400">
            <span class="min-w-0 truncate">${escapeHtml(report.contentId || 'Not available')}</span>
            ${report.contentId ? copyButton(report.contentId, 'content ID') : ''}
          </dd>
        </div>
      </dl>
      <div class="mt-3">
        <div class="text-[10px] font-semibold uppercase tracking-wide text-slate-600">Reporter's comment</div>
        <p class="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-white/[0.03] px-3 py-2 text-xs leading-relaxed text-slate-300">${escapeHtml(report.comment || 'No comment provided')}</p>
      </div>
      <div data-preview class="${open ? '' : 'hidden'} mt-3 overflow-hidden rounded-lg border border-white/[0.06] bg-white/[0.02]">${open ? previewHtml(key) : ''}</div>
    </article>`;
}

function bulkBarHtml(matching) {
  const contents = new Set(matching.map(contentKeyOf));
  return `
    <div class="panel flex flex-wrap items-center gap-3 border-brand-500/20 bg-brand-500/[0.06] px-4 py-3">
      <p class="text-xs text-slate-300">
        <span class="font-semibold text-white">${formatCount(matching.length)}</span> matching report${matching.length === 1 ? '' : 's'}
        · <span class="font-semibold text-white">${formatCount(contents.size)}</span> affected content${contents.size === 1 ? '' : 's'}
      </p>
      <div class="ml-auto flex flex-wrap gap-1.5">
        <button type="button" data-action="bulk-ignore" class="${BTN_SECONDARY_SM}" ${view.bulkRunning || matching.length === 0 ? 'disabled' : ''}>${icon('x', 'size-3.5')} Ignore matching</button>
        <button type="button" data-action="bulk-remove" class="${BTN_DANGER_SM}" ${view.bulkRunning || matching.length === 0 ? 'disabled' : ''}>${icon('trash-2', 'size-3.5')} Delete matching content</button>
        <button type="button" data-action="bulk-clear" class="${BTN_GHOST_SM}">Clear filter</button>
      </div>
    </div>`;
}

function reporterGroupHtml(email, reports, sizes) {
  const contents = new Set(reports.map(contentKeyOf));
  return `
    <section class="panel p-4 sm:p-5" data-reporter="${escapeHtml(email)}">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        ${icon('mail', 'size-4 shrink-0 text-slate-500')}
        <h3 class="min-w-0 truncate text-sm font-semibold text-white">${escapeHtml(email)}</h3>
        ${email !== '(anonymous)' ? copyButton(email, 'email') : ''}
        <span class="text-xs text-slate-500">${formatCount(reports.length)} report${reports.length === 1 ? '' : 's'} · ${formatCount(contents.size)} content${contents.size === 1 ? '' : 's'}</span>
        <div class="ml-auto flex flex-wrap gap-1.5">
          <button type="button" data-action="reporter-ignore" class="${BTN_SECONDARY_SM}" ${view.bulkRunning ? 'disabled' : ''}>${icon('x', 'size-3.5')} Ignore all from reporter</button>
          <button type="button" data-action="reporter-remove" class="${BTN_DANGER_SM}" ${view.bulkRunning ? 'disabled' : ''}>${icon('trash-2', 'size-3.5')} Delete all reported content</button>
        </div>
      </div>
      <div class="mt-3 space-y-3 [&>article]:border-white/[0.06] [&>article]:bg-white/[0.02]">
        ${reports.map((r) => reportCardHtml(r, sizes)).join('')}
      </div>
    </section>`;
}

function queueHtml() {
  if (view.reports === null) {
    return `<div class="space-y-3">${Array.from({ length: 3 }, () => '<div class="panel h-28 animate-pulse p-5"></div>').join('')}</div>`;
  }
  if (view.loadFailed) {
    return `
      <div class="panel flex flex-col items-center gap-3 px-6 py-14 text-center">
        ${icon('triangle-alert', 'size-8 text-amber-400')}
        <p class="text-sm text-slate-400">Could not load the reports.</p>
        <button type="button" data-action="retry" class="btn-secondary">${icon('refresh-cw', 'size-4')} Retry</button>
      </div>`;
  }

  const matching = filteredReports();
  const sizes = groupSizes(view.reports);
  const parts = [];
  if (view.filter.trim()) parts.push(bulkBarHtml(matching));

  if (matching.length === 0) {
    const filtered = view.filter.trim().length > 0;
    parts.push(`
      <div class="panel flex flex-col items-center gap-3 px-6 py-14 text-center">
        ${icon(filtered ? 'search-x' : 'circle-check', `size-8 ${filtered ? 'text-slate-500' : 'text-emerald-400'}`)}
        <p class="text-sm text-slate-400">${filtered ? `No report matches “${escapeHtml(view.filter.trim())}”.` : 'The queue is clear — no pending reports.'}</p>
      </div>`);
  } else if (view.mode === 'reporters') {
    for (const [email, reports] of reporterGroups(matching)) parts.push(reporterGroupHtml(email, reports, sizes));
  } else {
    parts.push(`<div class="space-y-3">${matching.map((r) => reportCardHtml(r, sizes)).join('')}</div>`);
  }
  return parts.join('');
}

function deniedHtml() {
  return `
    <div class="panel flex flex-col items-center gap-4 px-6 py-16 text-center">
      <span class="inline-flex size-14 items-center justify-center rounded-2xl bg-red-500/10 text-red-400 ring-1 ring-red-500/25">${icon('shield-off', 'size-7')}</span>
      <div>
        <h2 class="text-lg font-semibold text-white">Moderator access required</h2>
        <p class="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-400">
          The active account does not have moderation rights. Switch to a staff account from the sidebar to work on the report queue.
        </p>
      </div>
    </div>`;
}

function pageHtml() {
  return `
    <div class="mx-auto max-w-5xl">
      <header class="mb-6 flex flex-wrap items-center gap-3 sm:mb-8">
        <span class="inline-flex size-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-400 ring-1 ring-red-500/25">${icon('shield', 'size-6')}</span>
        <div class="min-w-0 flex-1">
          <h1 class="flex flex-wrap items-center gap-2.5 text-xl font-bold tracking-tight text-white sm:text-2xl">
            Moderation
            <span data-count class="rounded-full bg-white/5 px-2.5 py-0.5 text-xs font-semibold text-slate-300 ring-1 ring-white/10">…</span>
          </h1>
          <p class="mt-1 text-xs text-slate-500 sm:text-sm">Review abuse reports, remove infringing content, ignore noise.</p>
        </div>
        <div class="flex gap-2">
          <button type="button" data-action="auto-moderate" class="btn-secondary">${icon('bot', 'size-4')} <span class="hidden sm:inline">Auto-moderate</span></button>
          <button type="button" data-action="refresh" class="btn-ghost" aria-label="Refresh reports">${icon('refresh-cw', 'size-4')}</button>
        </div>
      </header>

      <div data-denied class="hidden">${deniedHtml()}</div>

      <div data-main class="space-y-5">
        <details class="panel group">
          <summary class="flex cursor-pointer list-none items-center gap-2.5 px-5 py-4 text-sm font-semibold text-white marker:hidden [&::-webkit-details-marker]:hidden">
            ${icon('link-2', 'size-4 text-brand-400')} Batch delete by links
            <span class="ml-auto hidden text-xs font-normal text-slate-500 sm:inline">Paste text containing HariFile links, delete everything at once</span>
            ${icon('chevron-down', 'size-4 text-slate-500 transition-transform group-open:rotate-180')}
          </summary>
          <div class="border-t border-white/[0.06] px-5 py-4">
            <textarea data-batch-input rows="4" class="input font-mono text-xs" placeholder="Paste text containing HariFile links (https://gofile.io/d/xxxxxx or /d/{uuid})…"></textarea>
            <div class="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" data-action="batch-extract" class="btn-secondary">${icon('search', 'size-4')} Extract links</button>
              <button type="button" data-action="batch-delete" class="btn-danger" disabled>${icon('trash-2', 'size-4')} Delete all content</button>
              <span data-batch-count class="text-xs text-slate-500"></span>
            </div>
            <div data-batch-codes class="mt-3 hidden flex-wrap gap-1.5"></div>
            <div data-batch-progress class="mt-4 hidden">
              <div class="h-1.5 w-full overflow-hidden rounded-full bg-white/5">
                <div data-batch-bar class="h-full rounded-full bg-brand-500 transition-[width] duration-300" style="width: 0%"></div>
              </div>
              <p data-batch-progress-text class="mt-2 text-xs text-slate-500"></p>
              <div data-batch-log class="mt-2 max-h-36 space-y-1 overflow-y-auto rounded-lg bg-white/[0.03] p-3 font-mono text-[11px] leading-relaxed"></div>
            </div>
          </div>
        </details>

        <section data-tools class="panel hidden flex-col gap-3 p-4 sm:flex-row sm:items-center sm:p-5" aria-label="Queue tools">
          <label class="relative block min-w-0 flex-1">
            ${icon('search', 'pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500')}
            <input data-filter type="search" class="input pl-9" placeholder="Filter by reporter email, IP, comment, content ID or link…" autocomplete="off">
          </label>
          <div class="inline-flex shrink-0 self-start rounded-xl border border-white/10 bg-white/5 p-1 sm:self-auto" role="group" aria-label="Queue view">
            <button type="button" data-mode="reports" aria-pressed="true" class="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors">${icon('list', 'inline size-3.5')} Reports</button>
            <button type="button" data-mode="reporters" aria-pressed="false" class="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-400 transition-colors hover:text-white">${icon('users', 'inline size-3.5')} Reporters</button>
          </div>
        </section>

        <div data-queue class="space-y-3" aria-live="polite"></div>
      </div>
    </div>`;
}

// ---------- Painting ----------

function paintSummary() {
  if (!view) return;
  $('[data-denied]', view.root)?.classList.toggle('hidden', !view.denied);
  $('[data-main]', view.root)?.classList.toggle('hidden', view.denied);
  const pill = $('[data-count]', view.root);
  if (pill) {
    pill.textContent = view.reports === null ? '…' : `${formatCount(view.reports.length)} pending`;
    pill.classList.toggle('hidden', view.denied);
  }
  const tools = $('[data-tools]', view.root);
  if (tools) {
    const show = !view.denied && (view.reports?.length ?? 0) > 0;
    tools.classList.toggle('hidden', !show);
    tools.classList.toggle('flex', show);
  }
  refreshIcons();
}

function paintQueue() {
  if (!view) return;
  const queue = $('[data-queue]', view.root);
  if (!queue) return;
  queue.innerHTML = queueHtml();
  // Sync the mode toggle in place — the toolbar is never repainted (input focus lives there).
  for (const btn of view.root.querySelectorAll('[data-mode]')) {
    const active = btn.dataset.mode === view.mode;
    btn.className = active
      ? 'rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors'
      : 'rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-400 transition-colors hover:text-white';
    btn.setAttribute('aria-pressed', String(active));
  }
  refreshIcons();
}

// ---------- Data ----------

async function loadReports() {
  const seq = ++view.seq;
  view.reports = null;
  view.loadFailed = false;
  view.previews.clear();
  view.openPreviews.clear();
  paintSummary();
  paintQueue();

  try {
    const reports = await getReports(getActiveAccount()?.token);
    if (!view || seq !== view.seq) return;
    view.reports = reports.sort((a, b) => Date.parse(a.reportedAt) - Date.parse(b.reportedAt));
  } catch (error) {
    if (!view || seq !== view.seq) return;
    view.reports = [];
    if (error instanceof ApiError && error.kind === 'invalid') view.denied = true;
    else view.loadFailed = true;
  }
  paintSummary();
  paintQueue();
  autoPreviewNext();
}

// ---------- Report actions ----------

function removeResolved(resolvedReportIds, resolvedContentKeys) {
  view.reports = view.reports.filter((r) => !resolvedReportIds.has(r.id) && !resolvedContentKeys.has(contentKeyOf(r)));
  paintSummary();
  paintQueue();
  autoPreviewNext();
}

async function actOnReport(reportId, action) {
  const report = view.reports?.find((r) => r.id === reportId);
  if (!report || view.pending.has(reportId) || view.bulkRunning) return;

  const key = contentKeyOf(report);
  const count = groupSizes(view.reports).get(key) ?? 1;
  if (action === 'remove') {
    // A file report deletes only that file — the parent folder stays online.
    const isFile = contentTypeOf(report) === 'file';
    const confirmed = await popup.confirm({
      title: isFile ? 'Delete reported file?' : 'Delete reported content?',
      message: isFile
        ? `The file “${report.contentName || 'unknown name'}” will be permanently deleted (its parent folder stays online) and ${count > 1 ? `all ${count} reports on it` : 'the report'} resolved. This cannot be undone.`
        : `The content will be permanently deleted and ${count > 1 ? `all ${count} reports on it` : 'the report'} resolved. This cannot be undone.`,
      confirmText: isFile ? 'Delete file' : 'Delete content',
      danger: true,
    });
    if (!confirmed || !view) return;
  }

  view.pending.add(reportId);
  view.root.querySelector(`[data-report-id="${CSS.escape(reportId)}"]`)?.classList.add('pointer-events-none', 'opacity-60');

  try {
    await moderateReport(getActiveAccount()?.token, reportId, action);
    if (!view) return;
    view.pending.delete(reportId);
    toast.success({ title: { ignore: 'Report ignored', ignoreAll: `${formatCount(count)} reports ignored`, remove: 'Content deleted' }[action] });
    removeResolved(action === 'ignore' ? new Set([reportId]) : new Set(), action === 'ignore' ? new Set() : new Set([key]));
  } catch (error) {
    if (!view) return;
    view.pending.delete(reportId);
    paintQueue();
    toast.error({
      title: error instanceof ApiError && error.kind === 'invalid' ? 'Moderator access required' : 'Action failed',
      message: error instanceof ApiError ? error.apiStatus : undefined,
    });
  }
}

async function runBulk(items, action) {
  if (!items.length || view.bulkRunning) return;

  let work = items;
  if (action === 'remove') {
    const seen = new Set();
    work = items.filter((item) => item.contentKey && !seen.has(item.contentKey) && seen.add(item.contentKey));
  }

  const confirmed = await popup.confirm({
    title: action === 'remove' ? 'Delete reported content?' : 'Ignore reports?',
    message:
      action === 'remove'
        ? `${work.length} content${work.length === 1 ? '' : 's'} will be permanently deleted and every report on ${work.length === 1 ? 'it' : 'them'} resolved. This cannot be undone.`
        : `${work.length} report${work.length === 1 ? '' : 's'} will be marked as ignored.`,
    confirmText: action === 'remove' ? 'Delete all' : 'Ignore all',
    danger: action === 'remove',
  });
  if (!confirmed || !view) return;

  view.bulkRunning = true;
  paintQueue();
  const token = getActiveAccount()?.token;
  const label = action === 'remove' ? 'Deleting content' : 'Ignoring reports';
  const busy = toast.busy({ title: `${label}…` });
  const doneReportIds = new Set();
  const doneContentKeys = new Set();
  let failed = 0;

  for (let i = 0; i < work.length; i++) {
    const item = work[i];
    busy.update({ title: `${label} — ${i + 1}/${work.length}…` });
    try {
      await moderateReport(token, item.reportId, action);
      doneReportIds.add(item.reportId);
      if (item.contentKey) doneContentKeys.add(item.contentKey);
    } catch {
      failed++;
    }
  }

  if (!view) {
    busy.dismiss();
    return;
  }
  view.bulkRunning = false;
  removeResolved(doneReportIds, action === 'remove' ? doneContentKeys : new Set());
  if (failed === 0) {
    busy.succeed({ title: `${label} complete`, message: `${formatCount(work.length)} processed` });
  } else {
    busy.fail({ title: `${label} finished with errors`, message: `${formatCount(work.length - failed)} ok · ${formatCount(failed)} failed` });
  }
}

// ---------- Content preview ----------

async function openPreview(key) {
  view.openPreviews.add(key);
  if (view.previews.has(key)) {
    paintQueue();
    return;
  }
  view.previews.set(key, { state: 'loading' });
  paintQueue();
  try {
    const { data } = await getFolder(getActiveAccount()?.token, key, { pageSize: 6 });
    if (!view) return;
    view.previews.set(key, data.canAccess === false ? { state: 'gate' } : { state: 'ok', data });
  } catch (error) {
    if (!view) return;
    const gone = error instanceof ApiError && (error.apiStatus === 'error-notFound' || error.httpStatus === 404);
    view.previews.set(key, { state: gone ? 'gone' : 'error' });
  }
  paintQueue();
}

function togglePreview(key) {
  if (view.openPreviews.has(key)) {
    view.openPreviews.delete(key);
    paintQueue();
    return;
  }
  openPreview(key);
}

function autoPreviewNext() {
  const first = filteredReports()[0];
  if (!first) return;
  const key = contentKeyOf(first);
  if (!view.openPreviews.has(key)) openPreview(key);
}

// ---------- Auto-moderation ----------

async function runAutoModerate() {
  const confirmed = await popup.confirm({
    title: 'Run auto-moderation?',
    message: 'The server reviews every pending report and removes content matching the auto-moderation rules. This cannot be undone.',
    confirmText: 'Run auto-moderation',
  });
  if (!confirmed || !view) return;

  const busy = toast.busy({ title: 'Auto-moderation running…' });
  let data;
  try {
    data = await autoModerateReports(getActiveAccount()?.token);
  } catch (error) {
    busy.fail({ title: 'Auto-moderation failed', message: error instanceof ApiError ? error.apiStatus : 'Network error' });
    return;
  }
  busy.dismiss();
  if (!view) return;

  const removed = (data.details ?? []).filter((detail) => detail.action === 'removed');
  const stat = (label, value, cls) => `
    <div class="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-center">
      <dd class="text-xl font-bold ${cls}">${formatCount(value)}</dd>
      <dt class="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">${label}</dt>
    </div>`;
  const handle = popup.open({
    title: 'Auto-moderation results',
    size: 'xl',
    content: `
      <div class="space-y-4">
        <dl class="grid grid-cols-3 gap-2.5">
          ${stat('Processed', data.processed ?? 0, 'text-white')}
          ${stat('Removed', data.removed ?? 0, 'text-red-300')}
          ${stat('Skipped', data.skipped ?? 0, 'text-slate-300')}
        </dl>
        ${removed.length > 0 ? `
          <div class="max-h-80 overflow-y-auto rounded-xl border border-white/[0.06]">
            <table class="w-full text-left text-xs">
              <thead class="sticky top-0 bg-surface-overlay text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                <tr><th class="px-3 py-2">Report</th><th class="px-3 py-2">Category</th><th class="px-3 py-2">Reporter</th><th class="px-3 py-2">Reason</th></tr>
              </thead>
              <tbody class="divide-y divide-white/[0.04]">
                ${removed.map((detail) => `
                  <tr>
                    <td class="px-3 py-2 font-mono text-slate-400" title="${escapeHtml(detail.reportId ?? '')}">${escapeHtml((detail.reportId ?? '').slice(0, 8))}</td>
                    <td class="px-3 py-2 text-slate-300">${escapeHtml((CATEGORY_STYLES[detail.category] ?? CATEGORY_STYLES.other).label)}</td>
                    <td class="max-w-40 truncate px-3 py-2 text-slate-300">${escapeHtml(detail.reporterEmail || 'Anonymous')}</td>
                    <td class="px-3 py-2 text-slate-500">${escapeHtml(detail.reason || '—')}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>` : '<p class="py-2 text-center text-sm text-slate-500">No reports were removed.</p>'}
      </div>`,
    actions: [{ label: 'Close', variant: 'primary', onClick: (h) => h.close(true) }],
  });
  await handle.closed;
  if (view) loadReports();
}

// ---------- Batch delete by links ----------

function batchLog(message, cls = 'text-slate-400') {
  const log = $('[data-batch-log]', view?.root);
  if (!log) return;
  const line = document.createElement('div');
  line.className = cls;
  line.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
  log.appendChild(line);
  log.scrollTop = log.scrollHeight;
}

function paintBatch() {
  if (!view) return;
  const { codes, running } = view.batch;
  const countEl = $('[data-batch-count]', view.root);
  const deleteBtn = $('[data-action="batch-delete"]', view.root);
  const codesBox = $('[data-batch-codes]', view.root);
  const extractBtn = $('[data-action="batch-extract"]', view.root);
  if (!countEl || !deleteBtn || !codesBox || !extractBtn) return;

  countEl.textContent = codes === null ? '' : `${formatCount(codes.length)} link${codes.length === 1 ? '' : 's'} found`;
  deleteBtn.disabled = running || !codes?.length;
  extractBtn.disabled = running;

  if (codes === null) {
    codesBox.classList.add('hidden');
    codesBox.innerHTML = '';
  } else {
    codesBox.classList.remove('hidden');
    codesBox.innerHTML = codes.length
      ? codes.map((code) => `
        <span title="/d/${escapeHtml(code)}" class="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 font-mono text-[11px] text-brand-300">
          /d/${escapeHtml(code.includes('-') ? `${code.slice(0, 8)}…` : code)}
          <button type="button" data-action="batch-drop" data-code="${escapeHtml(code)}" aria-label="Remove ${escapeHtml(code)}" class="text-slate-500 transition-colors hover:text-white disabled:opacity-40" ${running ? 'disabled' : ''}>${icon('x', 'size-3')}</button>
        </span>`).join('')
      : '<span class="text-xs text-slate-600">No links to delete.</span>';
  }
  refreshIcons();
}

function extractBatchCodes() {
  const text = $('[data-batch-input]', view.root)?.value ?? '';
  // Codes are case-sensitive and kept as pasted; uuids are normalized to lowercase.
  const codes = [...text.matchAll(LINK_TOKEN_RE)].map((m) => (m[1].includes('-') ? m[1].toLowerCase() : m[1]));
  view.batch.codes = [...new Set(codes)];
  paintBatch();
}

async function runBatchDelete() {
  const codes = view.batch.codes;
  if (!codes?.length || view.batch.running) return;

  const confirmed = await popup.confirm({
    title: 'Delete all extracted content?',
    message: `${codes.length} link${codes.length === 1 ? '' : 's'} will be resolved and the content permanently deleted. This cannot be undone.`,
    confirmText: 'Delete all content',
    danger: true,
  });
  if (!confirmed || !view) return;

  view.batch.running = true;
  paintBatch();
  const progress = $('[data-batch-progress]', view.root);
  const bar = $('[data-batch-bar]', view.root);
  const progressText = $('[data-batch-progress-text]', view.root);
  const log = $('[data-batch-log]', view.root);
  progress?.classList.remove('hidden');
  if (bar) bar.style.width = '0%';
  if (log) log.innerHTML = '';

  const account = getActiveAccount();
  const token = account?.token;
  const codeToId = new Map();
  let resolveFailed = 0;

  // Phase 1: share code -> content UUID (bounded parallelism).
  let cursor = 0;
  const workers = Array.from({ length: Math.min(RESOLVE_CONCURRENCY, codes.length) }, async () => {
    while (cursor < codes.length) {
      const index = cursor++;
      const code = codes[index];
      if (bar) bar.style.width = `${Math.round((index / codes.length) * 50)}%`;
      if (progressText) progressText.textContent = `Resolving ${index + 1}/${codes.length}…`;
      try {
        const { data } = await getFolder(token, code, { pageSize: 1 });
        if (data?.id) {
          codeToId.set(code, data.id);
          batchLog(`/d/${code} → ${data.id}`, 'text-slate-500');
        } else {
          resolveFailed++;
          batchLog(`/d/${code}: not found or inaccessible`, 'text-red-400');
        }
      } catch (error) {
        resolveFailed++;
        batchLog(`/d/${code}: ${error instanceof ApiError ? error.apiStatus : 'network error'}`, 'text-red-400');
      }
    }
  });
  await Promise.all(workers);
  if (!view) return;

  const contentIds = [...new Set(codeToId.values())];
  let deleted = 0;
  let deleteFailed = 0;

  // Phase 2: one delete call; the response maps contentId -> per-item status.
  if (contentIds.length > 0) {
    if (bar) bar.style.width = '55%';
    if (progressText) progressText.textContent = `Deleting ${formatCount(contentIds.length)} content${contentIds.length === 1 ? '' : 's'}…`;
    batchLog(`Deleting ${formatCount(contentIds.length)} content${contentIds.length === 1 ? '' : 's'}…`, 'text-slate-300');
    try {
      const results = await deleteContents(token, contentIds, `Batch delete via moderation panel by ${account?.email ?? 'moderator'}`);
      const idToCode = new Map([...codeToId.entries()].map(([code, id]) => [id, code]));
      for (const id of contentIds) {
        if (results?.[id]?.status === 'ok') {
          deleted++;
          batchLog(`/d/${idToCode.get(id) ?? id}: deleted`, 'text-emerald-400');
        } else {
          deleteFailed++;
          batchLog(`/d/${idToCode.get(id) ?? id}: ${results?.[id]?.data?.message ?? results?.[id]?.status ?? 'failed'}`, 'text-red-400');
        }
      }
    } catch (error) {
      deleteFailed = contentIds.length;
      batchLog(`Delete request failed: ${error instanceof ApiError ? error.apiStatus : 'network error'}`, 'text-red-400');
    }
  }

  if (bar) bar.style.width = '100%';
  if (progressText) progressText.textContent = `Done — ${formatCount(deleted)} deleted, ${formatCount(resolveFailed + deleteFailed)} failed`;
  batchLog(`Completed: ${deleted} deleted, ${resolveFailed + deleteFailed} failed`, deleted > 0 ? 'text-emerald-300' : 'text-slate-300');

  view.batch.running = false;
  if (deleted > 0) {
    view.batch.codes = null;
    const input = $('[data-batch-input]', view.root);
    if (input) input.value = '';
  }
  paintBatch();
  if (view.reports !== null) loadReports();
}

// ---------- Events ----------

function onRootClick(event) {
  if (!view) return;

  const modeBtn = event.target.closest('[data-mode]');
  if (modeBtn && view.root.contains(modeBtn)) {
    if (modeBtn.dataset.mode !== view.mode) {
      view.mode = modeBtn.dataset.mode;
      paintQueue();
    }
    return;
  }

  const actionEl = event.target.closest('[data-action]');
  if (!actionEl) return;
  const action = actionEl.dataset.action;

  switch (action) {
    case 'copy':
      copyText(actionEl.dataset.copy ?? '');
      return;
    case 'refresh':
    case 'retry':
      if (!view.denied) loadReports();
      return;
    case 'auto-moderate':
      runAutoModerate();
      return;
    case 'bulk-clear': {
      view.filter = '';
      const input = $('[data-filter]', view.root);
      if (input) input.value = '';
      paintQueue();
      return;
    }
    case 'bulk-ignore':
    case 'bulk-remove': {
      const items = filteredReports().map((r) => ({ reportId: r.id, contentKey: contentKeyOf(r) }));
      runBulk(items, action === 'bulk-remove' ? 'remove' : 'ignore');
      return;
    }
    case 'reporter-ignore':
    case 'reporter-remove': {
      const email = actionEl.closest('[data-reporter]')?.dataset.reporter;
      const items = filteredReports()
        .filter((r) => ((r.reporterEmail || '').toLowerCase() || '(anonymous)') === email)
        .map((r) => ({ reportId: r.id, contentKey: contentKeyOf(r) }));
      runBulk(items, action === 'reporter-remove' ? 'remove' : 'ignore');
      return;
    }
    case 'batch-extract':
      extractBatchCodes();
      return;
    case 'batch-delete':
      runBatchDelete();
      return;
    case 'batch-drop': {
      if (view.batch.running || view.batch.codes === null) return;
      view.batch.codes = view.batch.codes.filter((code) => code !== actionEl.dataset.code);
      paintBatch();
      return;
    }
    case 'preview':
      togglePreview(actionEl.dataset.key);
      return;
    case 'remove':
    case 'ignore':
    case 'ignoreAll': {
      const reportId = actionEl.closest('[data-report-id]')?.dataset.reportId;
      if (reportId) actOnReport(reportId, action);
      return;
    }
  }
}

async function onAccountChange() {
  if (!view) return;
  const account = getActiveAccount();
  const id = account?.id ?? null;
  if (id === view.accountId) return;
  view.accountId = id;
  view.denied = !isStaff(account);
  if (view.denied) {
    view.reports = [];
    paintSummary();
    paintQueue();
  } else {
    loadReports();
  }
}

export const moderationPage = {
  title: 'Moderation',
  description: 'Internal moderation queue.',
  robots: 'noindex',

  render() {
    return pageHtml();
  },

  async onMount(outlet) {
    view = {
      root: outlet.firstElementChild ?? outlet,
      accountId: null,
      reports: null,
      denied: false,
      loadFailed: false,
      mode: 'reports',
      filter: '',
      previews: new Map(),
      openPreviews: new Set(),
      pending: new Set(),
      bulkRunning: false,
      batch: { codes: null, running: false },
      seq: 0,
      unsubs: [],
    };

    view.root.addEventListener('click', onRootClick);
    paintQueue(); // skeleton while accounts boot

    let filterTimer = null;
    $('[data-filter]', view.root)?.addEventListener('input', (event) => {
      clearTimeout(filterTimer);
      filterTimer = setTimeout(() => {
        if (!view) return;
        view.filter = event.target.value;
        paintQueue();
      }, 150);
    });

    await accountsReady;
    if (!view) return;

    const account = getActiveAccount();
    view.accountId = account?.id ?? null;
    view.denied = !isStaff(account);
    paintSummary();
    if (view.denied) {
      view.reports = [];
      paintQueue();
    } else {
      loadReports();
    }

    view.unsubs.push(store.subscribe('activeId', onAccountChange));
  },

  onUnmount() {
    if (!view) return;
    for (const unsub of view.unsubs) unsub();
    view = null;
  },
};
