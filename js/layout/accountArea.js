import { $, escapeHtml, formatBytes, icon, refreshIcons } from '../core/dom.js';
import { navigate } from '../core/navigation.js';
import { toast } from '../ui/toast.js';
import { popup } from '../ui/popup.js';
import { showPremiumUpsell } from '../ui/premiumUpsell.js';
import { attachMenu } from '../ui/menu.js';
import { attachSortable } from '../ui/sortable.js';
import { store, getAccount, listAccounts, setAccountOrder } from '../accounts/accountStore.js';
import { accountDisplayName, accountTierLabel, accountIconUrl, isGuestAccount } from '../accounts/identity.js';
import {
  initAccounts,
  addAccountByToken,
  addGuestAccount,
  requestLoginLink,
  setActiveAccount,
  logoutAccount,
  refreshActiveAccount,
} from '../accounts/accountService.js';
import { ApiError, isBrowserOffline } from '../services/api.js';
import { setupRecycleBin } from '../services/contents.js';

const HIDE_WHEN_COLLAPSED = 'lg:group-data-[collapsed=true]/sidebar:hidden';

// Menus attached to account rows — destroyed before each re-render (a store
// change while a menu is open closes it, which is the intended behavior).
let rowMenus = [];

let accountSortable = null;

function accountRowHtml(account, activeId, syncError) {
  const active = account.id === activeId;
  const offline = active && syncError;
  const name = accountDisplayName(account);
  return `
    <button type="button" data-account-id="${escapeHtml(account.id)}"
            class="group/acc relative flex w-full touch-pan-y items-center gap-3 rounded-xl px-3 py-2.5 text-left select-none touch-callout-none transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 lg:group-data-[collapsed=true]/sidebar:justify-center lg:group-data-[collapsed=true]/sidebar:px-2 ${active ? 'bg-brand-500/10 shadow-[inset_0_0_0_1px_rgb(59_130_246/0.25)]' : 'hover:bg-white/5'}"
            ${active ? 'aria-current="true"' : `title="Switch to ${escapeHtml(name)}"`}>
      <span class="relative flex size-9 shrink-0 items-center justify-center">
        <img src="${accountIconUrl(account)}" alt="" width="36" height="36" draggable="false"
             class="size-9 rounded-full shadow-lg shadow-brand-950/50 ring-1 ${active ? 'ring-brand-400/60' : 'ring-white/15 opacity-75 transition-opacity duration-150 group-hover/acc:opacity-100'}" />
        ${offline ? `<span class="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-amber-400 ring-2 ring-surface-raised" title="${isBrowserOffline() ? 'You appear to be offline' : 'HariFile servers temporarily unreachable'} — showing cached data, your data is safe"></span>` : ''}
        ${active ? '<span class="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-brand-400 ring-2 ring-surface-raised" title="Active account"></span>' : ''}
      </span>
      <span class="min-w-0 flex-1 ${HIDE_WHEN_COLLAPSED}">
        <span class="block truncate text-sm font-semibold ${active ? 'text-white' : 'text-slate-300'}">${escapeHtml(name)}</span>
        <span class="block truncate text-xs ${offline ? 'text-amber-400' : 'text-slate-500'}">
          ${offline ? (isBrowserOffline() ? 'Offline — cached data' : 'Servers unreachable — cached data') : escapeHtml(accountTierLabel(account))}
        </span>
      </span>
      ${active ? icon('ellipsis-vertical', `size-4 shrink-0 text-slate-500 ${HIDE_WHEN_COLLAPSED}`) : ''}
    </button>
  `;
}

function skeletonRowHtml() {
  return `
    <div class="flex items-center gap-3 rounded-xl px-3 py-2.5 lg:group-data-[collapsed=true]/sidebar:justify-center lg:group-data-[collapsed=true]/sidebar:px-2" aria-hidden="true">
      <span class="size-9 shrink-0 animate-pulse rounded-full bg-white/10"></span>
      <span class="min-w-0 flex-1 ${HIDE_WHEN_COLLAPSED}">
        <span class="mb-1.5 block h-3 w-24 animate-pulse rounded-full bg-white/10"></span>
        <span class="block h-2.5 w-16 animate-pulse rounded-full bg-white/5"></span>
      </span>
    </div>
  `;
}

