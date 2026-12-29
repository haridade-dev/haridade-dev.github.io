/**
 * Central head-metadata manager: title, description/robots, Open Graph,
 * Twitter cards, the canonical link and bot/crawler hints.
 *
 * The static shell carries the DEFAULT set (what plain HTTP fetches see);
 * the router calls applyRouteMeta() on EVERY navigation — state resets to
 * the shell defaults first, then the route's fields apply, so nothing leaks
 * between pages. Async content (the file manager) refines afterwards with
 * patchMeta(), which MERGES: a /d/ route's `noindex` survives the folder's
 * title/description patch.
 *
 * The page-done signal (the shell defines it `false` inline); the
 * status-code metas carry the REAL HTTP status for bot responses. A missed
 * flag degrades to slow, never to broken.
 */
import { PROD_ORIGIN } from './config.js';

const readMeta = (selector) => document.head.querySelector(selector)?.getAttribute('content') ?? null;

// Captured once from the static shell at module load — module scripts run
// after the document is parsed, so the head is ready to read here.
const defaults = {
  title: document.title,
  description: readMeta('meta[name="description"]'),
  robots: readMeta('meta[name="robots"]'),
  ogTitle: readMeta('meta[property="og:title"]'),
  ogDescription: readMeta('meta[property="og:description"]'),
  twitterTitle: readMeta('meta[name="twitter:title"]'),
  twitterDescription: readMeta('meta[name="twitter:description"]'),
  canonical: document.head.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null,
};

function setMeta(selector, attrs, content) {
  let el = document.head.querySelector(selector);
  if (content == null) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

const nameMeta = (name, content) => setMeta(`meta[name="${name}"]`, { name }, content);
const propMeta = (property, content) => setMeta(`meta[property="${property}"]`, { property }, content);

function setCanonical(href) {
  let el = document.head.querySelector('link[rel="canonical"]');
  if (href == null) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

/** Title + description + their OG/Twitter mirrors (they always move together). */
function setSummary(title, description) {
  if (title != null) {
    document.title = title;
    propMeta('og:title', title);
    nameMeta('twitter:title', title);
  }
  if (description != null) {
    nameMeta('description', description);
    propMeta('og:description', description);
    nameMeta('twitter:description', description);
  }
}

// Images follow the serving host so any deployment is self-contained;
// canonical stays on PROD_ORIGIN (non-prod must never claim canonicity).
const OG_IMAGE_PATH = '/assets/img/logo-small-og.png';

function setUrls(path) {
  propMeta('og:url', location.origin + path);
  propMeta('og:image', location.origin + OG_IMAGE_PATH);
  nameMeta('twitter:image', location.origin + OG_IMAGE_PATH);
  setCanonical(PROD_ORIGIN + path);
}

/** `path` is the pathname without query — canonical URLs never carry one. */
export function applyRouteMeta(route, path) {
  const title = route.absoluteTitle ?? (route.title ? `${route.title} · HariFile` : 'HariFile');
  setSummary(title, route.description ?? defaults.description);
  nameMeta('robots', route.robots ?? defaults.robots);
  setUrls(path);
  nameMeta('prerender-status-code', route.prerenderStatus != null ? String(route.prerenderStatus) : null);
}

/**
 * Merge over the current state — for content arriving after the route
 * committed. Fields left undefined keep their current value (robots notably
 * stays at the route's setting); `path` refreshes og:url/canonical after an
 * in-place URL canonicalization.
 */
export function patchMeta({ title, description, path, prerenderStatus } = {}) {
  if (title != null) setSummary(`${title} · HariFile`, null);
  if (description != null) setSummary(null, description);
  if (path != null) setUrls(path);
  if (prerenderStatus !== undefined) {
    nameMeta('prerender-status-code', prerenderStatus == null ? null : String(prerenderStatus));
  }
}

/**
 * Idempotent. Called by the router after the first commit of every route
 * except `deferPrerenderReady` ones, which mark themselves once their async
 * content has settled (ready, gate or error).
 */
export function markPrerenderReady() {
  if (window.prerenderReady !== true) window.prerenderReady = true;
}
