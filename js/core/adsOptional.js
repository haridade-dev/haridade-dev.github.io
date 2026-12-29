/**
 * Optional loader for core/ads.js — the ONLY ads entry point the app imports.
 *
 * ads.js is statically imported NOWHERE on purpose: an ad blocker (or the
 * prerender service's resource blocking) may prevent the file from loading,
 * and the app must boot and work regardless — ads are a progressive
 * enhancement, never part of the critical module graph. A failed load
 * resolves to null and every call below becomes a no-op.
 *
 * Bonus: the dynamic import also means ads.js is only fetched when a page
 * actually considers showing an ad, not on every boot.
 */
let loadPromise = null;

function loadAds() {
  loadPromise ??= import('./ads.js').catch(() => null);
  return loadPromise;
}

export function maybeShowAds(args) {
  loadAds().then((ads) => ads?.maybeShowAds(args));
}

export function hideAds() {
  // If the module was never loaded, no ad was ever injected — nothing to hide.
  if (!loadPromise) return;
  loadPromise.then((ads) => ads?.hideAds());
}
