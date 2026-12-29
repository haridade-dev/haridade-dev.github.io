/**
 * Account state — the single source of truth for HariFile accounts in the app.
 *
 * Records are keyed by account id, never by email (guest accounts get
 * synthetic emails). The explicit `order` array is user-definable and also
 * decides which account takes over when the active one goes away.
 * Presentation is derived on the fly in accounts/identity.js — never stored.
 */
import { Store } from '../core/store.js';
import { applyLocalOverride } from './localOverride.js';

const STORAGE_KEY = 'gofile.accounts';
const STORAGE_VERSION = 1;

// Fields the API returns but that are volatile request metadata — never kept.
const VOLATILE_FIELDS = ['ipTraffic', 'ipinfo'];

export const store = new Store({
  status: 'boot', // 'boot' | 'ready' | 'error' ('error' = no usable account at all)
  accounts: {},
  order: [], // display order (sidebar top -> bottom)
  activeId: null,
  syncError: null, // last background sync failure of the active account
});

function persist() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: STORAGE_VERSION,
        activeId: store.get('activeId'),
        order: store.get('order'),
        accounts: store.get('accounts'),
      })
    );
  } catch (error) {
    // Storage errors must not break the session — the accounts just won't survive a reload.
    console.error('[accounts] could not persist to localStorage:', error);
  }
}

store.subscribe('accounts', persist);
store.subscribe('activeId', persist);
store.subscribe('order', persist);

export function loadPersisted() {
  let parsed = null;
  try {
    parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    parsed = null;
  }

  const accounts = {};
  if (parsed?.version === STORAGE_VERSION && parsed.accounts && typeof parsed.accounts === 'object') {
    for (const [id, record] of Object.entries(parsed.accounts)) {
      // A record is useless without its credentials.
      if (record && typeof record.token === 'string' && typeof record.email === 'string') {
        accounts[id] = applyLocalOverride(record);
      }
    }
  }

  // Accounts missing from the persisted order are appended — this is also
  // how pre-order data migrates: the old key order becomes the display order.
  const order = [];
  if (Array.isArray(parsed?.order)) {
    for (const id of parsed.order) {
      if (typeof id === 'string' && accounts[id] && !order.includes(id)) order.push(id);
    }
  }
  for (const id of Object.keys(accounts)) {
    if (!order.includes(id)) order.push(id);
  }

  store.set('accounts', accounts);
  store.set('order', order);
  const activeId =
    typeof parsed?.activeId === 'string' && accounts[parsed.activeId]
      ? parsed.activeId
      : (order[0] ?? null);
  store.set('activeId', activeId);
}

export function getAccount(id) {
  return store.get('accounts')[id] ?? null;
}

export function getActiveAccount() {
  const activeId = store.get('activeId');
  return activeId ? getAccount(activeId) : null;
}

/** Account ids in display order; missing accounts are appended defensively. */
export function listAccountIds() {
  const accounts = store.get('accounts');
  const ids = store.get('order').filter((id) => accounts[id]);
  for (const id of Object.keys(accounts)) {
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

export function listAccounts() {
  const accounts = store.get('accounts');
  return listAccountIds().map((id) => accounts[id]);
}

// Mutations must be immutable: the Store skips same-ref sets.

export function upsertAccount(id, data) {
  const accounts = store.get('accounts');
  const existing = accounts[id];
  const now = Date.now();

  const clean = { ...applyLocalOverride(data) };
  for (const field of VOLATILE_FIELDS) delete clean[field];

  const record = {
    ...clean,
    id, // the key wins, always
    addedAt: existing?.addedAt ?? now,
    syncedAt: now,
  };
  store.set('accounts', { ...accounts, [id]: record });
  // New accounts land at the bottom of the list; existing ones keep their spot.
  if (!store.get('order').includes(id)) {
    store.set('order', [...store.get('order'), id]);
  }
  return record;
}

/** Remove an account locally — the first remaining takes over as active
 *  (the service decides what to do when none remain). */
export function removeAccountById(id) {
  const accounts = { ...store.get('accounts') };
  if (!(id in accounts)) return;
  delete accounts[id];
  store.set('accounts', accounts);
  const order = store.get('order').filter((entry) => entry !== id);
  store.set('order', order);
  if (store.get('activeId') === id) {
    store.set('activeId', order[0] ?? Object.keys(accounts)[0] ?? null);
  }
}

/** Set the display order. Unknown ids are dropped, missing accounts appended —
 *  the order always covers every account. */
export function setAccountOrder(ids) {
  const accounts = store.get('accounts');
  const next = [];
  for (const id of ids ?? []) {
    if (typeof id === 'string' && accounts[id] && !next.includes(id)) next.push(id);
  }
  for (const id of Object.keys(accounts)) {
    if (!next.includes(id)) next.push(id);
  }
  const current = store.get('order');
  if (current.length === next.length && current.every((id, index) => id === next[index])) return;
  store.set('order', next);
}

export function moveAccount(id, toIndex) {
  const order = [...store.get('order')];
  const from = order.indexOf(id);
  if (from === -1) return;
  const to = Math.max(0, Math.min(order.length - 1, toIndex));
  if (to === from) return;
  order.splice(from, 1);
  order.splice(to, 0, id);
  store.set('order', order);
}
