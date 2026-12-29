import { escapeHtml, icon, formatBytes, formatCount, formatDateTime, modHint } from '../core/dom.js';
import { unreachableText } from '../services/api.js';
import { renderMarkdown } from '../core/markdown.js';
import { iconForMimetype, isPreviewable } from './icons.js';
import { isTextLike } from './textPreview.js';
import { isPdfLike, canRenderPdfInline, pdfFrameHtml, pdfFallbackHtml } from './pdfPreview.js';

function badge(iconName, label, extraClasses = '') {
  const classes = `inline-flex items-center gap-1 rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 ring-1 ring-white/10 ${extraClasses}`;
  return `<span class="${classes}">${icon(iconName, 'size-3 shrink-0')}<span class="max-w-40 truncate">${escapeHtml(label)}</span></span>`;
}

function propertyBadges(data) {
  const badges = [];
  if (data.public) badges.push(badge('globe', 'public', 'text-emerald-300'));
  if (data.password) badges.push(badge('lock', 'protected', 'text-amber-300'));
  if (data.expire) badges.push(badge('hourglass', `expires ${formatDateTime(data.expire)}`, 'text-orange-300'));
  if (Array.isArray(data.tags) && data.tags.length > 0) badges.push(badge('tag', data.tags.join(', ')));
  else if (typeof data.tags === 'string' && data.tags) badges.push(badge('tag', data.tags));
  if (data.directLinks && Object.keys(data.directLinks).length > 0) {
    const count = Object.keys(data.directLinks).length;
    badges.push(badge('link', `${count} direct link${count > 1 ? 's' : ''}`));
  }
  return badges.join('');
}

function folderGlyph(item, { size = 'size-6' } = {}) {
  const count = item.childrenCount ?? 0;
  const locked = item.canAccess === false;
  const countLabel = count > 999 ? '999+' : String(count);
  return `
    <span class="relative inline-flex">
      ${icon(item.isRecycle ? 'trash-2' : 'folder', `${size} ${item.isRecycle ? 'text-slate-400' : 'text-amber-400'}`)}
      <span class="absolute -bottom-1.5 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold ring-1 ring-surface-base ${locked ? 'bg-red-500/80 text-white' : 'bg-surface-overlay text-slate-200'}">
        ${locked ? icon('lock', 'size-2.5') : escapeHtml(countLabel)}
      </span>
    </span>
  `;
}

function fileGlyph(item, { size = 'size-6' } = {}) {
  const { icon: iconName, classes } = iconForMimetype(item.mimetype);
  return `
    <span class="relative inline-flex">
      ${icon(iconName, `${size} ${classes}`)}
      ${item.isFrozen ? `<span class="absolute -bottom-1.5 -right-2 flex size-4 items-center justify-center rounded-full bg-sky-500/90 text-white ring-1 ring-surface-base">${icon('snowflake', 'size-2.5')}</span>` : ''}
    </span>
  `;
}

export function itemGlyph(item, opts) {
  return item.type === 'folder' ? folderGlyph(item, opts) : fileGlyph(item, opts);
}

/**
 * Swapped in place by the manager on selection toggles — must stay
 * glyph-free so the swap is cheap and focus-stable.
 */
export function selectCheckboxHtml(selected) {
  return `
    <span class="flex size-4.5 items-center justify-center rounded-md border-2 transition-colors duration-100 sm:size-5 ${selected ? 'border-brand-500 bg-brand-500 text-white' : 'border-slate-500 group-hover/row:border-slate-400 group-hover/row:bg-white/5'}">
      ${selected ? icon('check', 'size-3 sm:size-3.5') : ''}
    </span>
  `;
}

/**
 * Literal class strings — Tailwind scans the templates statically.
 * Thumbnails are always 300×300, so even "large" never upscales.
 */
const THUMBNAIL_SIZE_CLASSES = {
  small: 'max-h-20', // 80px
  medium: 'max-h-36', // 144px
  large: 'max-h-72', // 288px
};

export function skeletonTemplate() {
  const row = `
    <div class="flex items-center gap-3 px-3 py-3">
      <span class="size-10 animate-pulse rounded-xl bg-white/5"></span>
      <span class="min-w-0 flex-1">
        <span class="mb-2 block h-3.5 w-2/5 animate-pulse rounded-full bg-white/10"></span>
        <span class="block h-2.5 w-1/4 animate-pulse rounded-full bg-white/5"></span>
      </span>
    </div>`;
  return `
    <div class="mx-auto w-full max-w-6xl space-y-3" aria-busy="true">
      <div class="panel flex items-center gap-3 p-4 sm:p-5">
        <span class="size-11 animate-pulse rounded-xl bg-white/5"></span>
        <span class="min-w-0 flex-1">
          <span class="mb-2 block h-4 w-48 max-w-full animate-pulse rounded-full bg-white/10"></span>
          <span class="block h-3 w-28 animate-pulse rounded-full bg-white/5"></span>
        </span>
      </div>
      <div class="panel h-12"></div>
      <div class="panel divide-y divide-white/5 py-1">${row.repeat(7)}</div>
    </div>
  `;
}

