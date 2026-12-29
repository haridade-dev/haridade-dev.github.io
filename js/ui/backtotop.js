/**
 * Back-to-top FAB, appended to <body> (not the route outlet) so it survives
 * the owner page's re-renders; destroy() releases it. Shows only past ~1.5
 * viewport heights (floored at 600px) so short pages never trigger it, and
 * sits at z-30 — above page content, below overlays (layer stack starts at
 * 60) and toasts (z-90). Click also moves focus to `focusTarget` so keyboard
 * users aren't stranded when the button fades out mid-glide.
 */
import { icon, refreshIcons } from '../core/dom.js';

const SHOW_AFTER_VIEWPORTS = 1.5;
const MIN_SCROLL_Y = 600;

export function attachBackToTop({ focusTarget = '#page' } = {}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', 'Back to top');
  button.title = 'Back to top';
  button.innerHTML = icon('arrow-up', 'size-5');
  // The `back-to-top-fab` hook class lets the upload tray's CSS shift the
  // button while the tray owns the bottom-right corner.
  button.className = [
    'back-to-top-fab fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-[max(1.25rem,env(safe-area-inset-right))] z-30',
    'flex size-11 items-center justify-center rounded-full',
    'border border-white/10 bg-surface-overlay text-slate-300 shadow-lg shadow-black/30',
    'transition-colors duration-200 hover:bg-surface-overlay hover:text-white',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400',
  ].join(' ');
  document.body.appendChild(button);
  refreshIcons();

  let visible = null; // null = never synced, forces the first class application

  const sync = () => {
    const threshold = Math.max(MIN_SCROLL_Y, window.innerHeight * SHOW_AFTER_VIEWPORTS);
    const show = window.scrollY > threshold;
    if (show === visible) return;
    visible = show;
    button.classList.toggle('opacity-0', !show);
    button.classList.toggle('pointer-events-none', !show);
    button.setAttribute('aria-hidden', String(!show));
    button.tabIndex = show ? 0 : -1;
  };

  const onClick = () => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    // The button fades out as soon as the glide passes the threshold: move
    // focus to the main region now so keyboard users keep a sane tab position.
    document.querySelector(focusTarget)?.focus({ preventScroll: true });
  };

  window.addEventListener('scroll', sync, { passive: true });
  window.addEventListener('resize', sync, { passive: true });
  button.addEventListener('click', onClick);
  sync(); // initial state (browser scroll restoration on reload) — no flash

  return {
    destroy() {
      window.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      button.remove();
    },
  };
}
