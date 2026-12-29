/**
 * Tiny floating-position engine (a minimal floating-ui).
 *
 * Places a floating element next to an anchor (DOM element or virtual point),
 * flipping to the opposite side when it overflows — only if that side fits
 * better — and shifting to respect viewport padding. The element must be in
 * the DOM (it is measured); keep it visibility:hidden while positioning.
 *
 * Placements: top|bottom|left|right with optional -start/-end (none = centered).
 */

const OPPOSITE = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

function anchorRect(anchor) {
  if (anchor && typeof anchor.getBoundingClientRect === 'function') {
    return anchor.getBoundingClientRect();
  }
  // Virtual point anchor (context menu at cursor, ...)
  return { top: anchor.y, bottom: anchor.y, left: anchor.x, right: anchor.x, width: 0, height: 0 };
}

export function computePosition(anchor, floating, {
  placement = 'bottom-start',
  offset = 6,
  padding = 8,
  flip = true,
  shift = true,
} = {}) {
  const [side, align = 'center'] = placement.split('-');
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const fw = floating.offsetWidth;
  const fh = floating.offsetHeight;
  const rect = anchorRect(anchor);

  function place(forSide, forAlign) {
    let x;
    let y;
    if (forSide === 'top' || forSide === 'bottom') {
      y = forSide === 'top' ? rect.top - fh - offset : rect.bottom + offset;
      x =
        forAlign === 'start' ? rect.left
        : forAlign === 'end' ? rect.right - fw
        : rect.left + (rect.width - fw) / 2;
    } else {
      x = forSide === 'left' ? rect.left - fw - offset : rect.right + offset;
      y =
        forAlign === 'start' ? rect.top
        : forAlign === 'end' ? rect.bottom - fh
        : rect.top + (rect.height - fh) / 2;
    }
    return { x, y };
  }

  // Free space (px) on a side for a candidate; negative = overflow.
  function freeSpace(forSide, { x, y }) {
    switch (forSide) {
      case 'top': return y - padding;
      case 'bottom': return vh - padding - (y + fh);
      case 'left': return x - padding;
      case 'right': return vw - padding - (x + fw);
      default: return 0;
    }
  }

  let finalSide = side;
  let position = place(side, align);

  if (flip && freeSpace(side, position) < 0) {
    const flipped = OPPOSITE[side];
    const altPosition = place(flipped, align);
    if (freeSpace(flipped, altPosition) > freeSpace(side, position)) {
      finalSide = flipped;
      position = altPosition;
    }
  }

  if (shift) {
    position = {
      x: Math.min(Math.max(position.x, padding), Math.max(padding, vw - fw - padding)),
      y: Math.min(Math.max(position.y, padding), Math.max(padding, vh - fh - padding)),
    };
  }

  return { x: position.x, y: position.y, placement: `${finalSide}-${align}` };
}

/** Sets left/top and data-placement (used for transform-origin) on `floating` (position:fixed expected). */
export function applyPosition(anchor, floating, options) {
  const { x, y, placement } = computePosition(anchor, floating, options);
  floating.style.left = `${Math.round(x)}px`;
  floating.style.top = `${Math.round(y)}px`;
  floating.dataset.placement = placement;
  return placement;
}