export function gateTemplate({ kind, passwordWrong = false }, { parentHref } = {}) {
  const GATES = {
    notFound: {
      icon: 'folder-search',
      iconClasses: 'bg-red-500/10 text-red-400 ring-red-500/25',
      title: 'This content does not exist',
      body: `<p>The content you are looking for could not be found. It may have been removed after a period of inactivity, deleted by its owner, or the link may be incorrect.</p>`,
    },
    notPublic: {
      icon: 'globe',
      iconClasses: 'bg-amber-500/10 text-amber-400 ring-amber-500/25',
      title: 'This content is not publicly accessible',
      body: `<p>To make this content publicly accessible, its owner must change its visibility settings.</p>`,
    },
    expired: {
      icon: 'clock',
      iconClasses: 'bg-amber-500/10 text-amber-400 ring-amber-500/25',
      title: 'This content has expired',
      body: `<p>The content reached the expiration date set by its owner.</p>
             <p class="mt-1">Please contact the owner to regain access or for more information.</p>`,
    },
    password: {
      icon: 'lock-keyhole',
      iconClasses: 'bg-brand-500/10 text-brand-400 ring-brand-500/25',
      title: 'This content is password protected',
      body: `<p>Enter the password shared by the owner to continue.</p>`,
    },
  };
  const gate = GATES[kind] ?? GATES.notFound;

  const passwordForm = kind === 'password' ? `
    <form data-fm="password" class="mx-auto mt-5 flex w-full max-w-xs flex-col gap-2">
      ${passwordWrong ? `<p class="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-300">Incorrect password — please try again.</p>` : ''}
      <input type="password" name="password" required autocomplete="off" placeholder="Password"
             class="input text-center" aria-label="Folder password" />
      <button type="submit" class="btn-primary">${icon('lock-open', 'size-4')} Unlock</button>
    </form>` : '';

  return `
    <div class="mx-auto flex max-w-lg flex-col items-center py-10 text-center sm:py-16">
      <div class="mb-5 flex size-16 items-center justify-center rounded-2xl ring-1 ${gate.iconClasses}">
        ${icon(gate.icon, 'size-7')}
      </div>
      <h1 class="text-xl font-bold text-white">${gate.title}</h1>
      <div class="mt-3 text-sm leading-relaxed text-slate-400">${gate.body}</div>
      ${passwordForm}
      ${parentHref ? `
        <a href="${parentHref}" data-action="navigate" class="btn-ghost mt-6">
          ${icon('arrow-left', 'size-4')} Back to parent folder
        </a>` : ''}
    </div>
  `;
}

export function errorTemplate({ kind }) {
  const rateLimited = kind === 'rateLimit';
  // 'transient' = API unreachable / 5xx / timeout: say so plainly (temporary, data safe).
  const unreachable = kind === 'transient' ? unreachableText() : null;
  const title = rateLimited ? 'Slow down a moment' : unreachable ? unreachable.title : 'Could not load this folder';
  const message = rateLimited
    ? 'The API is rate-limiting requests from this device. Wait a few seconds, then retry.'
    : unreachable ? unreachable.message : 'An unexpected error occurred. Your data is safe — try again.';
  return `
    <div class="mx-auto flex max-w-lg flex-col items-center py-10 text-center sm:py-16">
      <div class="mb-5 flex size-16 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/25">
        ${icon(rateLimited ? 'hourglass' : 'cloud-off', 'size-7')}
      </div>
      <h1 class="text-xl font-bold text-white">${title}</h1>
      <p class="mt-3 text-sm leading-relaxed text-slate-400">${message}</p>
      <button type="button" data-action="retry" class="btn-primary mt-6">${icon('refresh-cw', 'size-4')} Retry</button>
    </div>
  `;
}

