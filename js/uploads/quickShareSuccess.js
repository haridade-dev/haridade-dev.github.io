/**
 * Quick-share success modal — the whole point of a home-page upload: the
 * share link. Opened by the upload tray when a quickshare job completes,
 * from whatever page the user is on (popups are global chrome).
 *
 * The shared target adapts to the batch (shareTargetFor): a single-file job
 * shares the FILE's own page, anything else the created folder.
 */
import { escapeHtml, formatBytes, formatCount, icon } from '../core/dom.js';
import { navigate } from '../core/navigation.js';
import { popup } from '../ui/popup.js';
import { toast } from '../ui/toast.js';
import { qrSvg } from '../ui/qr.js';
import { jobStats, formatDuration, shareTargetFor } from './uploadService.js';

/** Per-file table: capped — a 1000-file batch gets a summary line instead. */
const MAX_FILE_ROWS = 50;

/** One stats-strip item: icon + value, the label living in a hover tooltip. */
function stripStat(iconName, value, title, valueClass = '') {
  return `
    <span class="inline-flex min-w-0 items-center gap-1.5" title="${escapeHtml(title)}">
      ${icon(iconName, 'size-3.5 shrink-0 text-slate-500')}
      <span class="${valueClass} font-medium text-slate-300">${escapeHtml(value)}</span>
    </span>`;
}