function errorRowHtml() {
  return `
    <button type="button" id="account-retry" title="${isBrowserOffline() ? 'You appear to be offline — check your connection.' : 'HariFile servers are temporarily unreachable. Your data is safe — please try again in a few minutes.'}"
            class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-150 hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 lg:group-data-[collapsed=true]/sidebar:justify-center lg:group-data-[collapsed=true]/sidebar:px-2">
      <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30">
        ${icon('cloud-off', 'size-5')}
      </span>
      <span class="min-w-0 flex-1 ${HIDE_WHEN_COLLAPSED}">
        <span class="block truncate text-sm font-semibold text-white">${isBrowserOffline() ? 'No connection' : 'Servers unreachable'}</span>
        <span class="block truncate text-xs text-amber-400">Temporary — click to retry</span>
      </span>
    </button>
  `;
}

function renderAccountList() {
  const list = $('#account-list');
  if (!list) return;

  // Replacing the rows mid-gesture would strand the drag — abort it first.
  accountSortable?.cancel();

  for (const menu of rowMenus) menu.destroy();
  rowMenus = [];

  const accounts = listAccounts();
  const status = store.get('status');

  if (accounts.length === 0) {
    list.innerHTML = status === 'error' ? errorRowHtml() : skeletonRowHtml();
    refreshIcons();
    $('#account-retry')?.addEventListener('click', retryConnection);
    return;
  }

  const activeId = store.get('activeId');
  const syncError = store.get('syncError');
  list.innerHTML = accounts.map((account) => accountRowHtml(account, activeId, syncError)).join('');
  refreshIcons();

  for (const row of list.querySelectorAll('[data-account-id]')) {
    const id = row.dataset.accountId;
    // Left-click is handled manually below (switch vs toggle); the menu itself
    // is bound to right-click so any account's actions stay reachable.
    const menu = attachMenu(row, {
      trigger: 'contextmenu',
      placement: 'bottom-start',
      items: () => buildAccountMenuItems(id),
    });
    row.addEventListener('click', () => {
      if (id === store.get('activeId')) menu.toggle();
      else switchAccount(id);
    });
    rowMenus.push(menu);
  }
}

function buildAccountMenuItems(id) {
  const account = getAccount(id);
  if (!account) return [{ type: 'label', label: 'This account is no longer available' }];

  const stats = account.statsCurrent ?? {};
  const items = [
    {
      type: 'custom',
      render: (el) => {
        el.className = 'mx-2.5 mb-1 mt-1 flex items-center gap-2 text-[11px] text-slate-500';
        el.innerHTML = `
          ${icon('hard-drive', 'size-3.5 shrink-0')}
          <span>${stats.fileCount ?? 0} files · ${stats.folderCount ?? 0} folders · ${formatBytes(stats.storage ?? 0)}</span>
        `;
      },
    },
  ];
  if (id === store.get('activeId') && store.get('syncError')) {
    items.push({ label: 'Connection lost — retry sync', icon: 'refresh-cw', onClick: retrySync });
  }
  items.push(
    { label: 'Profile', icon: 'circle-user-round', onClick: () => openAccountPage(id, '/myprofile') },
    { label: 'File manager', icon: 'folder-open', onClick: () => openAccountPage(id, '/myfiles') }
  );
  // The recycle bin lives outside the folder tree (not a child of the root
  // folder), so it gets its own entry point here in the account menu. Always
  // shown: what happens on click depends on the account (see openRecycleBin).
  items.push({ label: 'Recycle bin', icon: 'trash-2', onClick: () => openRecycleBin(id) });
  items.push(
    { type: 'separator' },
    { label: 'Log out', icon: 'log-out', danger: true, onClick: () => confirmLogout(id) }
  );
  return items;
}

async function switchAccount(id) {
  if (id === store.get('activeId')) return;
  const account = await setActiveAccount(id);
  if (account) {
    toast({
      title: 'Account switched',
      message: `${accountDisplayName(account)} is now active`,
      type: 'success',
    });
  }
}

/**
 * Profile and file manager pages always operate on the active account, so
 * opening one "for account X" first makes X active when it wasn't already.
 */
async function openAccountPage(id, path) {
  if (!getAccount(id)) return;
  if (id !== store.get('activeId')) await setActiveAccount(id);
  navigate(path);
}

/**
 * The bin is never auto-created — it only exists once the account explicitly
 * activates it.
 */
function openRecycleBin(id) {
  const account = getAccount(id);
  if (!account) return;
  if (account.tier !== 'premium') {
    showPremiumUpsell('The recycle bin');
    return;
  }
  if (account.recycleFolder) {
    openAccountPage(id, `/d/${account.recycleFolder}`);
    return;
  }
  confirmRecycleActivation(id);
}