export function folderHeaderTemplate(folder, caps, { parentHref }) {
  const isRecycleRoot = folder.isRecycle === true;
  // The OWN root keeps its real name (root folders are renameable) — only
  // the icon and badge mark it; a foreign root renders like any other.
  const isOwnRoot = folder.isRoot === true && folder.isOwner === true;
  const displayName = isRecycleRoot ? 'Recycle bin' : folder.name;

  // No totalSize/totalDownloadCount: the API returns them for the current
  // page only, so with pagination they'd be page-local, not totals.
  // childrenCount is a maintained counter instead.
  const meta = [];
  meta.push(`<span class="inline-flex items-center gap-1">${icon('calendar', 'size-3')} ${formatDateTime(folder.createTime)}</span>`);
  meta.push(`<span class="inline-flex items-center gap-1">${icon('files', 'size-3')} ${formatCount(folder.childrenCount ?? 0)} item${(folder.childrenCount ?? 0) === 1 ? '' : 's'}</span>`);

  return `
    <section class="panel p-4 sm:p-5">
      <div class="flex items-start gap-2 sm:gap-3">
        ${parentHref ? `
          <a href="${parentHref}" data-action="navigate" class="icon-btn mt-0.5 shrink-0" aria-label="Go to parent folder" title="Parent folder">
            ${icon('arrow-left', 'size-5')}
          </a>` : ''}
        <span class="mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-xl ${isOwnRoot ? 'bg-brand-500/10 ring-1 ring-brand-500/25' : 'bg-white/5 ring-1 ring-white/10'}">
          ${isRecycleRoot
            ? icon('trash-2', 'size-6 text-slate-400')
            : isOwnRoot
              ? icon('hard-drive', 'size-6 text-brand-400')
              : icon('folder-open', 'size-6 text-amber-400')}
        </span>
        <div class="min-w-0 flex-1">
          <h1 class="truncate text-base font-bold text-white sm:text-lg" title="${escapeHtml(displayName)}">${escapeHtml(displayName)}</h1>
          <p class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">${meta.join('')}</p>
          ${folder.isOwner || folder.public || folder.password || folder.expire ? `
            <div class="mt-2 flex flex-wrap items-center gap-1.5">
              ${isOwnRoot ? badge('hard-drive', 'root folder', 'text-brand-300') : ''}
              ${propertyBadges(folder)}
              ${folder.recycleDeletedAt ? badge('trash-2', `removed ${formatDateTime(folder.recycleDeletedAt)}`, 'text-red-300') : ''}
            </div>` : ''}
        </div>
        ${caps.canShare ? `
          <button type="button" data-action="share" class="btn-secondary shrink-0 !px-2.5 !py-1.5 text-xs sm:!px-3" aria-label="Share this folder" title="Share">
            ${icon('share-2', 'size-4')} <span class="hidden sm:inline">Share</span>
          </button>` : ''}
        ${caps.canImport ? `
          <!-- Foreign folders: Import as the header's key action (premium-gated at click time). -->
          <button type="button" data-action="import" class="btn-secondary shrink-0 !px-2.5 !py-1.5 text-xs" aria-label="Import this folder to my files" title="Import to my files">
            ${icon('import', 'size-4')} <span class="hidden sm:inline">Import</span>
          </button>` : ''}
        <button type="button" data-action="folder-menu" class="icon-btn shrink-0" aria-label="Folder actions" aria-haspopup="menu">
          ${icon('ellipsis-vertical', 'size-5')}
        </button>
      </div>
    </section>
  `;
}

/**
 * Literal classes (Tailwind static scan); re-applied/removed by the
 * manager on toggle.
 */
export const DESCRIPTION_CLAMP_CLASSES = ['max-h-56', 'overflow-hidden'];

/**
 * Markdown body rendered by core/markdown.js (safe by construction) — not
 * re-escaped here. The manager measures the body after each render and
 * hides the toggle/fade when the text fits.
 */
export function folderDescriptionTemplate(folder, { canEdit = false } = {}) {
  if (!folder.description) return '';
  return `
    <section id="fm-description" class="panel relative px-4 py-3 sm:px-5" aria-label="Folder description">
      ${canEdit ? `
        <button type="button" data-action="edit-description" aria-label="Edit description" title="Edit description"
                class="icon-btn !size-7 absolute right-2 top-2 z-10 text-slate-500 hover:text-white">${icon('pencil', 'size-3.5')}</button>` : ''}
      <div id="fm-description-body" class="md-desc relative ${DESCRIPTION_CLAMP_CLASSES.join(' ')}">
        ${renderMarkdown(folder.description)}
        <div id="fm-description-fade" class="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-surface-raised to-transparent" aria-hidden="true"></div>
      </div>
      <button type="button" id="fm-description-toggle" data-action="toggle-description"
              class="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-brand-400 transition-colors hover:text-brand-300 focus-visible:outline-2 focus-visible:outline-brand-400"
              aria-expanded="false">
        ${icon('chevron-down', 'size-3.5')} Show more
      </button>
    </section>
  `;
}

function sortLabel(field) {
  return { createTime: 'Created', name: 'Name', size: 'Size', mimetype: 'Type', recycleDeletedAt: 'Removed' }[field] ?? field;
}

