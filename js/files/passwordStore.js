const PREFIX = 'password|';
const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 500;

const memory = new Map();

function storage() {
  try {
    const s = window.localStorage;
    const probe = '__gofile_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

function readRaw(key) {
  const s = storage();
  const raw = s ? s.getItem(key) : memory.get(key) ?? null;
  if (!raw) return null;
  try {
    const entry = JSON.parse(raw);
    if (entry && typeof entry.h === 'string' && typeof entry.t === 'number') return entry;
  } catch {}
  removeRaw(key);
  return null;
}

function writeRaw(key, entry) {
  const value = JSON.stringify(entry);
  const s = storage();
  if (!s) { memory.set(key, value); return; }
  try {
    s.setItem(key, value);
  } catch {
    prune(true);
    try { s.setItem(key, value); } catch { memory.set(key, value); }
  }
}

function removeRaw(key) {
  memory.delete(key);
  try { window.localStorage.removeItem(key); } catch {}
}

function allEntries() {
  const out = [];
  const s = storage();
  if (s) {
    for (let i = 0; i < s.length; i++) {
      const key = s.key(i);
      if (key && key.startsWith(PREFIX)) out.push(key);
    }
  } else {
    for (const key of memory.keys()) if (key.startsWith(PREFIX)) out.push(key);
  }
  return out;
}

function prune(aggressive = false) {
  const now = Date.now();
  const live = [];
  for (const key of allEntries()) {
    const entry = readRaw(key);
    if (!entry) continue;
    if (now - entry.t > TTL_MS) removeRaw(key);
    else live.push([key, entry.t]);
  }
  const cap = aggressive ? Math.floor(MAX_ENTRIES / 2) : MAX_ENTRIES;
  if (live.length > cap) {
    live.sort((a, b) => a[1] - b[1]);
    for (const [key] of live.slice(0, live.length - cap)) removeRaw(key);
  }
}

function migrateLegacy(id) {
  try {
    const legacy = sessionStorage.getItem(PREFIX + id);
    if (legacy === null) return null;
    sessionStorage.removeItem(PREFIX + id);
    if (!legacy) return null;
    writeRaw(PREFIX + id, { h: legacy, t: Date.now() });
    return legacy;
  } catch {
    return null;
  }
}

export function getFolderPassword(id) {
  if (typeof id !== 'string' || !id) return undefined;
  const entry = readRaw(PREFIX + id);
  if (entry) {
    if (Date.now() - entry.t > TTL_MS) {
      removeRaw(PREFIX + id);
      return undefined;
    }
    return entry.h;
  }
  return migrateLegacy(id) ?? undefined;
}

export function rememberFolderPassword(ids, hash) {
  if (typeof hash !== 'string' || !hash) return;
  const t = Date.now();
  for (const id of new Set(ids)) {
    if (typeof id === 'string' && id) writeRaw(PREFIX + id, { h: hash, t });
  }
  prune();
}

export function forgetFolderPassword(ids) {
  for (const id of new Set(ids)) {
    if (typeof id !== 'string' || !id) continue;
    removeRaw(PREFIX + id);
    try { sessionStorage.removeItem(PREFIX + id); } catch {}
  }
}