async function confirmRecycleActivation(id) {
  if (!getAccount(id)) return;
  const handle = popup.open({
    title: 'Activate the recycle bin?',
    size: 'sm',
    content: `
      <div class="flex flex-col gap-4">
        <p class="text-sm leading-relaxed text-slate-300">
          The recycle bin is not active yet on this account. Once activated, deleted
          files and folders land in the bin instead of being erased for good.
        </p>
        <ul class="flex flex-col gap-2 text-sm text-slate-400">
          <li class="flex items-start gap-2.5">
            ${icon('check', 'mt-0.5 size-4 shrink-0 text-emerald-400')}
            <span>Restore deleted items at any time, individually or all at once</span>
          </li>
          <li class="flex items-start gap-2.5">
            ${icon('check', 'mt-0.5 size-4 shrink-0 text-emerald-400')}
            <span>Items stay in the bin for at least 24 hours before they can be permanently deleted</span>
          </li>
          <li class="flex items-start gap-2.5">
            ${icon('check', 'mt-0.5 size-4 shrink-0 text-emerald-400')}
            <span>You can disable the bin at any time from within it</span>
          </li>
        </ul>
        <p class="flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-200">
          ${icon('flask-conical', 'mt-0.5 size-3.5 shrink-0 text-amber-400')}
          <span><strong class="font-semibold">Beta feature.</strong> If anything does not work correctly, please contact support.</span>
        </p>
      </div>`,
    actions: [
      { label: 'Cancel', variant: 'ghost' },
      { label: 'Activate recycle bin', variant: 'primary', value: true },
    ],
  });
  if (await handle.closed) activateRecycleBin(id);
}

// The file manager always browses as the active account — switch first.
async function activateRecycleBin(id) {
  const account = getAccount(id);
  if (!account) return;
  if (id !== store.get('activeId')) await setActiveAccount(id);
  const busy = toast.busy({ title: 'Activating the recycle bin…' });
  try {
    const setup = await setupRecycleBin(account.token);
    // Push recycleFolder into the store so the sidebar menu and the file
    // manager pick the bin up immediately. A failed refresh is not fatal —
    // the endpoint already returned the bin id and the next sync reconciles.
    const refreshed = await refreshActiveAccount({ force: true }).catch(() => null);
    busy.succeed({ title: 'Recycle bin activated' });
    const binId = refreshed?.recycleFolder ?? setup?.recycleFolder;
    if (binId) navigate(`/d/${binId}`);
  } catch (error) {
    if (error instanceof ApiError && error.apiStatus === 'error-notPremium') {
      // Stale record (e.g. the subscription lapsed on another device): re-sync
      // so the real tier is displayed, then present the premium gate.
      busy.dismiss();
      try { await refreshActiveAccount({ force: true }); } catch { /* syncError flagged already */ }
      showPremiumUpsell('The recycle bin');
      return;
    }
    busy.fail({
      title: error instanceof ApiError && error.kind === 'rateLimit'
        ? 'Too many attempts — please wait a minute and try again.'
        : 'Could not activate the recycle bin. Please try again.',
    });
  }
}

async function retrySync() {
  try {
    await toast.promise(refreshActiveAccount({ force: true }), {
      position: 'center',
      loading: { title: 'Refreshing the account…' },
      success: { title: 'Account data refreshed' },
      error: { title: 'HariFile servers are still unreachable', message: 'This is temporary and your data is safe — please try again in a few minutes.' },
    });
  } catch { /* toast.promise already displayed the failure */ }
}

async function retryConnection() {
  const row = $('#account-retry');
  if (row) {
    row.disabled = true;
    row.innerHTML = `
      <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30">
        ${icon('loader-circle', 'size-5 animate-spin')}
      </span>
      <span class="min-w-0 flex-1 ${HIDE_WHEN_COLLAPSED}">
        <span class="block truncate text-sm font-semibold text-white">Reconnecting…</span>
        <span class="block truncate text-xs text-slate-500">Contacting the HariFile API</span>
      </span>
    `;
    refreshIcons();
  }
  await initAccounts();
  renderAccountList(); // no-op when the boot already re-rendered through the store
}