export function toolbarTemplate(state, caps, folder) {
  const { selection, sort, clipboard } = state;
  const selectedCount = selection.size;

  if (selectedCount > 0) {
    const inRecycle = caps.context === 'recycle';
    return `
      <div class="flex items-center gap-1 sm:gap-1.5">
        <button type="button" data-action="clear-selection" class="icon-btn" aria-label="Clear selection" title="Clear selection (Esc)">${icon('x', 'size-5')}</button>
        <span class="px-1 text-sm font-semibold text-white">${selectedCount}<span class="hidden sm:inline"> selected</span></span>
        <span class="flex-1"></span>
        ${!inRecycle && caps.canDownload ? `<button type="button" data-action="download-selected" class="icon-btn" aria-label="Download selected" title="Download">${icon('download', 'size-5')}</button>` : ''}
        ${!inRecycle && caps.canCopy ? `<button type="button" data-action="copy-selected" class="icon-btn" aria-label="Copy selected" title="Copy to clipboard (${modHint('C')})">${icon('copy', 'size-5')}</button>` : ''}
        ${!inRecycle && caps.canMove ? `<button type="button" data-action="move-selected" class="icon-btn" aria-label="Move selected" title="Move to another folder (${modHint('X')})">${icon('folder-output', 'size-5')}</button>` : ''}
        ${inRecycle && caps.canRestore ? `<button type="button" data-action="restore-selected" class="icon-btn text-emerald-400" aria-label="Restore selected" title="Restore">${icon('undo-2', 'size-5')}</button>` : ''}
        ${caps.canDelete ? `<button type="button" data-action="delete-selected" class="icon-btn text-red-400 hover:bg-red-500/10 hover:text-red-300" aria-label="Delete selected" title="${inRecycle ? 'Delete permanently' : 'Delete'} (Del)">${icon('trash-2', 'size-5')}</button>` : ''}
      </div>
    `;
  }

  const clipboardChip = clipboard
    ? `
      <button type="button" data-action="clipboard-menu"
              class="relative inline-flex size-9 items-center justify-center rounded-xl text-amber-300 transition-colors hover:bg-amber-500/10 focus-visible:outline-2 focus-visible:outline-brand-400"
              aria-label="Clipboard: ${clipboard.ids.length} item(s) to ${clipboard.op}" title="${clipboard.op === 'move' ? 'Move' : 'Copy'} ${clipboard.ids.length} item(s)">
        ${icon(clipboard.op === 'move' ? 'scissors' : 'clipboard', 'size-5')}
        <span class="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-surface-base">${clipboard.ids.length}</span>
      </button>`
    : '';

  const activeFilter = state.filter
    ? `<span class="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-brand-400"></span>` : '';

  return `
    <div class="flex items-center gap-1 sm:gap-1.5">
      <button type="button" data-action="select-all" class="icon-btn" aria-label="Select all items" title="Select all (${modHint('A')})">
        ${icon('square-check-big', 'size-5')}
      </button>

      ${caps.canUpload || caps.canCreateFolder ? `
        <span class="mx-0.5 h-5 w-px bg-white/10"></span>
        <span class="hidden items-center gap-1.5 sm:flex">
          ${caps.canUpload ? `<button type="button" data-action="upload" class="btn-primary !px-3 !py-1.5 text-xs">${icon('upload', 'size-4')} Upload</button>` : ''}
          ${caps.canCreateFolder ? `<button type="button" data-action="create-folder" class="btn-secondary !px-3 !py-1.5 text-xs">${icon('folder-plus', 'size-4')} New folder</button>` : ''}
        </span>
        <button type="button" data-action="create-menu" class="icon-btn text-brand-400 sm:hidden" aria-label="Add content" aria-haspopup="menu">
          ${icon('plus', 'size-5')}
        </button>
      ` : ''}

      <span class="flex-1"></span>
      ${clipboardChip}
      ${caps.canSearch ? `<button type="button" data-action="search" class="icon-btn" aria-label="Search in this folder" title="Search">${icon('search', 'size-5')}</button>` : ''}
      ${caps.canFilter ? `<button type="button" data-action="toggle-filter" class="icon-btn relative ${state.filter ? 'text-brand-300' : ''}" aria-label="Filter items" title="Filter">${icon('list-filter', 'size-5')}${activeFilter}</button>` : ''}
      ${caps.canSort ? `<button type="button" data-action="sort-menu" class="icon-btn" aria-label="Sort items" aria-haspopup="menu" title="Sort: ${sortLabel(sort.field)}">${icon('arrow-up-down', 'size-5')}</button>` : ''}
      <button type="button" data-action="display-menu" class="icon-btn" aria-label="Display options" aria-haspopup="menu" title="Display options">${icon('settings-2', 'size-5')}</button>
      <button type="button" data-action="refresh" class="icon-btn" aria-label="Refresh" title="Refresh" ${state.softLoading ? 'aria-busy="true"' : ''}>${icon('refresh-cw', `size-5 ${state.softLoading ? 'animate-spin' : ''}`)}</button>
    </div>
  `;
}

export function filterBarTemplate(state) {
  return `
    <form data-fm="filter" class="panel flex items-center gap-2 px-3 py-2">
      ${icon('list-filter', 'size-4 shrink-0 text-slate-400')}
      <input type="search" name="filter" value="${escapeHtml(state.filter)}" placeholder="Filter by name or tag…"
             class="w-full min-w-0 border-0 bg-transparent py-1 text-sm text-white placeholder:text-slate-500 focus:outline-none" />
      ${state.filter ? `<button type="button" data-action="clear-filter" class="icon-btn !size-7" aria-label="Clear filter">${icon('x', 'size-4')}</button>` : ''}
      <button type="submit" class="btn-secondary !px-2.5 !py-1 text-xs">Apply</button>
    </form>
  `;
}

