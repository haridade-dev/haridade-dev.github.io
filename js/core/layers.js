/**
 * Shared overlay layer stack: floating UI (popup, menu, drawer) pushes a
 * layer on open; Escape and browser Back close the TOPMOST layer only, and
 * layers get an increasing z-index in open order.
 *
 * Browser Back (mobile-first — the phone's back button is THE way to dismiss
 * an overlay): the first layer pushed also pushes a same-URL sentinel
 * history entry, so Back pops the sentinel instead of the page; the router
 * forwards every popstate to consumeBackForLayer(). When the last layer
 * closes any other way, the sentinel is consumed with history.back().
 */

// Above the persistent chrome (sidebar z-50, mobile overlay z-40, header z-30); toasts stay on top (z-90).
const BASE_Z = 60;

// Delays the sentinel consume so close→reopen churn (menu chains) reuses the
// same history entry instead of push/back oscillation.
const CONSUME_DELAY_MS = 150;

const stack = [];
let installed = false;

let sentinelUrl = null;
let consumeTimer = null;
// The popstate produced by OUR OWN history.back() consume — the router must
// swallow it (nothing changed visually).
let ignoreNextPopstate = false;

const currentUrl = () => location.pathname + location.search;

function armSentinel() {
  if (sentinelUrl !== null) return;
  sentinelUrl = currentUrl();
  try {
    history.pushState({ gofileLayer: true }, '');
  } catch {
    sentinelUrl = null;
  }
}

function releaseSentinel() {
  clearTimeout(consumeTimer);
  consumeTimer = setTimeout(() => {
    consumeTimer = null;
    if (stack.length > 0 || sentinelUrl === null) return;
    const url = sentinelUrl;
    sentinelUrl = null;
    // Only consume while still on the sentinel's URL. After a real (router)
    // navigation the sentinel is buried mid-stack and back() would bounce
    // somewhere unexpected — the buried entry is harmless: backing into it
    // later simply re-renders the folder URL it carries.
    if (currentUrl() === url) {
      ignoreNextPopstate = true;
      history.back?.(); // ?.: test stubs may not implement back()
      // Backstop: popstate normally clears the flag via consumeBackForLayer;
      // if none ever fires (stubbed/exotic), don't swallow a future real one.
      setTimeout(() => { ignoreNextPopstate = false; }, 400);
    }
  }, CONSUME_DELAY_MS);
}

export function consumeBackForLayer() {
  clearTimeout(consumeTimer); // a pop happened: any pending consume is moot
  consumeTimer = null;
  if (ignoreNextPopstate) {
    ignoreNextPopstate = false;
    return true;
  }
  if (sentinelUrl === null) return false;
  if (currentUrl() !== sentinelUrl) {
    // Real navigation — the route teardown closes the layers; just drop our claim.
    sentinelUrl = null;
    return false;
  }
  if (stack.length === 0) {
    sentinelUrl = null; // stray sentinel pop with nothing open — swallow it
    return true;
  }
  stack[stack.length - 1].onEscape?.();
  if (stack.length > 0) {
    // This pop consumed the sentinel but more layers remain: re-arm. (Two
    // hardware backs inside one JS tick can still slip one pop past us —
    // unavoidable with the History API, and benign: one extra back press.)
    try {
      history.pushState({ gofileLayer: true }, '');
    } catch { /* keep going without a sentinel */ }
  } else {
    sentinelUrl = null;
  }
  return true;
}

function install() {
  if (installed) return;
  installed = true;
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const top = stack[stack.length - 1];
    if (!top) return;
    event.preventDefault();
    top.onEscape?.();
  });
}

export function pushLayer(layer) {
  install();
  // A layer opening while a consume is pending reuses the live sentinel.
  clearTimeout(consumeTimer);
  consumeTimer = null;
  if (stack.length === 0) armSentinel();
  stack.push(layer);
  return layer;
}

export function removeLayer(layer) {
  const index = stack.indexOf(layer);
  if (index !== -1) stack.splice(index, 1);
  if (stack.length === 0) releaseSentinel();
}

export function layerZ(layer) {
  const index = stack.indexOf(layer);
  return BASE_Z + (index === -1 ? stack.length : index);
}

export function isTopLayer(layer) {
  return stack[stack.length - 1] === layer;
}

export function layerCount() {
  return stack.length;
}
