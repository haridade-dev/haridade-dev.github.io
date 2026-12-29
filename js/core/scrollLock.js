/**
 * Refcounted so several overlays can freeze the page at once (e.g. a popup
 * over the mobile drawer); the page unlocks only when the last caller
 * releases. Body padding compensates the scrollbar width so the layout does
 * not shift when the scrollbar disappears.
 */

let locks = 0;

export function lockScroll() {
  locks++;
  if (locks === 1) {
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    document.documentElement.classList.add('overflow-hidden');
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${scrollbarWidth}px`;
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    locks = Math.max(0, locks - 1);
    if (locks === 0) {
      document.documentElement.classList.remove('overflow-hidden');
      document.body.style.paddingRight = '';
    }
  };
}