export function noticesTemplate(state, items) {
  const notices = [];
  if (items.some((item) => item.isFrozen)) {
    notices.push(`
      <div class="panel flex items-start gap-2.5 px-3.5 py-2.5 text-xs text-slate-300">
        ${icon('snowflake', 'size-4 shrink-0 text-sky-400')}
        <p>Some files here exceeded their storage period and were moved to <strong class="text-white">cold storage</strong>. Importing them into your account requires Premium.</p>
      </div>`);
  }
  return notices.join('');
}

function itemMeta(item, caps) {
  const parts = [];
  if (item.recycleDeletedAt) {
    parts.push(`<span class="inline-flex items-center gap-1 text-red-300/80">${icon('trash-2', 'size-3')} removed ${formatDateTime(item.recycleDeletedAt)}</span>`);
  }
  parts.push(`<span class="inline-flex items-center gap-1">${icon('calendar', 'size-3')} ${formatDateTime(item.createTime)}</span>`);
  if (item.type === 'file') {
    parts.push(`<span>${formatBytes(item.size)}</span>`);
    if (item.isOwner) parts.push(`<span class="inline-flex items-center gap-1">${icon('download', 'size-3')} ${formatCount(item.downloadCount ?? 0)}</span>`);
    if (item.overloaded) parts.push(`<span class="inline-flex items-center gap-1 text-orange-300">${icon('activity', 'size-3')} server busy</span>`);
  } else {
    parts.push(`<span>${formatCount(item.childrenCount ?? 0)} item${(item.childrenCount ?? 0) === 1 ? '' : 's'}</span>`);
  }
  return parts.join('');
}

export function itemRowTemplate(item, caps, { selected = false, showThumbnails = true, thumbnailSize = 'medium' } = {}) {
  const isFolder = item.type === 'folder';
  const previewable = caps.canPreview && isPreviewable(item) && !item.isFrozen && !item.overloaded;
  // Public folders link by share code (the URL worth copying); everything else by uuid.
  const href = isFolder ? `/d/${item.public === true && item.code ? item.code : item.id}` : null;

  const inlineBtn = 'btn-secondary hidden !px-2.5 !py-1 text-xs lg:inline-flex';
  const downloadBtn = caps.canDownload
    ? `<button type="button" data-action="download" title="${isFolder ? 'Download as ZIP' : 'Download'}" class="${inlineBtn}">${icon('download', 'size-3.5')} Download</button>`
    : '';
  const inlineActions = isFolder
    ? `<a href="${href}" data-action="navigate" class="${inlineBtn}">${icon('folder-open', 'size-3.5')} Open</a>${downloadBtn}`
    : `${previewable ? `<button type="button" data-action="preview" class="${inlineBtn}">${icon('eye', 'size-3.5')} Preview</button>` : ''}${downloadBtn}`;

  // The type glyph sits INSIDE the open/navigate hit area: tapping the icon
  // does exactly the same as tapping the name (selection is the checkbox's
  // job alone).
  const nameInner = `
    <span class="flex size-10 shrink-0 items-center justify-center" aria-hidden="true">${itemGlyph(item)}</span>
    <div class="min-w-0 flex-1">
      <p class="truncate text-sm font-medium ${item.canAccess === false ? 'text-slate-400' : 'text-white'}">${escapeHtml(item.name)}</p>
      <p class="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-400">${itemMeta(item, caps)}</p>
      ${item.isOwner ? `<div class="mt-1.5 flex flex-wrap items-center gap-1">${propertyBadges(item)}</div>` : ''}
      ${showThumbnails && item.thumbnail ? `
        <img src="${escapeHtml(item.thumbnail)}" alt="" loading="lazy"
             class="mt-2 ${THUMBNAIL_SIZE_CLASSES[thumbnailSize] ?? THUMBNAIL_SIZE_CLASSES.medium} w-auto max-w-full rounded-lg border border-white/10 bg-surface-base/50" />` : ''}
    </div>
  `;

  const nameBlock = isFolder
    ? `<a href="${href}" data-action="navigate" class="flex min-w-0 flex-1 cursor-pointer items-start gap-0.5 py-1 outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-brand-400 sm:gap-2">${nameInner}</a>`
    : `<button type="button" data-action="open-file" class="flex min-w-0 flex-1 cursor-pointer items-start gap-0.5 py-1 text-left outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-brand-400 sm:gap-2">${nameInner}</button>`;

  return `
    <div class="fm-row group/row relative flex items-start gap-0.5 px-1.5 transition-colors duration-100 select-none touch-callout-none sm:gap-2 sm:px-3 ${selected ? 'bg-brand-500/10' : 'hover:bg-white/[0.03]'}"
         data-id="${escapeHtml(item.id)}" data-selected="${selected}" data-type="${item.type}">
      <button type="button" data-action="toggle-select" aria-pressed="${selected}" aria-label="Select ${escapeHtml(item.name)}"
              class="mt-1 flex h-10 w-8 shrink-0 items-center justify-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-brand-400 sm:w-10">
        ${selectCheckboxHtml(selected)}
      </button>
      ${nameBlock}
      <div class="flex shrink-0 items-center gap-1 pt-1">
        ${inlineActions}
        <button type="button" data-action="item-menu" class="icon-btn !size-9" aria-label="Actions for ${escapeHtml(item.name)}" aria-haspopup="menu">
          ${icon('ellipsis-vertical', 'size-5')}
        </button>
      </div>
    </div>
  `;
}

