/**
 * One-time import of accounts left behind by the legacy frontend.
 *
 * The legacy app kept its accounts in localStorage under `appdataAccount`
 * (keyed by email, each record carrying `token` + a `clientActive` flag) and
 * mirrored the active token into the `accountToken` cookie. Every token found
 * is revalidated against the API — a rejected or malformed token is dropped,
 * exactly like a failed login — and the legacy active account ends up active.
 *
 * Runs at boot until fully resolved: a marker key ends it, so transient API
 * failures retry on the next visit instead of losing accounts (upserts dedupe
 * by account id). The legacy key is KEPT on purpose: a rollback to the legacy
 * frontend — or a gradual rollout where a visitor hits both — still finds its
 * accounts there. Delete this module once the legacy frontend is gone for good.
 */
import { ApiError, api } from '../services/api.js';
import { store, upsertAccount, listAccounts } from './accountStore.js';

const LEGACY_STORAGE_KEY = 'appdataAccount';
const MIGRATED_STORAGE_KEY = 'gofile.legacyMigrated';
const TOKEN_RE = /^[A-Za-z0-9]{32}$/;
// Defensive cap: a tampered store must not fire unlimited API calls.
const MAX_TOKENS = 10;

function safeGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage blocked
  }
}

function markMigrated() {
  try {
    localStorage.setItem(MIGRATED_STORAGE_KEY, '1');
  } catch { /* storage blocked: migration retries next visit, upserts dedupe */ }
}

/** Tokens from the legacy store + which one was active. null when absent. */
function readLegacyTokens() {
  const raw = safeGet(LEGACY_STORAGE_KEY);
  if (raw == null) return null;
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch { /* corrupted -> nothing usable below */ }
  const tokens = [];
  let activeToken = null;
  if (parsed && typeof parsed === 'object') {
    for (const record of Object.values(parsed)) {
      const token = record?.token;
      if (typeof token === 'string' && TOKEN_RE.test(token) && !tokens.includes(token)) {
        tokens.push(token);
        if (record.clientActive === true) activeToken = token;
      }
    }
  }
  return { tokens: tokens.slice(0, MAX_TOKENS), activeToken };
}

/** The last active token mirrored into the session cookie, when it survives. */
function readCookieToken() {
  const match = document.cookie.match(/(?:^|;\s*)accountToken=([A-Za-z0-9]{32})(?=;|$)/);
  return match ? match[1] : null;
}

/**
 * Import whatever the legacy frontend left behind. Must run inside
 * initAccounts, before the guest-minting branch — it writes the store
 * directly because the public addAccountByToken waits on accountsReady and
 * would deadlock here.
 */
export async function migrateLegacyAccounts() {
  if (safeGet(MIGRATED_STORAGE_KEY)) return;

  const legacy = readLegacyTokens();
  let tokens = legacy?.tokens ?? [];
  let activeToken = legacy?.activeToken ?? null;

  if (tokens.length === 0) {
    // A present-but-unusable legacy key, or a device that already has
    // accounts (the cookie then is our own, synced at the last activation):
    // resolved, don't retry.
    if (legacy || listAccounts().length > 0) {
      markMigrated();
      return;
    }
    // Fallback: storage was wiped but the cookie survived — recover the last
    // active account. Best-effort: the boot overwrites the cookie afterwards.
    const cookieToken = readCookieToken();
    if (!cookieToken) {
      markMigrated(); // never was anything to migrate
      return;
    }
    tokens = [cookieToken];
    activeToken = cookieToken;
  }

  let hadTransient = false;
  let activeId = null;
  let firstImportedId = null;
  for (const token of tokens) {
    try {
      const data = await api.getAccount(token);
      const record = upsertAccount(data.id, data);
      firstImportedId ??= record.id;
      if (token === activeToken) activeId = record.id;
    } catch (error) {
      if (!(error instanceof ApiError) || (error.kind !== 'invalid' && error.kind !== 'input')) {
        hadTransient = true; // API down/offline: retry on the next visit
      }
    }
  }

  if (!hadTransient) markMigrated();

  if (activeId) {
    store.set('activeId', activeId);
  } else if (!store.get('activeId') && firstImportedId) {
    store.set('activeId', firstImportedId);
  }
}