export function openQuickShareSuccess(job) {
  if (!job?.folderCode) return;
  const target = shareTargetFor(job);
  const isFile = target.kind === 'file';
  const shareUrl = `${location.origin}${target.url}`;
  const stats = jobStats(job);
  const doneFiles = job.files.filter((entry) => entry.state === 'done');
  const servers = [...new Set(doneFiles.map((entry) => entry.server).filter(Boolean))];
  const partial = job.failedCount > 0 || job.cancelledCount > 0;

  const filesValue = partial
    ? `${formatCount(job.doneCount)}/${formatCount(job.totalCount)}`
    : formatCount(job.doneCount);
  const filesTitle = partial
    ? `${formatCount(job.doneCount)} of ${formatCount(job.totalCount)} files uploaded — the rest failed or were cancelled`
    : 'Files uploaded';

  const fileRows = doneFiles
    .slice(0, MAX_FILE_ROWS)
    .map(
      (entry) => `
      <tr class="border-t border-white/5">
        <td class="max-w-0 truncate py-1.5 pr-3 text-slate-200" title="${escapeHtml(entry.name)}">${escapeHtml(entry.name)}</td>
        <td class="whitespace-nowrap py-1.5 pr-3 text-slate-400">${formatBytes(entry.size)}</td>
        <td class="max-w-0 truncate py-1.5 pr-3 font-mono text-slate-500" title="${escapeHtml(entry.md5 ?? '')}">${escapeHtml(entry.md5 ?? '—')}</td>
        <td class="whitespace-nowrap py-1.5 font-mono text-slate-400">${escapeHtml(entry.server ?? '—')}</td>
      </tr>`
    )
    .join('');

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success('Share link copied');
    } catch {
      toast.error('Clipboard unavailable — copy the link manually');
    }
  }

  popup.open({
    title: 'Upload complete',
    size: 'md',
    content: `
      <div class="space-y-4">
        <div>
          <label for="qs-share-url" class="mb-1.5 block text-xs font-medium text-slate-400">Share link</label>
          <div class="flex items-center gap-2">
            <input id="qs-share-url" type="text" readonly value="${escapeHtml(shareUrl)}" class="input !py-2 font-mono text-xs" data-qs-url />
            <button type="button" class="btn-secondary shrink-0 !px-3 !py-2 text-xs" data-qs-copy>${icon('copy', 'size-4')} Copy</button>
          </div>
          <p class="mt-1.5 text-[11px] text-slate-500">Anyone with the link can open it.</p>
        </div>

        ${partial ? `
          <div class="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-3 text-xs leading-relaxed text-amber-200">
            ${icon('triangle-alert', 'size-4 mt-px shrink-0')}
            <span><strong>${formatCount(job.failedCount + job.cancelledCount)} file${job.failedCount + job.cancelledCount > 1 ? 's' : ''}</strong> did not make it. Open the uploads panel to retry them — no need to re-select anything.</span>
          </div>` : ''}

        <div class="flex flex-col items-center gap-1.5">
          <div class="rounded-2xl bg-white p-3 shadow-inner" data-qs-qr></div>
          <p class="text-[11px] text-slate-500">Scan to open this ${isFile ? 'file' : 'folder'} on another device</p>
        </div>

        <div class="flex flex-wrap items-center gap-x-3.5 gap-y-1 rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2 text-[11px] text-slate-400">
          ${stripStat('files', filesValue, filesTitle)}
          ${stripStat('hard-drive', formatBytes(stats.bytesDone), 'Total size uploaded')}
          ${stripStat('timer', formatDuration(stats.elapsedMs), 'Upload duration')}
          ${stripStat('gauge', `${formatBytes(stats.avgSpeed)}/s`, 'Average upload speed')}
          ${stripStat('server', servers.length > 0 ? servers.join(', ') : '—', 'Storage server(s) that received the files', 'max-w-28 truncate')}
          ${job.uploadRegion ? stripStat('globe', job.uploadRegion.label, `Upload proxy pinned in the profile preferences (${job.uploadRegion.host})`, 'max-w-32 truncate') : ''}
          ${stripStat('user-round', job.accountName, 'Account that owns the folder', 'max-w-36 truncate')}
        </div>

        ${doneFiles.length > 0 ? `
          <details class="group rounded-xl border border-white/5 bg-white/[0.02]">
            <summary class="flex cursor-pointer select-none items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-slate-400 transition-colors hover:text-white">
              ${icon('chevron-right', 'size-4 transition-transform group-open:rotate-90')}
              Per-file details (${formatCount(doneFiles.length)})
            </summary>
            <div class="max-h-56 overflow-y-auto px-3.5 pb-3">
              <table class="w-full border-collapse text-[11px]">
                <thead>
                  <tr class="text-left text-slate-500">
                    <th class="py-1 pr-3 font-medium">Name</th>
                    <th class="py-1 pr-3 font-medium">Size</th>
                    <th class="py-1 pr-3 font-medium">MD5</th>
                    <th class="py-1 font-medium">Server</th>
                  </tr>
                </thead>
                <tbody>${fileRows}</tbody>
              </table>
              ${doneFiles.length > MAX_FILE_ROWS ? `<p class="mt-2 text-[11px] text-slate-500">… and ${formatCount(doneFiles.length - MAX_FILE_ROWS)} more.</p>` : ''}
            </div>
          </details>` : ''}

        <p class="flex items-start gap-2 text-[11px] leading-relaxed text-slate-500">
          ${icon('settings-2', 'size-3.5 mt-px shrink-0 text-slate-600')}
          <span>${isFile
            ? 'This link shares the file only. Password, expiration and more are managed on the containing folder — its settings apply to the file.'
            : 'Password, expiration, description and more are available from the folder’s settings in the file manager.'}</span>
        </p>

        ${job.accountTier !== 'premium' ? `
          <div class="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-3 text-xs leading-relaxed text-amber-200">
            ${icon('hourglass', 'size-4 mt-px shrink-0')}
            <span>Free files that go <strong>10 days without downloads</strong> are moved to cold storage and eventually removed — files people keep downloading stay alive. <a href="/premium" class="font-medium text-amber-100 underline decoration-amber-300/40 underline-offset-2 hover:text-white">Premium</a> stores them permanently.</span>
          </div>` : ''}
      </div>`,
    actions: [
      { label: 'Close', variant: 'ghost' },
      // The containing folder stays one click away even for single-file
      // shares: it's where the access settings live.
      ...(isFile
        ? [{ label: 'Open folder', variant: 'secondary', icon: 'folder-open', onClick: () => navigate(`/d/${job.folderCode}`) }]
        : []),
      {
        label: isFile ? 'Open file' : 'Open folder',
        variant: 'primary',
        icon: isFile ? 'file' : 'folder-open',
        onClick: () => navigate(target.url),
      },
    ],
    onOpen: (body) => {
      body.querySelector('[data-qs-qr]').innerHTML = qrSvg(shareUrl);
      body.querySelector('[data-qs-copy]')?.addEventListener('click', copyShareLink);
      body.querySelector('[data-qs-url]')?.addEventListener('click', (event) => event.currentTarget.select());
    },
  });
}