export function itemsListTemplate(state, caps, items) {
  if (items.length === 0) {
    return `
      <div class="panel flex flex-col items-center px-6 py-12 text-center">
        <div class="mb-4 flex size-14 items-center justify-center rounded-2xl bg-white/5 text-slate-500 ring-1 ring-white/10">
          ${icon(caps.context === 'recycle' ? 'trash-2' : 'folder-open', 'size-6')}
        </div>
        <p class="text-sm font-semibold text-white">${escapeHtml(state.filter ? 'No items match this filter' : caps.emptyTitle)}</p>
        ${!state.filter && caps.emptyHint ? `<p class="mt-1 text-xs text-slate-400">${escapeHtml(caps.emptyHint)}</p>` : ''}
        ${state.filter ? `<button type="button" data-action="clear-filter" class="btn-ghost mt-3 text-xs">Clear the filter</button>` : ''}
        ${!state.filter && caps.canUpload ? `
          <div class="mt-5 flex items-center gap-2">
            <button type="button" data-action="upload" class="btn-primary !px-3 !py-1.5 text-xs">${icon('upload', 'size-4')} Upload files</button>
            <button type="button" data-action="create-folder" class="btn-secondary !px-3 !py-1.5 text-xs">${icon('folder-plus', 'size-4')} New folder</button>
          </div>` : ''}
      </div>
    `;
  }
  return `
    <div class="panel divide-y divide-white/5 py-1" role="list" aria-label="Folder contents">
      ${items.map((item) => itemRowTemplate(item, state.itemCaps.get(item.id), { selected: state.selection.has(item.id), showThumbnails: state.showThumbnails, thumbnailSize: state.thumbnailSize })).join('')}
    </div>
  `;
}

/**
 * Inside the sticky zone — flipping pages must never require scrolling to
 * the bottom of a long listing.
 */
export function paginationStripTemplate({ page, totalPages }) {
  if (!totalPages || totalPages <= 1) return '';
  return `
    <nav id="fm-pagination-top" class="panel mt-2 flex items-center justify-center gap-0.5 px-2 py-1 shadow-lg shadow-black/20" aria-label="Quick pagination">
      <button type="button" data-action="page-first" class="icon-btn !size-8" ${page <= 1 ? 'disabled' : ''} aria-label="First page" title="First page">
        ${icon('chevrons-left', 'size-4')}
      </button>
      <button type="button" data-action="page-prev" class="icon-btn !size-8" ${page <= 1 ? 'disabled' : ''} aria-label="Previous page" title="Previous page">
        ${icon('chevron-left', 'size-4')}
      </button>
      <span class="min-w-14 text-center text-xs font-medium text-slate-400" aria-current="page"><span class="text-white">${page}</span> / ${totalPages}</span>
      <button type="button" data-action="page-next" class="icon-btn !size-8" ${page >= totalPages ? 'disabled' : ''} aria-label="Next page" title="Next page">
        ${icon('chevron-right', 'size-4')}
      </button>
      <button type="button" data-action="page-last" class="icon-btn !size-8" ${page >= totalPages ? 'disabled' : ''} aria-label="Last page" title="Last page">
        ${icon('chevrons-right', 'size-4')}
      </button>
    </nav>
  `;
}

export function paginationTemplate({ page, totalPages, totalCount, pageSize }) {
  if (!totalPages || totalPages <= 1) return '';
  const count = Number.isFinite(totalCount) ? totalCount : 0;
  const size = Number.isFinite(pageSize) && pageSize > 0 ? pageSize : 100;
  const from = Math.min((page - 1) * size + 1, count);
  const to = Math.min(page * size, count);
  return `
    <nav class="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-slate-400" aria-label="Pagination">
      <div class="flex items-center gap-1">
        <button type="button" data-action="page-first" class="icon-btn !size-8" ${page <= 1 ? 'disabled' : ''} aria-label="First page" title="First page">
          ${icon('chevrons-left', 'size-4')}
        </button>
        <button type="button" data-action="page-prev" class="icon-btn !size-8" ${page <= 1 ? 'disabled' : ''} aria-label="Previous page" title="Previous page">
          ${icon('chevron-left', 'size-4')}
        </button>
        <form data-fm="page" class="flex items-center gap-1.5 px-1">
          <span>Page</span>
          <input type="text" name="page" inputmode="numeric" pattern="[0-9]*" value="${page}" aria-label="Page number"
                 class="input !w-14 !rounded-lg !px-2 !py-1 text-center text-xs [appearance:textfield]" />
          <span>of <strong class="text-white">${totalPages}</strong></span>
        </form>
        <button type="button" data-action="page-next" class="icon-btn !size-8" ${page >= totalPages ? 'disabled' : ''} aria-label="Next page" title="Next page">
          ${icon('chevron-right', 'size-4')}
        </button>
        <button type="button" data-action="page-last" class="icon-btn !size-8" ${page >= totalPages ? 'disabled' : ''} aria-label="Last page" title="Last page">
          ${icon('chevrons-right', 'size-4')}
        </button>
      </div>
      <span class="text-slate-500">${formatCount(from)}–${formatCount(to)} of <strong class="text-slate-300">${formatCount(count)}</strong> items · ${size} per page</span>
    </nav>
  `;
}

