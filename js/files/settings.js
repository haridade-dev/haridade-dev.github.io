import { escapeHtml, icon, refreshIcons, formatCount } from '../core/dom.js';
import { popup } from '../ui/popup.js';
import { toast } from '../ui/toast.js';
import { showPremiumUpsell } from '../ui/premiumUpsell.js';
import * as contents from '../services/contents.js';
import { renderMarkdown } from '../core/markdown.js';
import { qrSvg } from '../ui/qr.js';

const PASSWORD_RE = /^[a-z0-9!@#$%^&*()_+={}\[\]:;"'`~,.?-]{4,100}$/i;
const TAG_RE = /^[a-z0-9\-_]{1,25}$/i;
// Anything outside the tag charset is a separator, never content —
// typing/pasting it commits the tag(s) before it.
const TAG_SPLIT_RE = /[^a-z0-9\-_]+/i;
const TAG_TAIL_RE = /[a-z0-9\-_]*$/i;
const IPV4_RE = /^(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/i;

// Never-expiry sentinel for direct links.
const NEVER_EXPIRE = 4102444800;
// Hard caps — mirror the API's limits.
const MAX_DIRECT_LINKS = 100;
const MAX_DESCRIPTION_LENGTH = 2000;

const PASSWORD_HINT = '4–100 characters — letters, digits and symbols, no spaces';

function epochToDatetimeLocal(epochSeconds) {
  if (!Number.isFinite(epochSeconds) || epochSeconds <= 0) return '';
  const date = new Date(epochSeconds * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function datetimeLocalToEpoch(value) {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function formatDateTime(epochSeconds) {
  if (!Number.isFinite(epochSeconds) || epochSeconds <= 0) return '';
  return new Date(epochSeconds * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function pill(text, tone = 'slate') {
  const tones = {
    slate: 'bg-white/5 text-slate-400 ring-white/10',
    emerald: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25',
    amber: 'bg-amber-500/10 text-amber-300 ring-amber-500/25',
    orange: 'bg-orange-500/10 text-orange-300 ring-orange-500/25',
    red: 'bg-red-500/10 text-red-300 ring-red-500/25',
  };
  return `<span class="inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium ring-1 ${tones[tone] ?? tones.slate}">${escapeHtml(text)}</span>`;
}

function sectionTitle(iconName, title, statusPill = '') {
  return `
    <div class="flex items-center gap-2">
      ${icon(iconName, 'size-4 shrink-0 text-slate-400')}
      <h3 class="min-w-0 flex-1 text-sm font-semibold text-white">${escapeHtml(title)}</h3>
      ${statusPill}
    </div>`;
}

async function copyText(value, label = 'Copied') {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(label);
  } catch {
    toast.error('Clipboard unavailable — copy the link manually');
  }
}

function setButtonBusy(button, busy) {
  if (!button) return;
  button.disabled = busy;
  button.classList.toggle('opacity-60', busy);
  button.classList.toggle('pointer-events-none', busy);
}

function parseListInput(value) {
  return String(value ?? '').split(/[\s,]+/).map((entry) => entry.trim()).filter(Boolean);
}

function shareWarning(iconName, title, message, tone, actionHtml = '') {
  const tones = {
    amber: 'border-amber-500/25 bg-amber-500/10 text-amber-200',
    red: 'border-red-500/30 bg-red-500/10 text-red-200',
    sky: 'border-sky-500/25 bg-sky-500/10 text-sky-200',
  };
  return `
    <div class="flex items-start gap-3 rounded-xl border px-3.5 py-3 ${tones[tone] ?? tones.amber}">
      ${icon(iconName, 'size-5 mt-0.5 shrink-0')}
      <div class="min-w-0 flex-1">
        <p class="text-sm font-semibold">${escapeHtml(title)}</p>
        <p class="mt-0.5 text-xs leading-relaxed opacity-80">${escapeHtml(message)}</p>
        ${actionHtml}
      </div>
    </div>`;
}

function shareStatusRow(iconName, text, iconClasses) {
  return `
    <li class="flex items-start gap-2.5">
      ${icon(iconName, `size-4 mt-px shrink-0 ${iconClasses}`)}
      <span class="min-w-0 flex-1 text-xs leading-relaxed text-slate-300">${escapeHtml(text)}</span>
    </li>`;
}

export function openSharePopup(ctx, item) {
  if (!item) return;
  if (item.type === 'file') return openFileSharePopup(ctx, item);
  const folder = item;
  const token = ctx.state.account?.token;
  if (!token) return;

  let isPublic = folder.public === true;
  const hasPassword = folder.password === true;
  let expire = Number.isFinite(folder.expire) ? folder.expire : null;
  let changed = false;
  const expired = () => expire != null && expire * 1000 <= Date.now();

  /* Content advisories — the link WORKS, it just may not be worth sharing
   * yet. childrenCount is a maintained counter (filter and pagination
   * independent — unlike state.items or metadata.totalCount), so the empty
   * warning is reliable from any entry point. The single child's TYPE is
   * only known for the CURRENT folder, from the open listing — a popup
   * opened from a row never fetches it. */
  const childrenCount = Number.isFinite(folder.childrenCount) ? folder.childrenCount : null;
  const emptyFolder = childrenCount === 0;
  const visibleItems = folder === ctx.state.folder && !ctx.state.fileView ? ctx.state.items : [];
  // childrenCount === 1 with one visible item => that item IS the single
  // child (a hiding filter would empty the list — the hint stays off then).
  const singleFile = childrenCount === 1 && visibleItems.length === 1 && visibleItems[0]?.type === 'file'
    ? visibleItems[0]
    : null;

  // onOpen fires synchronously INSIDE popup.open() — before `handle` is
  // assigned — so render() only ever touches rootEl, and every helper it
  // calls is either declared ABOVE popup.open() (expired) or a hoisted
  // function declaration (render, makePublic, removeExpiration). A const
  // declared below the call would still be in its TDZ when onOpen fires.
  // (Same pattern as openDirectLinksManager below.)
  let rootEl = null;

  const handle = popup.open({
    title: `Share — ${folder.name}`,
    content: `<div data-share-root></div>`,
    onOpen: (body) => {
      rootEl = body.querySelector('[data-share-root]');
      render();
    },
    onClose: () => { if (changed) ctx.reload(); },
  });

  function render() {
    // Code link when public, uuid when private. Recomputed per render.
    const shareUrl = `${location.origin}/d/${isPublic && folder.code ? folder.code : folder.id}`;
    const singleFileUrl = singleFile ? `${location.origin}/d/${isPublic && singleFile.code ? singleFile.code : singleFile.id}` : null;
    // Status rows describe a WORKING link — a dead link gets the
    // warning + fix treatment instead.
    const statusRows = [];
    if (isPublic && !expired()) {
      statusRows.push(shareStatusRow('globe', 'Public — anyone with the link can open this folder.', 'text-emerald-300'));
      if (hasPassword) statusRows.push(shareStatusRow('lock', 'Password protected — visitors must enter the password you set.', 'text-amber-300'));
      if (expire) statusRows.push(shareStatusRow('hourglass', `Expires ${formatDateTime(expire)}.`, 'text-orange-300'));
    }
    rootEl.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-center gap-2">
          <input type="text" readonly value="${escapeHtml(shareUrl)}" class="input !py-2 font-mono text-xs" data-share-url />
          <button type="button" class="btn-secondary shrink-0 !px-3 !py-2 text-xs" data-share-copy>${icon('copy', 'size-4')} Copy</button>
        </div>
        <div class="flex flex-col items-center gap-1.5">
          <div class="rounded-2xl bg-white p-3 shadow-inner" data-share-qr></div>
          <p class="text-[11px] text-slate-500">Scan to open this folder on your phone</p>
        </div>
        ${!isPublic ? `
          ${shareWarning('lock', 'This folder is private', 'Only you can open it — the link above will not work for anyone else.', 'amber')}
          <button type="button" class="btn-primary w-full" data-share-publish>${icon('globe', 'size-4')} Make it public</button>` : ''}
        ${isPublic && expired() ? `
          ${shareWarning('hourglass', 'This folder has expired', `Visitors can no longer open it — the expiration date (${formatDateTime(expire)}) has passed.`, 'red')}
          <button type="button" class="btn-secondary w-full" data-share-unexpire>${icon('calendar-x', 'size-4')} Remove expiration</button>` : ''}
        ${emptyFolder ? shareWarning('folder-open', 'This folder is empty', 'The link works, but visitors will find nothing to download — add files to the folder before sharing it.', 'amber') : ''}
        ${singleFile ? shareWarning('lightbulb', 'Only one file inside', `“${singleFile.name}” is the only item in this folder — you can share the file directly instead: it gets its own page with a preview and a download button.`, 'sky', `<button type="button" class="btn-secondary mt-2 !gap-1.5 !rounded-lg !px-2 !py-1 text-xs" data-share-file-link>${icon('copy', 'size-3')} Copy file link</button>`) : ''}
        ${statusRows.length > 0 ? `<ul class="space-y-2 border-t border-white/5 pt-3">${statusRows.join('')}</ul>` : ''}
      </div>`;
    refreshIcons();
    rootEl.querySelector('[data-share-qr]').innerHTML = qrSvg(shareUrl);
    rootEl.querySelector('[data-share-copy]').addEventListener('click', () => {
      copyText(rootEl.querySelector('[data-share-url]').value, 'Share link copied');
    });
    rootEl.querySelector('[data-share-publish]')?.addEventListener('click', makePublic);
    rootEl.querySelector('[data-share-unexpire]')?.addEventListener('click', removeExpiration);
    rootEl.querySelector('[data-share-file-link]')?.addEventListener('click', () => {
      copyText(singleFileUrl, 'File link copied');
    });
  }

  /* On success the button is discarded by the re-render, so only the
     error path re-enables it. */

  async function makePublic(event) {
    const button = event.currentTarget;
    setButtonBusy(button, true);
    try {
      const data = await contents.updateContent(token, folder.id, 'public', true);
      if (data?.code) folder.code = data.code; // the share code is assigned at publish time
      isPublic = true;
      changed = true;
      folder.public = true;
      toast.success('Folder is now public — the link works for anyone');
      render();
    } catch (error) {
      setButtonBusy(button, false);
      toast.error(ctx.errorMessage(error, 'Could not make the folder public'));
    }
  }

  async function removeExpiration(event) {
    const button = event.currentTarget;
    setButtonBusy(button, true);
    try {
      await contents.updateContent(token, folder.id, 'expiry', '');
      expire = null;
      changed = true;
      folder.expire = undefined;
      folder.deleteAfterExpiry = false;
      toast.success('Expiration removed — the link works again');
      render();
    } catch (error) {
      setButtonBusy(button, false);
      toast.error(ctx.errorMessage(error, 'Could not remove the expiration'));
    }
  }

  return handle;
}

// The file variant shares the file's own /d/ page but inherits access from
// the parent folder. Opened from a folder listing only, the manager's open
// folder IS the parent — no extra fetch. Everything is informational: a file
// popup never mutates the folder.
function openFileSharePopup(ctx, file) {
  const parent = ctx.state.folder?.type === 'folder' ? ctx.state.folder : null;
  const isPublic = parent?.public === true;
  const shareUrl = `${location.origin}/d/${isPublic && file.code ? file.code : file.id}`;
  const hasPassword = parent?.password === true;
  const expire = Number.isFinite(parent?.expire) ? parent.expire : null;
  const expired = expire != null && expire * 1000 <= Date.now();

  const statusRows = [];
  if (parent && isPublic && !expired) {
    statusRows.push(shareStatusRow('globe', 'Public folder — anyone with the link can open this file.', 'text-emerald-300'));
    if (hasPassword) statusRows.push(shareStatusRow('lock', 'Password protected — visitors must enter the folder’s password.', 'text-amber-300'));
    if (expire) statusRows.push(shareStatusRow('hourglass', `The folder expires ${formatDateTime(expire)} — the link stops working then.`, 'text-orange-300'));
  }

  const handle = popup.open({
    title: `Share — ${file.name}`,
    content: `
      <div class="space-y-4">
        <div class="flex items-center gap-2">
          <input type="text" readonly value="${escapeHtml(shareUrl)}" class="input !py-2 font-mono text-xs" data-share-url />
          <button type="button" class="btn-secondary shrink-0 !px-3 !py-2 text-xs" data-share-copy>${icon('copy', 'size-4')} Copy</button>
        </div>
        <div class="flex flex-col items-center gap-1.5">
          <div class="rounded-2xl bg-white p-3 shadow-inner" data-share-qr></div>
          <p class="text-[11px] text-slate-500">Scan to open this file on your phone</p>
        </div>
        <p class="flex items-start gap-2 text-[11px] leading-relaxed text-slate-500">
          ${icon('info', 'size-3.5 mt-px shrink-0 text-slate-600')}
          <span>This link shares <strong class="text-slate-300">this file only</strong>. Who can open it is controlled by the folder’s access settings (public access, password, expiration) — manage them from the folder’s Access &amp; permissions.</span>
        </p>
        ${parent && !isPublic ? shareWarning('lock', 'This file’s folder is private', 'The link above will not work for anyone else yet — to share this file, make the folder public from its Access & permissions.', 'amber') : ''}
        ${parent && isPublic && expired ? shareWarning('hourglass', 'This file’s folder has expired', `Visitors can no longer open the link — the expiration date (${formatDateTime(expire)}) has passed. Remove the expiration from the folder’s Access & permissions to restore access.`, 'red') : ''}
        ${statusRows.length > 0 ? `<ul class="space-y-2 border-t border-white/5 pt-3">${statusRows.join('')}</ul>` : ''}
      </div>`,
    onOpen: (body) => {
      body.querySelector('[data-share-qr]').innerHTML = qrSvg(shareUrl);
      body.querySelector('[data-share-copy]').addEventListener('click', () => {
        copyText(body.querySelector('[data-share-url]').value, 'Share link copied');
      });
    },
  });
  return handle;
}

// Visibility is an explicit status + switch BUTTON, not a checkbox: a
// button states the action it performs, an on-the-fly checkbox does not.
export function openAccessPopup(ctx, folder) {
  if (!folder || folder.type !== 'folder') return;
  const token = ctx.state.account?.token;
  if (!token) return;

  let isPublic = folder.public === true;
  let hasPassword = folder.password === true;
  let expire = Number.isFinite(folder.expire) ? folder.expire : null;
  let changed = false;
  const isPremium = ctx.state.account?.tier === 'premium';

  const handle = popup.open({
    title: `Access & permissions — ${folder.name}`,
    content: `
      <div class="space-y-4">
        <div>
          ${sectionTitle('globe', 'Access', '<span data-access-pill></span>')}
          <p class="mt-1.5 text-xs leading-relaxed text-slate-400" data-access-desc></p>
          <button type="button" class="mt-2.5 !px-3 !py-2 text-xs ${isPublic ? 'btn-secondary' : 'btn-primary'}" data-access-toggle></button>
          <div class="mt-2 flex items-center gap-2">
            <input type="checkbox" id="access-recursive-${folder.id}" data-access-recursive class="size-3.5 rounded border-white/20 bg-surface-base text-brand-500 focus:ring-brand-500/40" />
            <label for="access-recursive-${folder.id}" class="cursor-pointer select-none text-xs text-slate-300">Apply to subfolders</label>
          </div>
          <div data-access-recursive-warning class="mt-1.5 hidden">
            <p class="flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-300">${icon('triangle-alert', 'size-3.5 mt-px shrink-0')}<span data-access-recursive-text></span></p>
          </div>
        </div>

        <div class="border-t border-white/5 pt-4">
          ${sectionTitle('lock', 'Password protection', `<span data-password-pill></span>`)}
          <p class="mt-1.5 text-xs leading-relaxed text-slate-400">Visitors must enter this password before they can open the folder.</p>
          <form data-password-form class="mt-2.5 flex items-center gap-2">
            <span class="relative min-w-0 flex-1">
              <input type="password" name="password" autocomplete="new-password" spellcheck="false"
                     placeholder="${hasPassword ? 'Enter a new password…' : 'Choose a password…'}"
                     class="input !py-2 pr-9 text-sm" data-password-input />
              <button type="button" data-password-eye aria-label="Show password" title="Show password"
                      class="icon-btn !size-7 absolute right-1 top-1/2 -translate-y-1/2">${icon('eye', 'size-4')}</button>
            </span>
            <button type="submit" class="btn-secondary !px-3 !py-2 text-xs" data-password-save>${icon('check', 'size-4')} <span data-password-save-label>${hasPassword ? 'Update' : 'Set'}</span></button>
          </form>
          <p data-password-error class="mt-1.5 hidden text-xs text-red-400" role="alert"></p>
          <div class="mt-2 flex items-center gap-2">
            <input type="checkbox" id="pw-recursive-${folder.id}" data-password-recursive class="size-3.5 rounded border-white/20 bg-surface-base text-brand-500 focus:ring-brand-500/40" />
            <label for="pw-recursive-${folder.id}" class="cursor-pointer select-none text-xs text-slate-300">Apply to subfolders</label>
          </div>
          <div data-password-recursive-warning class="mt-1.5 hidden">
            <p class="flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-300">${icon('triangle-alert', 'size-3.5 mt-px shrink-0')}<span>Will also apply to every subfolder — this overrides any password already set on them.</span></p>
          </div>
          <div class="mt-1.5 ${hasPassword ? '' : 'hidden'}" data-password-remove-row>
            <button type="button" class="btn-ghost !px-2 !py-1 text-xs" data-password-remove>${icon('trash-2', 'size-3.5')} Remove password</button>
          </div>
        </div>

        ${folder.isRoot ? '' : `
        <div class="border-t border-white/5 pt-4">
          ${sectionTitle('hourglass', 'Expiration', `<span data-expiry-pill></span>`)}
          <p class="mt-1.5 text-xs leading-relaxed text-slate-400">${isPremium ? 'After this date, visitors lose access. Your content is kept unless you choose permanent deletion below.' : 'After this date, this folder and all its subfolders and files are permanently deleted, without using the recycle bin.'}</p>
          <form data-expiry-form class="mt-2.5 flex items-center gap-2">
            <input type="datetime-local" name="expire" class="input !py-2 text-sm" data-expiry-input value="${escapeHtml(epochToDatetimeLocal(expire ?? Date.now() / 1000 + 86400))}" />
            <button type="submit" class="btn-secondary !px-3 !py-2 text-xs" data-expiry-save>${icon('check', 'size-4')} Set</button>
          </form>
          ${isPremium ? `
          <label class="mt-2 flex items-start gap-2 text-xs text-slate-300">
            <input type="checkbox" data-expiry-delete class="size-3.5 mt-0.5" ${folder.deleteAfterExpiry === true ? 'checked' : ''} />
            <span>Permanently delete this folder and all its contents when it expires</span>
          </label>
          <p class="mt-1.5 text-xs text-slate-500">Click Set to save the date and this option together.</p>
          <p class="mt-1.5 text-xs text-amber-300">If selected, all subfolders and files will be permanently deleted. They will not go to the recycle bin and cannot be recovered through HariFile.</p>
          <p class="mt-1.5 text-xs text-slate-500">Keeping expired content requires Premium. If your account becomes standard, expired content is automatically deleted.</p>` : ''}
          <div class="mt-2 flex flex-wrap items-center gap-1.5">
            <button type="button" class="btn-ghost !px-2 !py-1 text-xs" data-expiry-preset="86400">In 24 hours</button>
            <button type="button" class="btn-ghost !px-2 !py-1 text-xs" data-expiry-preset="604800">In 7 days</button>
            <button type="button" class="btn-ghost !px-2 !py-1 text-xs" data-expiry-preset="2592000">In 30 days</button>
          </div>
          <p data-expiry-error class="mt-1.5 hidden text-xs text-red-400" role="alert"></p>
          <div class="mt-1.5 ${expire ? '' : 'hidden'}" data-expiry-remove-row>
            <button type="button" class="btn-ghost !px-2 !py-1 text-xs" data-expiry-remove>${icon('trash-2', 'size-3.5')} Remove expiration</button>
          </div>
        </div>`}

        <p data-access-hint class="${isPublic ? 'hidden' : ''} border-t border-white/5 pt-3 text-xs leading-relaxed text-slate-500">
          Password only applies to visitors while the folder is public. Expiration can permanently delete content even when the folder is private, according to the settings above.
        </p>
      </div>`,
    onOpen: (body) => {
      const passwordPill = body.querySelector('[data-password-pill]');
      const expiryPill = body.querySelector('[data-expiry-pill]');
      const syncPills = () => {
        if (passwordPill) passwordPill.innerHTML = hasPassword ? pill('Password set', 'amber') : pill('Not set');
        if (expiryPill) {
          const expired = expire && expire * 1000 <= Date.now();
          expiryPill.innerHTML = expire
            ? pill(expired ? `Expired ${formatDateTime(expire)}` : `Expires ${formatDateTime(expire)}`, expired ? 'red' : 'orange')
            : pill('No expiration');
        }
      };
      syncPills();

      const accessPill = body.querySelector('[data-access-pill]');
      const accessDesc = body.querySelector('[data-access-desc]');
      const accessButton = body.querySelector('[data-access-toggle]');
      const hint = body.querySelector('[data-access-hint]');
      const accessRecursiveCheckbox = body.querySelector('[data-access-recursive]');
      const accessRecursiveWarning = body.querySelector('[data-access-recursive-warning]');
      const accessRecursiveText = body.querySelector('[data-access-recursive-text]');
      // The override warning stays hidden until "Apply to subfolders" is checked
      accessRecursiveCheckbox?.addEventListener('change', () => {
        accessRecursiveWarning.classList.toggle('hidden', !accessRecursiveCheckbox.checked);
      });
      const syncAccess = () => {
        accessPill.innerHTML = isPublic ? pill('Public', 'emerald') : pill('Private');
        accessDesc.textContent = isPublic
          ? 'Anyone with the link can view and download this folder.'
          : 'Only you can open this folder — the share link does not work for anyone else.';
        accessButton.innerHTML = isPublic
          ? `${icon('lock', 'size-4')} Make it private`
          : `${icon('globe', 'size-4')} Make it public`;
        accessButton.classList.toggle('btn-primary', !isPublic);
        accessButton.classList.toggle('btn-secondary', isPublic);
        // Warning text tracks the action the button will perform next (make public vs make private)
        accessRecursiveText.textContent = !isPublic
          ? 'Will also apply to every subfolder — subfolders you kept private will become public too.'
          : 'Will also apply to every subfolder — subfolders that are public will become private.';
        refreshIcons();
      };
      syncAccess();
      accessButton.addEventListener('click', async () => {
        const next = !isPublic;
        setButtonBusy(accessButton, true);
        try {
          const data = await contents.updateContent(token, folder.id, 'public', next, { recursive: accessRecursiveCheckbox.checked });
          if (data?.code) folder.code = data.code; // the share code is assigned at publish time
          isPublic = next;
          changed = true;
          folder.public = next;
          syncAccess();
          hint?.classList.toggle('hidden', isPublic);
          toast.success(isPublic ? 'Folder is now public' : 'Folder is now private');
        } catch (error) {
          toast.error(ctx.errorMessage(error, 'Could not update the visibility'));
        } finally {
          setButtonBusy(accessButton, false);
        }
      });

      const passwordForm = body.querySelector('[data-password-form]');
      const passwordInput = body.querySelector('[data-password-input]');
      const passwordError = body.querySelector('[data-password-error]');
      const passwordSave = body.querySelector('[data-password-save]');
      const passwordRemoveRow = body.querySelector('[data-password-remove-row]');
      const passwordRecursiveCheckbox = body.querySelector('[data-password-recursive]');
      const passwordRecursiveWarning = body.querySelector('[data-password-recursive-warning]');
      // The override warning stays hidden until "Apply to subfolders" is checked
      passwordRecursiveCheckbox?.addEventListener('change', () => {
        passwordRecursiveWarning.classList.toggle('hidden', !passwordRecursiveCheckbox.checked);
      });
      const eye = body.querySelector('[data-password-eye]');
      eye.addEventListener('click', () => {
        const show = passwordInput.type === 'password';
        passwordInput.type = show ? 'text' : 'password';
        eye.innerHTML = icon(show ? 'eye-off' : 'eye', 'size-4');
        eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        refreshIcons();
      });
      passwordForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const value = passwordInput.value;
        if (!PASSWORD_RE.test(value)) {
          passwordError.textContent = PASSWORD_HINT;
          passwordError.classList.remove('hidden');
          passwordInput.focus();
          return;
        }
        passwordError.classList.add('hidden');
        setButtonBusy(passwordSave, true);
        try {
          await contents.updateContent(token, folder.id, 'password', value, { recursive: passwordRecursiveCheckbox.checked });
          hasPassword = true;
          changed = true;
          folder.password = true;
          passwordInput.value = '';
          passwordInput.placeholder = 'Enter a new password…';
          body.querySelector('[data-password-save-label]').textContent = 'Update';
          passwordRemoveRow.classList.remove('hidden');
          syncPills();
          toast.success('Password set — visitors will be asked for it');
        } catch (error) {
          toast.error(ctx.errorMessage(error, 'Could not set the password'));
        } finally {
          setButtonBusy(passwordSave, false);
        }
      });
      body.querySelector('[data-password-remove]')?.addEventListener('click', async (event) => {
        const button = event.currentTarget;
        setButtonBusy(button, true);
        try {
          await contents.updateContent(token, folder.id, 'password', '', { recursive: passwordRecursiveCheckbox.checked });
          hasPassword = false;
          changed = true;
          folder.password = false;
          passwordInput.placeholder = 'Choose a password…';
          body.querySelector('[data-password-save-label]').textContent = 'Set';
          passwordRemoveRow.classList.add('hidden');
          syncPills();
          toast.success('Password removed');
        } catch (error) {
          toast.error(ctx.errorMessage(error, 'Could not remove the password'));
        } finally {
          setButtonBusy(button, false);
        }
      });

      const expiryForm = body.querySelector('[data-expiry-form]');
      if (expiryForm) {
        const expiryInput = body.querySelector('[data-expiry-input]');
        const expiryError = body.querySelector('[data-expiry-error]');
        const expirySave = body.querySelector('[data-expiry-save]');
        const expiryRemoveRow = body.querySelector('[data-expiry-remove-row]');
        for (const preset of body.querySelectorAll('[data-expiry-preset]')) {
          preset.addEventListener('click', () => {
            expiryInput.value = epochToDatetimeLocal(Date.now() / 1000 + Number(preset.dataset.expiryPreset));
            expiryError.classList.add('hidden');
          });
        }
        expiryForm.addEventListener('submit', async (event) => {
          event.preventDefault();
          const ts = datetimeLocalToEpoch(expiryInput.value);
          if (!ts || ts * 1000 <= Date.now() + 30_000) {
            expiryError.textContent = 'Pick a date in the future.';
            expiryError.classList.remove('hidden');
            expiryInput.focus();
            return;
          }
          expiryError.classList.add('hidden');
          setButtonBusy(expirySave, true);
          try {
            const deleteAfterExpiry = isPremium && body.querySelector('[data-expiry-delete]')?.checked === true;
            if (deleteAfterExpiry || !isPremium) {
              const ok = await popup.confirm({
                title: 'Schedule permanent deletion?',
                message: `“${folder.name}” and all its subfolders and files will be permanently deleted after ${formatDateTime(ts)}. They will not go to the recycle bin and cannot be recovered through HariFile.`,
                confirmText: 'Schedule deletion',
                danger: true,
              });
              if (!ok) return;
            }
            await contents.updateContent(token, folder.id, 'expiry', ts, { deleteAfterExpiry });
            folder.deleteAfterExpiry = deleteAfterExpiry;
            expire = ts;
            changed = true;
            folder.expire = ts;
            expiryRemoveRow.classList.remove('hidden');
            syncPills();
            toast.success(`Expires ${formatDateTime(ts)}`);
          } catch (error) {
            toast.error(ctx.errorMessage(error, 'Could not set the expiration'));
          } finally {
            setButtonBusy(expirySave, false);
          }
        });
        body.querySelector('[data-expiry-remove]')?.addEventListener('click', async (event) => {
          const button = event.currentTarget;
          setButtonBusy(button, true);
          try {
            await contents.updateContent(token, folder.id, 'expiry', '');
            expire = null;
            changed = true;
            folder.expire = undefined;
            folder.deleteAfterExpiry = false;
            const deletionCheckbox = body.querySelector('[data-expiry-delete]');
            if (deletionCheckbox) deletionCheckbox.checked = false;
            expiryRemoveRow.classList.add('hidden');
            syncPills();
            toast.success('Expiration removed');
          } catch (error) {
            toast.error(ctx.errorMessage(error, 'Could not remove the expiration'));
          } finally {
            setButtonBusy(button, false);
          }
        });
      }
    },
    onClose: () => { if (changed) ctx.reload(); },
  });
  return handle;
}

export function openDescriptionEditor(ctx, folder) {
  if (!folder || folder.type !== 'folder') return;
  const token = ctx.state.account?.token;
  if (!token) return;

  const original = typeof folder.description === 'string' ? folder.description : '';

  const handle = popup.open({
    title: `Description — ${folder.name}`,
    size: 'lg',
    content: `
      <div class="space-y-3">
        <p class="text-xs leading-relaxed text-slate-400">
          Shown at the top of the folder for everyone who can open it. Markdown is supported
          (bold, lists, links…). Leave empty to remove the description.
        </p>
        <div class="flex items-center gap-1 self-start rounded-lg bg-surface-base/60 p-1" role="tablist">
          <button type="button" data-tab="write" role="tab" aria-selected="true" class="rounded-md px-3 py-1 text-xs font-semibold transition-colors">Write</button>
          <button type="button" data-tab="preview" role="tab" aria-selected="false" class="rounded-md px-3 py-1 text-xs font-semibold transition-colors">Preview</button>
        </div>
        <textarea data-desc-input rows="9" maxlength="${MAX_DESCRIPTION_LENGTH + 200}" spellcheck="true"
                  placeholder="Write a description… (Markdown supported)"
                  class="input min-h-44 resize-y font-mono !text-xs leading-relaxed sm:!text-sm">${escapeHtml(original)}</textarea>
        <div data-desc-preview class="md-desc hidden min-h-44 rounded-xl border border-white/10 bg-surface-base/60 px-3.5 py-2.5"></div>
        <div class="flex items-center justify-between text-[11px] text-slate-500">
          <span data-desc-state></span>
          <span data-desc-count></span>
        </div>
      </div>`,
    actions: [
      { label: 'Cancel', variant: 'ghost' },
      { label: 'Save description', variant: 'primary', closeOnClick: false, onClick: () => save() },
    ],
    onOpen: (body, h) => {
      const input = body.querySelector('[data-desc-input]');
      const preview = body.querySelector('[data-desc-preview]');
      const count = body.querySelector('[data-desc-count]');
      const state = body.querySelector('[data-desc-state]');
      const tabs = [...body.querySelectorAll('[data-tab]')];
      const saveButton = h.root.querySelector('[data-action="1"]');

      const syncTabs = (active) => {
        for (const tab of tabs) {
          const on = tab.dataset.tab === active;
          tab.setAttribute('aria-selected', String(on));
          tab.className = `rounded-md px-3 py-1 text-xs font-semibold transition-colors ${on ? 'bg-brand-500/15 text-brand-300' : 'text-slate-400 hover:text-white'}`;
        }
        input.classList.toggle('hidden', active !== 'write');
        preview.classList.toggle('hidden', active !== 'preview');
      };
      const syncMeta = () => {
        const len = input.value.length;
        count.textContent = `${formatCount(len)} / ${formatCount(MAX_DESCRIPTION_LENGTH)}`;
        count.classList.toggle('text-red-400', len > MAX_DESCRIPTION_LENGTH);
        const removing = original.length > 0 && input.value.trim().length === 0;
        saveButton.textContent = removing ? 'Remove description' : 'Save description';
        saveButton.classList.toggle('btn-danger', removing);
        saveButton.classList.toggle('btn-primary', !removing);
        state.textContent = len > MAX_DESCRIPTION_LENGTH ? `Too long — ${formatCount(len - MAX_DESCRIPTION_LENGTH)} characters over the limit` : '';
      };
      tabs.forEach((tab) => tab.addEventListener('click', () => {
        if (tab.dataset.tab === 'preview') {
          preview.innerHTML = input.value.trim()
            ? renderMarkdown(input.value)
            : `<p class="text-xs italic text-slate-500">Nothing to preview.</p>`;
          refreshIcons();
        }
        syncTabs(tab.dataset.tab);
      }));
      input.addEventListener('input', syncMeta);
      syncTabs('write');
      syncMeta();
    },
  });

  async function save() {
    const body = handle.body;
    const input = body.querySelector('[data-desc-input]');
    const value = input.value.trim();
    if (value.length > MAX_DESCRIPTION_LENGTH) return;
    if (value === original.trim()) { handle.close(); return; }
    const saveButton = handle.root.querySelector('[data-action="1"]');
    setButtonBusy(saveButton, true);
    try {
      await contents.updateContent(token, folder.id, 'description', value);
      folder.description = value || undefined;
      toast.success(value ? 'Description saved' : 'Description removed');
      handle.close();
      ctx.reload();
    } catch (error) {
      setButtonBusy(saveButton, false);
      toast.error(ctx.errorMessage(error, 'Could not save the description'));
    }
  }

  return handle;
}

// Tags arrive as the stored comma string (older payloads may be arrays).
function parseTags(value) {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value === 'string') return value.split(',').map((tag) => tag.trim()).filter(Boolean);
  return [];
}

export function openTagsEditor(ctx, item) {
  if (!item) return;
  const token = ctx.state.account?.token;
  if (!token) return;

  const original = parseTags(item.tags);
  const tags = [...original];
  // Commits the input's pending draft; reassigned once the popup body
  // exists. Returns false when the draft was rejected — Save must then
  // stay open with the error visible instead of closing over it.
  let commitDraft = () => true;

  const chipHtml = (tag) => `
    <span class="inline-flex items-center gap-1 rounded-lg bg-brand-500/15 px-2 py-1 text-xs font-medium text-brand-200 ring-1 ring-brand-500/25" data-tag="${escapeHtml(tag)}">
      ${escapeHtml(tag)}
      <button type="button" data-tag-remove="${escapeHtml(tag)}" aria-label="Remove tag ${escapeHtml(tag)}"
              class="inline-flex size-3.5 items-center justify-center rounded-sm text-brand-300 transition-colors hover:text-white">${icon('x', 'size-3')}</button>
    </span>`;

  const handle = popup.open({
    title: `Tags — ${item.name}`,
    content: `
      <div class="space-y-3">
        <p class="text-xs leading-relaxed text-slate-400">
          Tags help you organize content — the filter and search tools match them.
          Letters, numbers, dashes and underscores; 25 characters max per tag.
        </p>
        <div data-tags-box class="flex min-h-11 cursor-text flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-surface-base/60 px-2 py-1.5 transition-colors focus-within:border-brand-500/50 focus-within:ring-2 focus-within:ring-brand-500/20">
          <span data-tags-chips class="contents"></span>
          <input type="text" data-tags-input maxlength="25" autocomplete="off" spellcheck="false"
                 placeholder="${tags.length ? '' : 'Add a tag…'}"
                 class="min-w-24 flex-1 border-0 bg-transparent px-1 py-1 text-sm text-white placeholder:text-slate-500 focus:outline-none" />
        </div>
        <p data-tags-error class="hidden text-xs text-red-400" role="alert"></p>
        <p class="text-[11px] text-slate-500">Press Enter, space or comma to add a tag — Enter again to save. Backspace removes the last one.</p>
      </div>`,
    actions: [
      { label: 'Cancel', variant: 'ghost' },
      { label: 'Save tags', variant: 'primary', closeOnClick: false, onClick: () => save() },
    ],
    onOpen: (body) => {
      const box = body.querySelector('[data-tags-box]');
      const chipsEl = body.querySelector('[data-tags-chips]');
      const input = body.querySelector('[data-tags-input]');
      const error = body.querySelector('[data-tags-error]');

      const renderChips = () => {
        chipsEl.innerHTML = tags.map(chipHtml).join('');
        input.placeholder = tags.length ? '' : 'Add a tag…';
        refreshIcons();
      };
      const fail = (message) => {
        error.textContent = message;
        error.classList.remove('hidden');
      };
      // Anything outside the tag charset is a separator, never content.
      // Returns false when a candidate was rejected (only reachable past
      // 25 chars, via paste/drop — the live splitter keeps the field clean).
      const commit = (raw) => {
        error.classList.add('hidden');
        let clean = true;
        const candidates = raw.split(TAG_SPLIT_RE).filter(Boolean);
        for (const tag of candidates) {
          if (!TAG_RE.test(tag)) {
            fail(tag.length > 25
              ? `“${tag.slice(0, 25)}…” — 25 characters max per tag.`
              : `“${tag}” — letters, numbers, dashes and underscores only.`);
            clean = false;
            continue;
          }
          if (tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) continue;
          tags.push(tag);
        }
        renderChips();
        return clean;
      };
      // A rejected draft stays in the field with its error visible and keeps
      // returning false, so a Save click racing the blur commit can never
      // close the popup over an unseen error.
      commitDraft = () => {
        const draft = input.value;
        if (!draft.trim()) { input.value = ''; return true; }
        if (!commit(draft)) return false;
        input.value = '';
        return true;
      };
      // Live commit: a separator commits everything up to the last one and
      // keeps the in-progress tail — chips appear while typing and the field
      // can never hold an invalid character.
      const splitDraft = () => {
        const value = input.value;
        if (!TAG_SPLIT_RE.test(value)) return;
        const tail = value.match(TAG_TAIL_RE)[0];
        commit(value.slice(0, value.length - tail.length));
        input.value = tail;
      };

      renderChips();
      box.addEventListener('click', () => input.focus());
      chipsEl.addEventListener('click', (event) => {
        const remove = event.target.closest('[data-tag-remove]');
        if (!remove) return;
        const index = tags.indexOf(remove.dataset.tagRemove);
        if (index !== -1) tags.splice(index, 1);
        renderChips();
        input.focus();
      });
      input.addEventListener('keydown', (event) => {
        if (event.isComposing) return; // Enter confirms an IME composition
        if (event.key === 'Enter') {
          event.preventDefault();
          if (input.value.trim()) commitDraft();
          else save();
        } else if (event.key === 'Backspace' && input.value === '' && tags.length) {
          tags.pop();
          renderChips();
        }
      });
      input.addEventListener('input', (event) => {
        if (event.isComposing) return;
        splitDraft();
      });
      input.addEventListener('compositionend', splitDraft);
      input.addEventListener('beforeinput', (event) => {
        // Surface the 25-char cap: maxlength swallows extra chars silently.
        if (event.isComposing || event.inputType !== 'insertText') return;
        if (input.value.length >= 25) fail('25 characters max per tag.');
      });
      // Pasted/dropped text bypasses maxlength, so it goes through commit()
      // directly; the trailing separator commits even a lone word at once.
      const insertExternalText = (text) => {
        commit(`${input.value},${text},`);
        input.value = '';
      };
      input.addEventListener('paste', (event) => {
        event.preventDefault();
        insertExternalText(event.clipboardData?.getData('text') ?? '');
      });
      input.addEventListener('drop', (event) => {
        event.preventDefault();
        insertExternalText(event.dataTransfer?.getData('text') ?? '');
      });
      input.addEventListener('blur', () => {
        commitDraft();
      });
    },
  });

  async function save() {
    if (!commitDraft()) return; // never close the popup over a visible error
    const unchanged = tags.length === original.length && tags.every((tag, i) => tag === original[i]);
    if (unchanged) { handle.close(); return; }
    const saveButton = handle.root.querySelector('[data-action="1"]');
    setButtonBusy(saveButton, true);
    try {
      await contents.updateContent(token, item.id, 'tags', tags.join(','));
      item.tags = tags.join(',') || undefined;
      toast.success(tags.length ? `${tags.length} tag${tags.length === 1 ? '' : 's'} saved` : 'Tags cleared');
      handle.close();
      ctx.reload();
    } catch (error) {
      setButtonBusy(saveButton, false);
      toast.error(ctx.errorMessage(error, 'Could not save the tags'));
    }
  }

  return handle;
}

function linkChipsHtml(link) {
  const chip = (iconName, label, tone = '') =>
    `<span class="inline-flex items-center gap-1 rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 ring-1 ring-white/10 ${tone}">${icon(iconName, 'size-3 shrink-0')}<span>${escapeHtml(label)}</span></span>`;
  const chips = [];
  const now = Date.now() / 1000;
  if (!Number.isFinite(link.expireTime) || link.expireTime >= NEVER_EXPIRE) {
    chips.push(chip('infinity', 'never expires'));
  } else if (link.expireTime <= now) {
    chips.push(chip('hourglass', `expired ${formatDateTime(link.expireTime)}`, 'text-red-300'));
  } else {
    chips.push(chip('hourglass', `expires ${formatDateTime(link.expireTime)}`, 'text-orange-300'));
  }
  if (link.contentIdsToZip?.length) chips.push(chip('folder-archive', `ZIP of ${formatCount(link.contentIdsToZip.length)} items`));
  if (link.sourceIpsAllowed?.length) chips.push(chip('network', `${formatCount(link.sourceIpsAllowed.length)} IP${link.sourceIpsAllowed.length === 1 ? '' : 's'} only`));
  if (link.domainsAllowed?.length) chips.push(chip('globe', `${formatCount(link.domainsAllowed.length)} domain${link.domainsAllowed.length === 1 ? '' : 's'} only`));
  if (link.domainsBlocked?.length) chips.push(chip('ban', `${formatCount(link.domainsBlocked.length)} domain${link.domainsBlocked.length === 1 ? '' : 's'} blocked`));
  if (link.auth?.length) chips.push(chip('key-round', 'basic auth'));
  return chips.join('');
}

export function openDirectLinksManager(ctx, item) {
  if (!item) return;
  if (ctx.state.account?.tier !== 'premium') {
    showPremiumUpsell('Direct links');
    return;
  }
  const token = ctx.state.account.token;
  const isFile = item.type === 'file';
  const links = new Map(Object.entries(item.directLinks ?? {}));
  let changed = false;

  // onOpen fires synchronously INSIDE popup.open() — before `handle` is
  // assigned — so the render helpers never touch it; they use rootEl,
  // captured from the onOpen body argument (the node itself never changes,
  // only its innerHTML is swapped between views).
  let rootEl = null;
  function root() {
    return rootEl;
  }

  const handle = popup.open({
    title: `Direct links — ${item.name}`,
    size: 'lg',
    content: `<div data-dl-root></div>`,
    onOpen: (body) => {
      rootEl = body.querySelector('[data-dl-root]');
      renderList();
    },
    onClose: () => { if (changed) ctx.reload(); },
  });

  function renderList() {
    const entries = [...links.entries()];
    root().innerHTML = `
      <div class="space-y-3">
        <p class="text-xs leading-relaxed text-slate-400">
          Direct links start the download immediately — no HariFile page, no access checks.
          <strong class="text-slate-200">Anyone with the link can use it.</strong>
        </p>
        ${entries.length === 0 ? `
          <div class="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center">
            <p class="text-xs text-slate-500">No direct links yet.</p>
          </div>` : `
          <div class="space-y-2.5">
            ${entries.map(([id, link]) => `
              <div class="rounded-xl border border-white/10 bg-surface-base/40 p-3" data-dl-id="${escapeHtml(id)}">
                <div class="flex items-center gap-2">
                  <input type="text" readonly value="${escapeHtml(link.directLink ?? '')}" data-dl-url
                         class="input !py-1.5 font-mono !text-xs" />
                  <button type="button" class="btn-secondary shrink-0 !px-2.5 !py-1.5 text-xs" data-dl-copy>${icon('copy', 'size-3.5')} Copy</button>
                </div>
                ${isFile ? `
                  <label class="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-slate-400">
                    <input type="checkbox" data-dl-inline class="size-3.5 rounded border-white/20 bg-surface-base text-brand-500 focus:ring-brand-500/40" />
                    Serve inline <span class="text-slate-500">(plays/displays in the browser instead of downloading)</span>
                  </label>` : ''}
                <div class="mt-2 flex flex-wrap items-center gap-1">${linkChipsHtml(link)}</div>
                <div class="mt-2.5 flex items-center gap-1.5 border-t border-white/5 pt-2.5">
                  <button type="button" class="btn-ghost !px-2 !py-1 text-xs" data-dl-edit>${icon('pencil', 'size-3.5')} Edit</button>
                  <span class="flex-1"></span>
                  <button type="button" class="btn-ghost !px-2 !py-1 text-xs text-red-400 hover:text-red-300" data-dl-delete>${icon('trash-2', 'size-3.5')} Delete</button>
                </div>
              </div>`).join('')}
          </div>`}
        <div class="flex items-center justify-between gap-2 pt-1">
          <span class="text-[11px] text-slate-500">${formatCount(entries.length)} / ${formatCount(MAX_DIRECT_LINKS)} links</span>
          <button type="button" class="btn-primary !px-3 !py-1.5 text-xs" data-dl-new ${entries.length >= MAX_DIRECT_LINKS ? 'disabled' : ''}>
            ${icon('plus', 'size-4')} New direct link
          </button>
        </div>
      </div>`;
    refreshIcons();

    const el = root();
    el.querySelector('[data-dl-new]').addEventListener('click', () => renderEditor(null));
    for (const card of el.querySelectorAll('[data-dl-id]')) {
      const id = card.dataset.dlId;
      const link = links.get(id);
      const urlInput = card.querySelector('[data-dl-url]');
      card.querySelector('[data-dl-copy]').addEventListener('click', () => copyText(urlInput.value, 'Direct link copied'));
      card.querySelector('[data-dl-inline]')?.addEventListener('change', (event) => {
        urlInput.value = event.target.checked ? `${link.directLink}?inline=true` : link.directLink;
      });
      card.querySelector('[data-dl-edit]').addEventListener('click', () => renderEditor(id));
      card.querySelector('[data-dl-delete]').addEventListener('click', () => removeLink(id));
    }
  }

  function renderEditor(id) {
    const editing = id != null ? links.get(id) : null;
    if (id != null && !editing) return renderList();
    const neverExpires = !editing || !Number.isFinite(editing.expireTime) || editing.expireTime >= NEVER_EXPIRE;

    root().innerHTML = `
      <div class="space-y-4">
        <div class="space-y-1.5">
          <span class="flex items-center gap-2 text-xs font-semibold text-slate-300">${icon('hourglass', 'size-4 text-slate-400')} Expiration</span>
          <label class="flex items-center gap-2 text-xs text-slate-400">
            <input type="checkbox" data-dle-never ${neverExpires ? 'checked' : ''} class="size-3.5 rounded border-white/20 bg-surface-base text-brand-500 focus:ring-brand-500/40" />
            Never expires
          </label>
          <input type="datetime-local" data-dle-expire class="input !py-2 text-sm ${neverExpires ? 'hidden' : ''}"
                 value="${escapeHtml(neverExpires ? epochToDatetimeLocal(Date.now() / 1000 + 604800) : epochToDatetimeLocal(editing.expireTime))}" />
        </div>
        <div class="space-y-1.5">
          <label class="flex items-center gap-2 text-xs font-semibold text-slate-300" for="dle-ips">${icon('network', 'size-4 text-slate-400')} Allowed source IPs</label>
          <input id="dle-ips" type="text" data-dle-ips class="input !py-2 font-mono !text-xs" placeholder="Any IP — e.g. 203.0.113.10 198.51.100.7"
                 value="${escapeHtml((editing?.sourceIpsAllowed ?? []).join(' '))}" />
          <p class="text-[11px] text-slate-500">When set, only these IPv4 addresses can use the link. Separate with spaces or commas.</p>
        </div>
        <div class="space-y-1.5">
          <label class="flex items-center gap-2 text-xs font-semibold text-slate-300" for="dle-domains">${icon('globe', 'size-4 text-slate-400')} Allowed domains</label>
          <input id="dle-domains" type="text" data-dle-domains class="input !py-2 font-mono !text-xs" placeholder="Any domain — e.g. example.com cdn.example.org"
                 value="${escapeHtml((editing?.domainsAllowed ?? []).join(' '))}" />
          <p class="text-[11px] text-slate-500">When set, the link only works when referred from these domains (Referer/CORS check — a strong deterrent, not foolproof).</p>
        </div>
        <div class="space-y-1.5">
          <label class="flex items-center gap-2 text-xs font-semibold text-slate-300" for="dle-blocked">${icon('ban', 'size-4 text-slate-400')} Blocked domains</label>
          <input id="dle-blocked" type="text" data-dle-blocked class="input !py-2 font-mono !text-xs" placeholder="None — e.g. leech-site.com"
                 value="${escapeHtml((editing?.domainsBlocked ?? []).join(' '))}" />
        </div>
        <div class="space-y-1.5">
          <label class="flex items-center gap-2 text-xs font-semibold text-slate-300" for="dle-auth">${icon('key-round', 'size-4 text-slate-400')} HTTP basic auth</label>
          <textarea id="dle-auth" data-dle-auth rows="2" class="input resize-y !py-2 font-mono !text-xs" placeholder="None — one login:password per line">${escapeHtml((editing?.auth ?? []).join('\n'))}</textarea>
          <p class="text-[11px] text-slate-500">When set, the browser asks for credentials before the download starts.</p>
        </div>
        <p data-dle-error class="hidden rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300" role="alert"></p>
        <div class="flex items-center justify-end gap-2 border-t border-white/5 pt-3">
          <button type="button" class="btn-ghost" data-dle-back>${icon('arrow-left', 'size-4')} Back</button>
          <button type="button" class="btn-primary" data-dle-save>${icon('check', 'size-4')} ${editing ? 'Save changes' : 'Create link'}</button>
        </div>
      </div>`;
    refreshIcons();

    const el = root();
    const never = el.querySelector('[data-dle-never]');
    const expireInput = el.querySelector('[data-dle-expire]');
    never.addEventListener('change', () => {
      expireInput.classList.toggle('hidden', never.checked);
      if (!never.checked && !expireInput.value) expireInput.value = epochToDatetimeLocal(Date.now() / 1000 + 604800);
    });
    el.querySelector('[data-dle-back]').addEventListener('click', () => renderList());
    el.querySelector('[data-dle-save]').addEventListener('click', () => saveEditor(id));
  }

  function readEditor() {
    const el = root();
    const error = el.querySelector('[data-dle-error]');
    const fail = (message) => {
      error.textContent = message;
      error.classList.remove('hidden');
      return null;
    };
    error.classList.add('hidden');

    const body = {};
    if (!el.querySelector('[data-dle-never]').checked) {
      const ts = datetimeLocalToEpoch(el.querySelector('[data-dle-expire]').value);
      if (!ts || ts * 1000 <= Date.now() + 30_000) return fail('Pick an expiration date in the future (or check “Never expires”).');
      body.expireTime = ts;
    } else {
      body.expireTime = NEVER_EXPIRE;
    }

    const ips = parseListInput(el.querySelector('[data-dle-ips]').value);
    if (ips.some((ip) => !IPV4_RE.test(ip))) return fail('Allowed source IPs must be valid IPv4 addresses (e.g. 203.0.113.10).');
    body.sourceIpsAllowed = ips;

    const domains = parseListInput(el.querySelector('[data-dle-domains]').value);
    if (domains.some((domain) => !DOMAIN_RE.test(domain))) return fail('Allowed domains must be valid domains (e.g. example.com).');
    body.domainsAllowed = domains;

    const blocked = parseListInput(el.querySelector('[data-dle-blocked]').value);
    if (blocked.some((domain) => !DOMAIN_RE.test(domain))) return fail('Blocked domains must be valid domains (e.g. example.com).');
    body.domainsBlocked = blocked;

    const auth = el.querySelector('[data-dle-auth]').value.split('\n').map((line) => line.trim()).filter(Boolean);
    const invalidAuth = auth.some((line) => {
      const parts = line.split(':');
      return parts.length !== 2 || !parts[0] || !parts[1] || !PASSWORD_RE.test(line);
    });
    if (invalidAuth) return fail('Basic auth entries must be “login:password”, one per line (4–100 characters, no spaces).');
    body.auth = auth;

    return body;
  }

  async function saveEditor(id) {
    const body = readEditor();
    if (!body) return;
    const saveButton = root().querySelector('[data-dle-save]');
    setButtonBusy(saveButton, true);
    try {
      const saved = id == null
        ? await contents.createDirectLink(token, item.id, { ...body, isReqLink: false })
        : await contents.updateDirectLink(token, item.id, id, body);
      // The response carries the full record (id + composed directLink URL).
      links.set(saved.id ?? id, saved);
      changed = true;
      toast.success(id == null ? 'Direct link created' : 'Direct link updated');
      renderList();
    } catch (error) {
      setButtonBusy(saveButton, false);
      if (contents.isPremiumRequired(error)) {
        handle.close();
        showPremiumUpsell('Direct links');
      } else {
        toast.error(ctx.errorMessage(error, 'Could not save the direct link'));
      }
    }
  }

  async function removeLink(id) {
    const ok = await popup.confirm({
      title: 'Delete this direct link?',
      message: 'Anyone using it will immediately lose access. This cannot be undone.',
      confirmText: 'Delete link',
      danger: true,
    });
    if (!ok) return;
    try {
      await contents.deleteDirectLink(token, item.id, id);
      links.delete(id);
      changed = true;
      toast.success('Direct link deleted');
      renderList();
    } catch (error) {
      toast.error(ctx.errorMessage(error, 'Could not delete the direct link'));
    }
  }

  return handle;
}