async function confirmLogout(id) {
  const account = getAccount(id);
  if (!account) return;
  const name = accountDisplayName(account);
  const ok = await popup.confirm({
    title: `Log out of ${name}?`,
    message: isGuestAccount(account)
      ? 'This guest account only exists on this device. Unless you saved its API token, logging out loses access to it — and to all its files — forever.'
      : 'The account is removed from this device only. You can sign in again at any time with its API token or a login link.',
    confirmText: 'Log out',
    danger: true,
  });
  if (!ok) return;
  // Logging out the LAST account mints a fresh guest over the network —
  // show feedback while that round-trip runs. (logoutAccount never throws:
  // a failed guest minting flags the sidebar retry state instead.)
  const busy = listAccounts().length <= 1
    ? toast.busy({ title: `Logging out of ${name}…` })
    : null;
  await logoutAccount(id);
  if (busy) busy.succeed({ title: `Logged out of ${name}` });
  else toast.success(`Logged out of ${name}`);
}

function describeError(error, context) {
  if (error?.kind === 'invalid') {
    return context === 'token'
      ? 'This token is not valid. Double-check it and try again.'
      : 'The API rejected this request.';
  }
  if (error?.kind === 'rateLimit') return 'Too many attempts — please wait a minute and try again.';
  if (error?.kind === 'input') {
    if (error.apiStatus === 'error-email') return 'This email address looks invalid.';
    if (error.apiStatus === 'error-tokenFormat') return 'A token is exactly 32 letters and digits — paste the whole token.';
    return 'This value looks invalid.';
  }
  return 'Cannot reach the HariFile API. Check your connection and try again.';
}

/**
 * Exported so other surfaces (the /premium guest gate) can route users into
 * the same sign-in flow instead of duplicating it.
 */