/**
 * Deliberately subtle — reporting must be discoverable, never prominent.
 */
export function reportFooterTemplate({ report = true, staffDelete = false } = {}) {
  if (!report && !staffDelete) return '';
  return `
    <div class="flex flex-wrap justify-center gap-1 pt-1">
      ${report ? `<button type="button" data-action="report-abuse"
              class="btn-ghost !px-3 !py-1.5 text-xs text-slate-500 hover:text-slate-300">
        ${icon('flag', 'size-3.5')} Report abuse
      </button>` : ''}
      ${staffDelete ? `<button type="button" data-action="staff-delete" title="Remove this file (moderation)"
              class="btn-ghost !px-3 !py-1.5 text-xs text-slate-500 hover:bg-red-500/10 hover:text-red-300">
        ${icon('trash-2', 'size-3.5')} Delete
      </button>` : ''}
    </div>
  `;
}

/** Also used by the manager's in-place toggle. */
export function filePreviewButtonHtml(open) {
  return open ? `${icon('eye-off', 'size-4')} Hide preview` : `${icon('eye', 'size-4')} Preview`;
}

/**
 * Media shrink-wraps at natural size, capped to the viewport only (never
 * upscaled); audio/PDF/text have no intrinsic size, so they get panel-width
 * cards. The min-* sizes only give the spinner room — the manager removes
 * them once the media's dimensions are known. No autoplay: a direct page
 * load has no user gesture, so unmuted playback would be blocked anyway.
 */
function filePreviewTemplate(file, { open }) {
  const mime = String(file.mimetype ?? '');
  const src = escapeHtml(file.link ?? '');
  const name = escapeHtml(file.name ?? '');
  const isVideo = mime.startsWith('video/');
  const isAudio = mime.startsWith('audio/');
  const sizeClasses = 'max-h-[calc(100dvh-6rem)] max-w-full lg:max-h-[calc(100dvh-7rem)]';
  if (isPdfLike(file)) {
    const inner = canRenderPdfInline()
      ? `<div class="h-[75dvh]">${pdfFrameHtml(file)}</div>`
      : `<div class="p-4 sm:p-6">${pdfFallbackHtml(file)}</div>`;
    return `
      <section id="fm-file-preview" aria-label="Preview" class="panel mx-auto mt-3 w-full max-w-3xl overflow-hidden ${open ? '' : 'hidden'}">
        ${inner}
      </section>`;
  }
  // Text: the manager fills the fixed-height container async (files/textPreview.js).
  if (isTextLike(file)) {
    return `
      <section id="fm-file-preview" aria-label="Preview" class="panel relative mx-auto mt-3 w-full max-w-3xl overflow-hidden ${open ? '' : 'hidden'}">
        <div data-text-preview class="relative h-[75dvh]"></div>
      </section>`;
  }
  if (isAudio) {
    return `
      <section id="fm-file-preview" aria-label="Preview" class="panel mx-auto mt-3 w-full max-w-3xl p-4 sm:p-6 ${open ? '' : 'hidden'}">
        <audio controls preload="metadata" class="w-full" src="${src}">Your browser cannot play this audio.</audio>
      </section>`;
  }
  const media = isVideo
    ? `<video controls playsinline preload="metadata" ${file.thumbnail ? `poster="${escapeHtml(file.thumbnail)}"` : ''} class="block ${sizeClasses}"><source src="${src}" />Your browser cannot play this video.</video>`
    : `<img src="${src}" alt="${name}" class="block ${sizeClasses}" />`;
  return `
    <section id="fm-file-preview" aria-label="Preview" class="panel relative mx-auto mt-3 w-fit min-h-40 min-w-64 max-w-full overflow-hidden bg-black ${open ? '' : 'hidden'}">
      <span data-spinner class="absolute inset-0 flex items-center justify-center text-slate-500">${icon('loader-circle', 'size-8 animate-spin')}</span>
      ${media}
    </section>`;
}

