/**
 * Display preferences — single source for both the manager's Display menu
 * and My Profile -> Preferences. Only one editor is mounted at a time and
 * the manager reads these at construction, so no live-sync channel is
 * needed. Values are validated on read; unknown ones fall back to defaults.
 */

const THUMBS_STORAGE_KEY = 'gofile.files.thumbnails';
const THUMB_SIZE_STORAGE_KEY = 'gofile.files.thumbnailSize';

/** Thumbnail size id -> label (the manager's Display submenu order). */
export const THUMBNAIL_SIZES = { small: 'Small', medium: 'Medium', large: 'Large' };
const DEFAULT_THUMBNAIL_SIZE = 'large';

const PAGE_SIZE_STORAGE_KEY = 'gofile.files.pageSize';

/**
 * Items per page in the file manager. Above the default is Premium only (a
 * bigger page costs the API proportionally more per request). The stored
 * value is the user's CHOICE; getEffectivePageSize() is what to request — a
 * non-premium account (expired Premium, switch to a guest account...) falls
 * back to the default without losing the stored choice.
 */
export const PAGE_SIZES = [100, 250, 500, 1000];
export const DEFAULT_PAGE_SIZE = 100;
export const isPremiumPageSize = (size) => size > DEFAULT_PAGE_SIZE;

function safeGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage blocked (private mode…): prefs just don't persist
  }
}

function safeSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch { /* storage full/blocked */ }
}

export function getShowThumbnails() {
  return safeGet(THUMBS_STORAGE_KEY) !== '0';
}

export function setShowThumbnails(show) {
  safeSet(THUMBS_STORAGE_KEY, show ? '1' : '0');
}

export function getThumbnailSize() {
  const value = safeGet(THUMB_SIZE_STORAGE_KEY);
  return value && value in THUMBNAIL_SIZES ? value : DEFAULT_THUMBNAIL_SIZE;
}

export function setThumbnailSize(size) {
  if (!(size in THUMBNAIL_SIZES)) return;
  safeSet(THUMB_SIZE_STORAGE_KEY, size);
}

export function getPageSize() {
  const value = Number.parseInt(safeGet(PAGE_SIZE_STORAGE_KEY), 10);
  return PAGE_SIZES.includes(value) ? value : DEFAULT_PAGE_SIZE;
}

export function setPageSize(size) {
  if (!PAGE_SIZES.includes(size)) return;
  safeSet(PAGE_SIZE_STORAGE_KEY, String(size));
}

/** The page size to actually request for this account (premium gate). */
export function getEffectivePageSize(account) {
  const size = getPageSize();
  return isPremiumPageSize(size) && account?.tier !== 'premium' ? DEFAULT_PAGE_SIZE : size;
}