export function openSignInPopup() {
  let handle;

  function setBusy(busy) {
    for (const el of handle.root.querySelectorAll('input, button')) el.disabled = busy;
  }

  async function run(button, task) {
    setBusy(true);
    const original = button?.innerHTML;
    if (button) {
      button.innerHTML = `${icon('loader-circle', 'size-4 animate-spin')} ${original ?? ''}`;
      refreshIcons();
    }
    try {
      await task();
    } finally {
      if (button && original != null) button.innerHTML = original;
      setBusy(false);
    }
  }

  function fieldError(input, errorEl, message) {
    if (message) {
      errorEl.textContent = message;
      errorEl.classList.remove('hidden');
      input.classList.add('border-red-500/60', 'ring-2', 'ring-red-500/20');
    } else {
      errorEl.classList.add('hidden');
      input.classList.remove('border-red-500/60', 'ring-2', 'ring-red-500/20');
    }
  }

  function emailFormHtml() {
    return `
      <form id="aa-email-form" class="flex flex-col gap-1.5" novalidate>
        <label for="aa-email" class="text-xs font-semibold text-slate-300">Email address</label>
        <input id="aa-email" data-autofocus type="email" class="input"
               placeholder="you@example.com" autocomplete="email" spellcheck="false" />
        <p id="aa-email-error" class="hidden text-xs font-medium text-red-400" role="alert"></p>
        <button id="aa-email-submit" type="submit" class="btn-primary mt-1.5 w-full">
          ${icon('mail', 'size-4')} Send sign-in link
        </button>
      </form>
    `;
  }

  function emailSentHtml(email) {
    return `
      <div class="flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3">
        <span class="mt-0.5 shrink-0 text-emerald-400">${icon('mail-check', 'size-4.5')}</span>
        <div class="min-w-0 text-xs leading-relaxed text-emerald-200">
          <p>
            Sign-in link sent to <span class="font-semibold">${escapeHtml(email)}</span>.
            Open it on this device to finish signing in. If it doesn't arrive within
            a minute, check the spam folder.
          </p>
          <button id="aa-email-reset" type="button"
                  class="mt-1.5 font-semibold text-emerald-300 underline decoration-emerald-500/50 underline-offset-2 transition-colors duration-150 hover:text-emerald-100">
            Use a different email
          </button>
        </div>
      </div>
    `;
  }

  function wireEmailForm(section) {
    section.querySelector('#aa-email-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      submitEmail();
    });
  }

  async function submitEmail() {
    const input = handle.body.querySelector('#aa-email');
    const errorEl = handle.body.querySelector('#aa-email-error');
    const button = handle.body.querySelector('#aa-email-submit');
    fieldError(input, errorEl, null);
    await run(button, async () => {
      try {
        const email = await requestLoginLink(input.value);
        const section = handle.body.querySelector('#aa-email-section');
        section.innerHTML = emailSentHtml(email);
        refreshIcons();
        const reset = section.querySelector('#aa-email-reset');
        reset.addEventListener('click', () => {
          section.innerHTML = emailFormHtml();
          refreshIcons();
          wireEmailForm(section);
          section.querySelector('#aa-email').focus();
        });
        reset.focus({ preventScroll: true });
      } catch (error) {
        fieldError(input, errorEl, describeError(error, 'email'));
        input.focus();
      }
    });
  }

  async function submitToken() {
    const input = handle.body.querySelector('#aa-token');
    const errorEl = handle.body.querySelector('#aa-token-error');
    const button = handle.body.querySelector('#aa-token-submit');
    fieldError(input, errorEl, null);
    await run(button, async () => {
      try {
        const account = await addAccountByToken(input.value);
        handle.close();
        toast.success(`Signed in as ${accountDisplayName(account)}`);
      } catch (error) {
        fieldError(input, errorEl, describeError(error, 'token'));
        input.focus();
      }
    });
  }

  async function submitGuest() {
    const button = handle.body.querySelector('#aa-guest-submit');
    await run(button, async () => {
      try {
        const account = await addGuestAccount();
        handle.close();
        toast.success(`New guest account created — ${accountDisplayName(account)} is now active`);
      } catch (error) {
        toast.error(describeError(error, 'guest'));
      }
    });
  }

  handle = popup.open({
    title: 'Sign in',
    size: 'sm',
    content: `
      <div class="flex flex-col gap-5">
        <p class="text-sm leading-relaxed text-slate-400">
          No password needed — enter your email address and we'll send you a secure
          sign-in link. New to HariFile? Your account is created automatically.
        </p>

        <div id="aa-email-section">
          ${emailFormHtml()}
        </div>

        <div>
          <button id="aa-advanced-toggle" type="button" aria-expanded="false" aria-controls="aa-advanced"
                  class="flex w-full items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors duration-150 hover:text-slate-300">
            <span id="aa-advanced-chevron" class="flex transition-transform duration-150">${icon('chevron-down', 'size-3.5')}</span>
            Advanced options
          </button>
          <div id="aa-advanced" class="mt-3 hidden flex-col gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
            <form id="aa-token-form" class="flex flex-col gap-1.5" novalidate>
              <label for="aa-token" class="text-xs font-semibold text-slate-300">API token</label>
              <div class="flex gap-2">
                <input id="aa-token" type="text" class="input min-w-0 flex-1 font-mono"
                       placeholder="xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" autocomplete="off" spellcheck="false" />
                <button id="aa-token-submit" type="submit" class="btn-secondary shrink-0">
                  ${icon('key-round', 'size-4')} Add
                </button>
              </div>
              <p id="aa-token-error" class="hidden text-xs font-medium text-red-400" role="alert"></p>
              <p class="text-[11px] leading-relaxed text-slate-500">
                Attach an account you already use with its API token.
              </p>
            </form>

            <div class="flex flex-col gap-1.5 border-t border-white/10 pt-3.5">
              <button id="aa-guest-submit" type="button" class="btn-secondary w-full">
                ${icon('sparkles', 'size-4')} Create a guest account
              </button>
              <p class="text-[11px] leading-relaxed text-slate-500">
                No email needed — fully anonymous, but expires after a period of inactivity.
              </p>
            </div>
          </div>
        </div>
      </div>
    `,
    onOpen(body) {
      wireEmailForm(body.querySelector('#aa-email-section'));
      body.querySelector('#aa-token-form').addEventListener('submit', (event) => {
        event.preventDefault();
        submitToken();
      });
      body.querySelector('#aa-guest-submit').addEventListener('click', submitGuest);

      const toggle = body.querySelector('#aa-advanced-toggle');
      const panel = body.querySelector('#aa-advanced');
      toggle.addEventListener('click', () => {
        const nowHidden = panel.classList.toggle('hidden'); // toggle() returns presence
        panel.classList.toggle('flex', !nowHidden);
        toggle.setAttribute('aria-expanded', String(!nowHidden));
        body.querySelector('#aa-advanced-chevron').classList.toggle('rotate-180', !nowHidden);
      });
    },
  });
}

export function initAccountArea() {
  renderAccountList();
  for (const key of ['accounts', 'activeId', 'status', 'syncError', 'order']) {
    store.subscribe(key, renderAccountList);
  }
  // Drag & drop reordering — lives on the persistent container, so it never
  // needs re-attaching when the rows re-render.
  const accountList = $('#account-list');
  if (accountList) {
    accountSortable = attachSortable(accountList, {
      itemSelector: '[data-account-id]',
      key: (el) => el.dataset.accountId,
      onReorder: (ids) => setAccountOrder(ids),
    });
  }
  $('#add-account')?.addEventListener('click', openSignInPopup);
}