export function fileViewTemplate(file, caps, { parentHref, previewOpen = true } = {}) {
  const previewable = isPreviewable(file) && !file.isFrozen && !file.overloaded;
  return `
    <div class="w-full">
      <div class="mx-auto w-full max-w-3xl">
      <section class="panel p-4 sm:p-6">
        <div class="flex items-start gap-3">
          ${parentHref ? `
            <a href="${parentHref}" data-action="navigate" class="icon-btn mt-0.5 shrink-0" aria-label="Open containing folder" title="Containing folder">
              ${icon('arrow-left', 'size-5')}
            </a>` : ''}
          <span class="flex size-12 shrink-0 items-center justify-center rounded-xl bg-white/5 ring-1 ring-white/10">
            ${itemGlyph(file, { size: 'size-7' })}
          </span>
          <div class="min-w-0 flex-1">
            <h1 class="break-all text-base font-bold text-white sm:text-lg">${escapeHtml(file.name)}</h1>
            <p class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
              <span class="inline-flex items-center gap-1">${icon('calendar', 'size-3')} ${formatDateTime(file.createTime)}</span>
              <span>${formatBytes(file.size)}</span>
              ${file.isOwner ? `<span class="inline-flex items-center gap-1">${icon('download', 'size-3')} ${formatCount(file.downloadCount ?? 0)} downloads</span>` : ''}
            </p>
          </div>
        </div>
        <!-- Download leads; Preview toggles the inline card — never a popup on this page. -->
        <div class="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          ${caps.canDownload ? `<button type="button" data-action="download" class="btn-primary w-full sm:w-auto">${icon('download', 'size-4')} Download</button>` : ''}
          ${!file.isOwner ? `<button type="button" data-action="import" class="btn-secondary w-full sm:w-auto">${icon('import', 'size-4')} Import to my files</button>` : ''}
          ${previewable ? `<button type="button" data-action="preview" aria-expanded="${previewOpen}" aria-controls="fm-file-preview" class="btn-secondary w-full sm:w-auto">${filePreviewButtonHtml(previewOpen)}</button>` : ''}
          <button type="button" data-action="properties" class="btn-ghost w-full sm:w-auto">${icon('info', 'size-4')} Properties</button>
        </div>
        ${file.isOwner ? `
          <p class="mt-4 flex items-start gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs leading-relaxed text-slate-400">
            ${icon('folder-cog', 'size-4 shrink-0 text-slate-500')}
            <span>You own this file — this page is view-only. Sharing, access settings and all management actions are handled
              ${parentHref ? `<a href="${parentHref}" data-action="navigate" class="font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300">from its folder</a>` : 'from its folder'}.</span>
          </p>` : ''}
        ${file.isFrozen ? `
          <p class="mt-4 flex items-start gap-2 rounded-lg border border-sky-500/25 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
            ${icon('snowflake', 'size-4 shrink-0')} This file is in cold storage and cannot be downloaded directly.
          </p>` : ''}
        ${file.overloaded ? `
          <p class="mt-4 flex items-start gap-2 rounded-lg border border-orange-500/25 bg-orange-500/10 px-3 py-2 text-xs text-orange-200">
            ${icon('activity', 'size-4 shrink-0')} The server hosting this file is currently overloaded — free downloads are temporarily paused. Try again later, or upgrade to Premium for priority access.
          </p>` : ''}
      </section>
      </div>
      ${previewable ? filePreviewTemplate(file, { open: previewOpen }) : ''}
      ${reportFooterTemplate({ report: caps.canReportAbuse, staffDelete: caps.canStaffDelete })}
    </div>
  `;
}

/** Sub-sections carry ids so the manager re-renders parts in place (toolbar on selection change, list on data change). */
export function managerTemplate(state, caps, { parentHref } = {}) {
  const folder = state.folder;
  return `
    <div class="mx-auto w-full max-w-6xl space-y-3">
      ${folderDescriptionTemplate(folder, { canEdit: caps.canEditDescription === true })}
      <div id="fm-header">${folderHeaderTemplate(folder, caps, { parentHref })}</div>
      <div class="sticky top-16 z-20">
        <div id="fm-toolbar" class="panel px-2 py-1.5 shadow-lg shadow-black/20">${toolbarTemplate(state, caps, folder)}</div>
        <div id="fm-filterbar" class="mt-2 ${state.filterOpen || state.filter ? '' : 'hidden'}">${state.filterOpen || state.filter ? filterBarTemplate(state) : ''}</div>
        ${paginationStripTemplate({ page: state.page, totalPages: state.metadata?.totalPages })}
      </div>
      <div id="fm-notices" class="space-y-2">${noticesTemplate(state, state.items)}</div>
      <div id="fm-list">${itemsListTemplate(state, caps, state.items)}</div>
      <div id="fm-pagination">${paginationTemplate({ page: state.page, totalPages: state.metadata?.totalPages, totalCount: state.metadata?.totalCount ?? folder.childrenCount, pageSize: state.pageSize })}</div>
      ${caps.canReportAbuse ? reportFooterTemplate() : ''}
      <div id="fm-dropzone" class="pointer-events-none fixed inset-4 z-40 hidden flex items-center justify-center rounded-3xl border-2 border-dashed border-brand-400/60 bg-surface-base/80">
        <div class="flex flex-col items-center gap-3 text-center">
          ${icon('cloud-upload', 'size-10 text-brand-400')}
          <p class="text-sm font-semibold text-white">Drop files to upload them here</p>
        </div>
      </div>
    </div>
  `;
}
