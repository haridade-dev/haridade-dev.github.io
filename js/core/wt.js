/**
 * Bridge to the generator global defined by /js/wt.obf.js. Stays async for
 * callers; throws if the script did not load, rather than sending a request
 * without its token.
 *
 * App-age gate: the secret baked into wt.obf.js is rotated server-side (see
 * gofileServer/adminTasks/tasks/rotateWtSecret.js) and retired secrets stop
 * being accepted — a tab old enough to still hold one would get its IP
 * instant-banned on its next content request. To make that impossible, this
 * bridge stops issuing tokens MAX_APP_AGE_MS after the page loaded and shows
 * a mandatory refresh popup instead. The check runs HERE, at signing time,
 * not on a timer: a setTimeout can fire late (background-tab throttling,
 * system sleep) and would let a stale request slip through first.
 *
 * Server-side contract: after each rotation, the previous secret must stay
 * accepted for strictly longer than MAX_APP_AGE_MS.
 */
import { popup } from '../ui/popup.js';

// 6 hours. RotateWtSecret's cleanup grace (currently 24h) must stay above this.
const MAX_APP_AGE_MS = 6 * 60 * 60 * 1000;

// Page-load timestamp, wall clock, captured by an inline <head> script in
// index.html (this module is lazy-loaded, so a module-level Date.now() would
// understate the app's age). NOT performance.timeOrigin: it is derived from the
// monotonic clock via a per-browser-process offset, and on mobile/macOS the
// monotonic clock stops during device sleep — timeOrigin then lands hours in
// the past even on a freshly loaded page, so Date.now() - timeOrigin tripped
// the gate on every reload. Both ends must come from the same clock.
const BOOT_TIME = Number.isFinite(globalThis.__gfBoot) ? globalThis.__gfBoot : Date.now();

// Age = wall-clock elapsed (counts sleep), floored by monotonic elapsed
// (performance.now(), page-relative) so moving the system clock backwards
// cannot keep a stale tab signing.
const appAge = () => Math.max(Date.now() - BOOT_TIME, performance.now());

let expiryPopup = null;

/**
 * Throws when the app is too old to sign requests safely, showing a mandatory
 * refresh popup. The thrown error carries code 'appExpired' so diagnostics
 * (debug page) can tell it apart from a missing/stripped wt.obf.js.
 */
function requireFreshApp() {
  if (appAge() <= MAX_APP_AGE_MS) return;

  if (!expiryPopup) {
    expiryPopup = popup.open({
      title: 'Please refresh HariFile',
      size: 'sm',
      dismissible: false,
      showClose: false,
      content:
        `<p class="text-sm leading-relaxed text-slate-400">` +
        `This page has been open for a long time and is running an outdated version of HariFile. ` +
        `Refresh the page to continue.` +
        `</p>`,
      actions: [
        {
          label: 'Refresh page',
          variant: 'primary',
          icon: 'refresh-cw',
          // Never close without reloading: if the reload fails (offline), the
          // popup stays up and the request remains blocked.
          closeOnClick: false,
          onClick: () => window.location.reload(),
        },
      ],
    });
    // SPA navigation closes all popups; allow the gate to reopen it on the
    // next blocked request.
    expiryPopup.closed.finally(() => { expiryPopup = null; });
  }

  const error = new Error('This page has been open too long — refresh the page to continue.');
  error.code = 'appExpired';
  throw error;
}

export async function generateWT(accountToken) {
  requireFreshApp();
  const generate = globalThis.generateWT;
  if (typeof generate !== 'function') {
    throw new Error('Website token generator unavailable (wt.obf.js not loaded)');
  }
  return generate(accountToken);
}
