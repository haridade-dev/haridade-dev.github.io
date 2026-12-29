/**
 * Sortable — vertical drag-to-reorder for lists, one gesture model for mouse
 * and touch (Pointer Events, no HTML5 DnD).
 *
 * Rows never move in the DOM during a drag; the order is committed once, on
 * drop. Consumers re-rendering rows from external state must call cancel()
 * before touching the DOM — replacing rows mid-gesture strands the drag.
 * Items need `select-none`, `touch-pan-y` (swipes keep scrolling the
 * container) and `draggable="false"` on any <img> (native image drags would
 * hijack the gesture).
 */

const MOUSE_DRAG_THRESHOLD = 6; // px of vertical movement that starts a mouse drag
const TOUCH_CANCEL_THRESHOLD = 10; // px of movement that cancels a pending long-press
const LONG_PRESS_MS = 400; // stationary hold that starts a touch drag
const EDGE_PX = 28; // auto-scroll zone at the container's top/bottom edge
const EDGE_MAX_SPEED = 12; // px per animation frame at the very edge
const REVERT_MS = 170; // settle animation on cancel (matches the CSS transition)
const CLICK_SUPPRESS_MS = 350; // swallow the click trailing a finished drag

export function attachSortable(container, { itemSelector, key, onReorder } = {}) {
  if (!container || !itemSelector) {
    throw new Error('attachSortable: a container and an itemSelector are required');
  }
  const getKey = key ?? ((el) => el.dataset.sortId);

  // pending: press registered, not yet a drag (threshold / long-press armed)
  // drag:    an active drag gesture
  let pending = null;
  let drag = null;
  let suppressClickUntil = 0;
  let suppressContextMenuUntil = 0;

  function onPointerDown(event) {
    if (pending || drag) return;
    if (event.button !== 0) return; // primary button / touch contact only
    const row = event.target.closest(itemSelector);
    if (!row || !container.contains(row)) return;
    if (container.querySelectorAll(itemSelector).length < 2) return;

    pending = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      row,
      startX: event.clientX,
      startY: event.clientY,
      longPressTimer: null,
    };
    if (event.pointerType !== 'mouse') {
      // Long-press would fire the OS context menu — suppressed (capture guard below).
      suppressContextMenuUntil = performance.now() + 1200;
      pending.longPressTimer = setTimeout(() => {
        if (pending) startDrag(pending);
      }, LONG_PRESS_MS);
    }
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  }

  function cancelPending() {
    if (!pending) return;
    clearTimeout(pending.longPressTimer);
    pending = null;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
  }

  function startDrag(state) {
    clearTimeout(state.longPressTimer);

    const rows = [...container.querySelectorAll(itemSelector)];
    const from = rows.indexOf(state.row);
    let captured = true;
    try {
      container.setPointerCapture(state.pointerId);
    } catch {
      captured = false; // the pointer is already up — no drag to start
    }
    if (from === -1 || !captured) {
      cancelPending(); // removes the pending-phase window listeners
      return;
    }
    pending = null;
    if (state.pointerType !== 'mouse') {
      // Belt & suspenders with the non-passive touchmove guard below: keep the
      // browser from starting a scroll now that the gesture is ours.
      state.row.style.touchAction = 'none';
    }

    const rects = rows.map((row) => row.getBoundingClientRect());
    const scrollTop = container.scrollTop;
    const gap = rows.length > 1 ? rects[1].top - rects[0].top - rects[0].height : 0;

    drag = {
      pointerId: state.pointerId,
      row: state.row,
      rows,
      from,
      to: from, // insertion index among the OTHER rows
      keys: rows.map((row) => getKey(row)),
      startY: state.startY,
      lastY: state.startY,
      startScrollTop: scrollTop,
      // Content coordinates (scroll-independent): the math stays valid while
      // the container auto-scrolls under the pointer.
      centers: rects.map((rect) => rect.top + scrollTop + rect.height / 2),
      shift: rects[from].height + gap, // distance siblings slide to open the gap
      raf: null,
    };

    container.classList.add('sortable-active');
    for (const row of rows) row.classList.add('sortable-item');
    state.row.classList.add('sortable-drag');

    window.addEventListener('keydown', onKeyDown, true);
    container.addEventListener('scroll', onScroll);
    drag.raf = requestAnimationFrame(autoScrollTick);
    applyDrag();
  }

  function applyDrag() {
    if (!drag) return;
    const { rows, from, row, startY, lastY, startScrollTop, centers, shift } = drag;
    const dy = lastY - startY + (container.scrollTop - startScrollTop);
    row.style.transform = `translateY(${dy}px) scale(1.02)`;

    const draggedCenter = centers[from] + dy;
    let insert = 0;
    for (let i = 0; i < rows.length; i++) {
      if (i !== from && centers[i] < draggedCenter) insert++;
    }
    drag.to = insert;
    // The slot the gap opens at, in ORIGINAL indexing.
    const slot = insert + (insert >= from ? 1 : 0);
    for (let i = 0; i < rows.length; i++) {
      if (i === from) continue;
      let offset = 0;
      if (i < from && i >= slot) offset = shift;
      else if (i > from && i < slot) offset = -shift;
      rows[i].style.transform = offset === 0 ? '' : `translateY(${offset}px)`;
    }
  }

  function finishDrag({ commit }) {
    if (!drag) return;
    const state = drag;
    drag = null; // first: onReorder may synchronously re-render (and call cancel())
    stopDrag(state);
    suppressClickUntil = performance.now() + CLICK_SUPPRESS_MS;

    if (commit && state.to !== state.from) {
      cleanupVisuals(state);
      const keys = [...state.keys];
      const [moved] = keys.splice(state.from, 1);
      keys.splice(state.to, 0, moved);
      onReorder?.(keys);
    } else {
      revertVisuals(state);
    }
  }

  /** Instant, silent abort — used by destroy() and by consumers about to re-render. */
  function cancel() {
    cancelPending();
    if (!drag) return;
    const state = drag;
    drag = null;
    stopDrag(state);
    suppressClickUntil = performance.now() + CLICK_SUPPRESS_MS;
    cleanupVisuals(state);
  }

  function stopDrag(state) {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('keydown', onKeyDown, true);
    container.removeEventListener('scroll', onScroll);
    if (state.raf) cancelAnimationFrame(state.raf);
    try {
      container.releasePointerCapture(state.pointerId);
    } catch {
      /* already released */
    }
  }

  function cleanupVisuals(state) {
    container.classList.remove('sortable-active');
    for (const row of state.rows) {
      row.classList.remove('sortable-item', 'sortable-drag');
      row.style.transform = '';
      row.style.touchAction = '';
    }
  }

  function revertVisuals(state) {
    state.row.classList.remove('sortable-drag'); // falls back to the item transition
    for (const row of state.rows) row.style.transform = '';
    setTimeout(() => cleanupVisuals(state), REVERT_MS);
  }

  function onPointerMove(event) {
    if (pending && event.pointerId === pending.pointerId) {
      const deltaY = Math.abs(event.clientY - pending.startY);
      if (pending.pointerType === 'mouse') {
        if (deltaY >= MOUSE_DRAG_THRESHOLD) startDrag(pending);
      } else if (
        deltaY >= TOUCH_CANCEL_THRESHOLD ||
        Math.abs(event.clientX - pending.startX) >= TOUCH_CANCEL_THRESHOLD
      ) {
        cancelPending(); // a swipe in any direction: native scrolling takes over
      }
      return;
    }
    if (drag && event.pointerId === drag.pointerId) {
      drag.lastY = event.clientY;
      applyDrag();
    }
  }

  function onPointerUp(event) {
    if (pending && event.pointerId === pending.pointerId) {
      cancelPending(); // a plain click — let it through untouched
      return;
    }
    if (drag && event.pointerId === drag.pointerId) finishDrag({ commit: true });
  }

  function onPointerCancel(event) {
    if (pending && event.pointerId === pending.pointerId) {
      cancelPending();
      return;
    }
    if (drag && event.pointerId === drag.pointerId) finishDrag({ commit: false });
  }

  function onKeyDown(event) {
    if (event.key === 'Escape' && drag) {
      event.preventDefault();
      event.stopPropagation(); // don't let overlays react to the same Escape
      finishDrag({ commit: false });
    }
  }

  function onScroll() {
    applyDrag(); // wheel-scroll during a mouse drag keeps the row glued to the pointer
  }

  function autoScrollTick() {
    if (!drag) return;
    const rect = container.getBoundingClientRect();
    let speed = 0;
    if (drag.lastY < rect.top + EDGE_PX) {
      speed = -EDGE_MAX_SPEED * Math.min(1, (rect.top + EDGE_PX - drag.lastY) / EDGE_PX);
    } else if (drag.lastY > rect.bottom - EDGE_PX) {
      speed = EDGE_MAX_SPEED * Math.min(1, (drag.lastY - (rect.bottom - EDGE_PX)) / EDGE_PX);
    }
    if (speed !== 0) {
      const before = container.scrollTop;
      container.scrollTop += speed;
      if (container.scrollTop !== before) applyDrag();
    }
    drag.raf = requestAnimationFrame(autoScrollTick);
  }

  // The reliable half of touch dragging: once the drag is active, block the
  // scroll the browser would otherwise start (must be non-passive).
  function onTouchMove(event) {
    if (drag) event.preventDefault();
  }

  // A finished drag must not become a click on the row (switch account / open menu).
  function onClickCapture(event) {
    if (performance.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  // Touch long-press fires the OS context menu — claimed here for dragging.
  // (Mouse right-clicks never arm the suppression state and pass through.)
  function onContextMenuCapture(event) {
    const touchGesture =
      (pending && pending.pointerType !== 'mouse') ||
      drag ||
      performance.now() < suppressContextMenuUntil;
    if (touchGesture) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  // Native drags (e.g. an image without draggable="false") would hijack the gesture.
  function onDragStart(event) {
    event.preventDefault();
  }

  container.addEventListener('pointerdown', onPointerDown);
  container.addEventListener('touchmove', onTouchMove, { passive: false });
  container.addEventListener('click', onClickCapture, true);
  container.addEventListener('contextmenu', onContextMenuCapture, true);
  container.addEventListener('dragstart', onDragStart);

  return {
    cancel,
    destroy() {
      cancel();
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('click', onClickCapture, true);
      container.removeEventListener('contextmenu', onContextMenuCapture, true);
      container.removeEventListener('dragstart', onDragStart);
    },
  };
}
