/**
 * Local memory of child → parent relationships (keyed by content uuid),
 * powering the header "up" arrow on foreign folders: the API exposes
 * parentFolder to owners only, so shared content is remembered here instead.
 * Only relationships this browser actually traversed are recorded — every
 * listing load registers its children.
 *
 * Backed by sessionStorage so a refresh on a deep foreign folder keeps the
 * arrow; when storage is unavailable, the module-level Map keeps the
 * feature working in memory.
 *
 * Mutations do NOT invalidate this map: owners always get the authoritative
 * parentFolder from the API (it wins at render time), and a stale entry
 * only ever points at a former parent — it self-heals on the next traversal.
 */

const STORAGE_KEY = 'gofile.files.parents';
const MAX_ENTRIES = 500;

// Insertion order is recency order (oldest first) — Map and plain-object
// JSON both preserve it for non-integer-like keys such as uuids.
let map = null;

function ensureMap() {
  if (map) return map;
  map = new Map();
  try {
    const parsed = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
    if (parsed && typeof parsed === 'object') {
      for (const [childId, parentId] of Object.entries(parsed)) {
        if (typeof childId === 'string' && typeof parentId === 'string') map.set(childId, parentId);
      }
    }
  } catch { /* storage unavailable or corrupted -> start empty, memory-only */ }
  return map;
}

function persist() {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(map)));
  } catch { /* memory-only from here on */ }
}

// Non-string ids are ignored: an inaccessible file child carries no id.
export function rememberParents(childIds, parentId) {
  if (typeof parentId !== 'string' || !parentId || !Array.isArray(childIds)) return;
  const m = ensureMap();
  for (const childId of childIds) {
    if (typeof childId !== 'string' || !childId) continue;
    // Delete first so re-insertion moves the entry to the newest end.
    m.delete(childId);
    m.set(childId, parentId);
  }
  while (m.size > MAX_ENTRIES) m.delete(m.keys().next().value);
  persist();
}

export function knownParentOf(childId) {
  if (typeof childId !== 'string' || !childId) return null;
  return ensureMap().get(childId) ?? null;
}
