/**
 * Listing cache for GET /contents/:id payloads — module-level, so it is
 * shared across file-manager mounts and reachable from the upload service.
 * Keyed by token + folder + query; short TTL, small LRU-ish cap. Serves
 * Back/Forward and quick revisits without refetching.
 *
 * One hard rule: every mutation of a folder's listing must invalidate the
 * cache no matter where it ran — the upload service invalidates directly,
 * because uploads mutate folders while no manager may be mounted.
 */

const CACHE_TTL_MS = 20_000;
const CACHE_MAX = 12;
const listingCache = new Map();

export function readListingCache(key) {
  const entry = listingCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > CACHE_TTL_MS) {
    listingCache.delete(key);
    return null;
  }
  return entry;
}

export function writeListingCache(key, value) {
  if (listingCache.size >= CACHE_MAX) listingCache.delete(listingCache.keys().next().value);
  listingCache.set(key, { at: Date.now(), ...value });
}

export function invalidateListingCache() {
  listingCache.clear();
}
