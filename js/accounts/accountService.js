/**
 * Account workflows: boot, add, switch, log out, background sync.
 *
 * Boot first runs the one-time legacy-frontend import (legacyMigration.js),
 * before any guest minting. Boot is non-blocking — an unreachable API
 * degrades the account area instead of locking the app: cached accounts
 * render instantly, and a guest is minted
 * when none is stored. Only the ACTIVE account is revalidated at boot; the
 * others refresh lazily when switched to (SYNC_STALE_MS).
 *
 * Failure policy: a rejected token drops the account (re-pick / re-mint);
 * anything else keeps the cached record and flags syncError so the UI can
 * show a retry state.
 */
import { ApiError, api } from '../services/api.js';
import { accountCookieDomain } from '../core/config.js';
import {
  store,
  loadPersisted,
  upsertAccount,
  removeAccountById,
  getAccount,
  getActiveAccount,
  listAccounts,
} from './accountStore.js';
import { migrateLegacyAccounts } from './legacyMigration.js';
import { applyLocalOverride } from './localOverride.js';

const SYNC_STALE_MS = 60_000;

let resolveReady;
/** Resolves once the boot sequence has settled (successfully or not). */
export const accountsReady = new Promise((resolve) => {
  resolveReady = resolve;
});

/**
 * Mirrors the ACTIVE account into the session cookie on the parent domain
 * so subdomains see it.
 */
function syncAccountCookie() {
  const account = getActiveAccount();
  const domain = accountCookieDomain();
  const secure = location.protocol === 'https:' ? 'Secure;' : '';
  if (account) {
    document.cookie = `accountToken=${account.token};path=/;${domain}SameSite=Lax;${secure}`;
  } else {
    document.cookie = `accountToken=;path=/;${domain}SameSite=Lax;${secure}max-age=0`;
  }
}

async function createGuestInternal() {
  // POST /accounts returns only the token — the full record needs a second call.
  const created = await api.createGuestAccount();
  const data = await api.getAccount(created.token);
  return upsertAccount(data.id, data);
}

function activate(id) {
  store.set('activeId', id);
  store.set('syncError', null);
  syncAccountCookie();
}

async function ensureActiveAccount() {
  if (getActiveAccount()) {
    syncAccountCookie();
    return;
  }
  const [first] = listAccounts();
  if (first) {
    activate(first.id);
    return;
  }
  try {
    const guest = await createGuestInternal();
    activate(guest.id);
    store.set('status', 'ready');
  } catch (error) {
    // No account at all + API down: keep the app usable, the UI shows a retry state.
    console.error('[accounts] guest account creation failed:', error);
    store.set('status', 'error');
    store.set('syncError', { kind: error.kind ?? 'transient' });
    syncAccountCookie();
  }
}

async function dropInvalidAccount(id) {
  console.warn(`[accounts] dropping account ${id}: token rejected by the API`);
  removeAccountById(id);
  await ensureActiveAccount();
}

/**
 * Sync one account from the API. Resolves with the record, or null when the
 * account was dropped as invalid. Rethrows transient errors (callers surface
 * them or .catch(() => {})). With `raw: true` (implies force) it resolves
 * with the RAW API payload — the volatile request metadata the store strips
 * (accountStore VOLATILE_FIELDS) — the store is still updated either way.
 */
async function refreshAccountNow(id, { force = false, raw = false } = {}) {
  const existing = getAccount(id);
  if (!existing) return null;
  if (!force && !raw && Date.now() - (existing.syncedAt ?? 0) < SYNC_STALE_MS) return existing;

  try {
    const data = applyLocalOverride(await api.getAccount(existing.token));
    const record = upsertAccount(id, data);
    if (store.get('activeId') === id) store.set('syncError', null);
    return raw ? data : record;
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'invalid') {
      await dropInvalidAccount(id);
      return null;
    }
    if (store.get('activeId') === id) {
      store.set('syncError', { kind: error.kind ?? 'transient' });
    }
    throw error;
  }
}

export async function initAccounts() {
  try {
    loadPersisted();
    await migrateLegacyAccounts();

    if (listAccounts().length === 0) {
      await ensureActiveAccount();
      return;
    }

    store.set('status', 'ready');
    syncAccountCookie();
    const active = getActiveAccount();
    if (active) await refreshAccountNow(active.id, { force: true });
  } catch (error) {
    // Boot failure is never fatal; refreshAccountNow already flagged syncError.
    console.error('[accounts] boot sync failed:', error);
  } finally {
    resolveReady();
  }
}

/**
 * Attach a token's account to this device and make it active (known tokens
 * re-sync). Throws ApiError: 'input' for malformed, 'invalid' for rejected.
 */
export async function addAccountByToken(token) {
  await accountsReady;
  token = String(token ?? '').trim();
  if (!/^[A-Za-z0-9]{32}$/.test(token)) {
    throw new ApiError('Malformed API token', { kind: 'input', apiStatus: 'error-tokenFormat' });
  }
  const data = await api.getAccount(token);
  const record = upsertAccount(data.id, data);
  activate(record.id);
  return record;
}

export async function addGuestAccount() {
  await accountsReady;
  const guest = await createGuestInternal();
  activate(guest.id);
  return guest;
}

export async function requestLoginLink(email) {
  await accountsReady;
  email = String(email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError('Invalid email address', { kind: 'input', apiStatus: 'error-email' });
  }
  await api.sendLoginLink(email);
  return email;
}

export async function setActiveAccount(id) {
  await accountsReady;
  const account = getAccount(id);
  if (!account || id === store.get('activeId')) return account;
  activate(id);
  refreshAccountNow(id).catch(() => {}); // failures only flag syncError
  return account;
}

/**
 * Remove an account from this device — the server-side account is NOT
 * deleted. When the last one goes away, a fresh guest is minted.
 */
export async function logoutAccount(id) {
  await accountsReady;
  if (!getAccount(id)) return;
  removeAccountById(id); // the store re-picks activeId itself when needed
  store.set('syncError', null);
  await ensureActiveAccount();
}

export async function refreshActiveAccount({ force = false } = {}) {
  await accountsReady;
  const active = getActiveAccount();
  if (!active) return null;
  return refreshAccountNow(active.id, { force });
}

/**
 * Force-refresh and resolve with the RAW API payload (ipTraffic included) —
 * the profile page reads the per-IP traffic the store strips. Failure policy
 * is refreshActiveAccount's: invalid → null, transient → syncError + rethrow.
 */
export async function refreshActiveAccountRaw() {
  await accountsReady;
  const active = getActiveAccount();
  if (!active) return null;
  return refreshAccountNow(active.id, { force: true, raw: true });
}
