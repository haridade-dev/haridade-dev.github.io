/**
 * Upload proxy — the per-device region pinning preference.
 *
 * By default uploads go through UPLOAD_URL (core/config.js); My Profile →
 * Preferences lets the user pin a region instead (UPLOAD_REGIONS). The
 * preference is per DEVICE (localStorage), not per account: it applies to
 * every upload job started from this browser, whatever account it belongs to.
 *
 * Security: the stored value is an ID mapped through the UPLOAD_REGIONS
 * allowlist, never interpolated into a URL — a crafted value can never
 * redirect uploads (or the token sent with them) to another host.
 */
import { UPLOAD_URL } from '../core/config.js';

const STORAGE_KEY = 'gofile.uploads.proxy';
/**
 * An earlier storage key, adopted once on first read.
 */
const LEGACY_STORAGE_KEY = 'fileManagerUploadProxy';

/** The unpinned choice (the closest region is selected automatically). */
export const UPLOAD_PROXY_AUTO = 'auto';

/**
 * The pinnable regions, in menu order — shared by the profile select, the
 * upload tray chip, the quick-share modal and the /api page's
 * regional-endpoints list (single source of truth).
 */
export const UPLOAD_REGIONS = [
  { id: 'eu-par', host: 'upload-eu-par.gofile.io', label: 'Europe (Paris)' },
  { id: 'na-phx', host: 'upload-na-phx.gofile.io', label: 'North America (Phoenix)' },
  { id: 'na-nyc', host: 'upload-na-nyc.gofile.io', label: 'North America (New York City)' },
  { id: 'ap-sgp', host: 'upload-ap-sgp.gofile.io', label: 'Asia Pacific (Singapore)' },
  { id: 'ap-hkg', host: 'upload-ap-hkg.gofile.io', label: 'Asia Pacific (Hong Kong)' },
  { id: 'ap-tyo', host: 'upload-ap-tyo.gofile.io', label: 'Asia Pacific (Tokyo)' },
  { id: 'ap-syd', host: 'upload-ap-syd.gofile.io', label: 'Asia Pacific (Sydney)' },
  { id: 'sa-sao', host: 'upload-sa-sao.gofile.io', label: 'South America (São Paulo)' },
];

export function regionById(id) {
  return UPLOAD_REGIONS.find((region) => region.id === id) ?? null;
}

function safeGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage blocked (private mode…): the preference just doesn't persist
  }
}

/**
 * The pinned region id, or UPLOAD_PROXY_AUTO. A corrupted/unknown stored
 * value resets to automatic (and is dropped from storage) instead of
 * propagating anywhere near a URL.
 */
export function getUploadProxy() {
  let value = safeGet(STORAGE_KEY);
  if (value == null) {
    // One-time adoption of the previously stored choice.
    const legacy = safeGet(LEGACY_STORAGE_KEY);
    if (legacy != null) {
      try {
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      } catch { /* storage blocked */ }
      const adopted = legacy === 'upload' ? UPLOAD_PROXY_AUTO : legacy.replace(/^upload-/, '');
      if (adopted !== UPLOAD_PROXY_AUTO && regionById(adopted)) {
        setUploadProxy(adopted);
        value = adopted;
      }
    }
  }
  if (value == null || value === UPLOAD_PROXY_AUTO) return UPLOAD_PROXY_AUTO;
  if (regionById(value)) return value;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch { /* storage blocked */ }
  return UPLOAD_PROXY_AUTO;
}

/** Persist the choice. 'auto' clears the key — absence IS automatic. */
export function setUploadProxy(id) {
  if (id !== UPLOAD_PROXY_AUTO && !regionById(id)) return;
  try {
    if (id === UPLOAD_PROXY_AUTO) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, id);
  } catch { /* storage full/blocked: the preference stays unset */ }
}

/**
 * The upload endpoint for new jobs. A pinned region wins on EVERY host (so
 * the feature is testable from non-production hosts); the automatic choice
 * follows the environment (UPLOAD_URL).
 */
export function resolveUploadUrl(proxyId = getUploadProxy()) {
  const region = regionById(proxyId);
  return region ? `https://${region.host}/uploadfile` : UPLOAD_URL;
}

export function pinnedUploadRegion() {
  return regionById(getUploadProxy());
}
