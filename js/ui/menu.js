/**
 * Menu system: dropdowns, context menus and nested submenus.
 *
 * Panels are appended to <body> and positioned with the shared engine, which
 * flips/shifts them to stay inside the viewport and caps their height. Escape
 * and outside clicks close one menu at a time via the shared layer stack.
 */
import { escapeHtml, icon, isCoarsePointer, refreshIcons } from '../core/dom.js';
import { applyPosition } from './position.js';
import { pushLayer, removeLayer, layerZ } from '../core/layers.js';

const SUBMENU_OPEN_DELAY = 200;

function isSelectable(item) {
  return item && !item.type && !item.disabled;
}

function itemIconHtml(item) {
  if (item.checked) return icon('check', 'size-4');
  if (item.icon) return icon(item.icon, 'size-4');
  return '';
}

class MenuSession {
  constructor({
    anchor,
    items,
    placement = 'bottom-start',
    offset = 6,
    triggerEl = null,
    returnFocus = true,
    onClose,
    onPanelPointerEnter,
    onPanelPointerLeave,
  }) {
    this.anchor = anchor;
    this.itemsSource = items;
    this.placement = placement;
    this.offset = offset;
    this.triggerEl = triggerEl;
    this.returnFocus = returnFocus;
    this.onClose = onClose;
    this.onPanelPointerEnter = onPanelPointerEnter;
    this.onPanelPointerLeave = onPanelPointerLeave;

    this.panels = []; // chain: [root, submenu, sub-submenu, ...]
    this.closed = false;
    this.submenuTimer = null;
    this.typeBuffer = '';
    this.typeTimer = null;

    // Pre-bound for detach symmetry.
    this.handleDocumentPointerDown = (e) => this.onDocumentPointerDown(e);
    this.handleScroll = (e) => this.onScroll(e);
    this.handleResize = () => this.close();
    this.handleRoute = () => this.close();
  }

  open() {
    const items =
      typeof this.itemsSource === 'function' ? this.itemsSource() : this.itemsSource;
    if (!items?.length) {
      this.close();
      return;
    }
    this.layer = pushLayer({ onEscape: () => this.handleEscape() });
    const panel = this.createPanel(items, null, -1);
    this.positionPanel(panel, this.anchor, this.placement, this.offset);
    this.attachGlobalListeners();
    this.focusFirst(panel);
    refreshIcons();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.detachGlobalListeners();
    if (this.layer) removeLayer(this.layer);
    clearTimeout(this.submenuTimer);
    clearTimeout(this.typeTimer);
    for (const panel of this.panels) panel.el.remove();
    this.panels = [];
    this.onClose?.();
    if (this.returnFocus && this.triggerEl?.isConnected) {
      this.triggerEl.focus({ preventScroll: true });
    }
  }

  createPanel(items, parentPanel, parentIndex) {
    const el = document.createElement('div');
    el.className =
      'fixed min-w-44 max-w-64 overflow-y-auto overscroll-contain rounded-xl border ' +
      'border-white/10 bg-surface-overlay p-1.5 shadow-lg shadow-black/50';
    el.setAttribute('role', 'menu');
    el.tabIndex = -1;
    el.style.visibility = 'hidden'; // measured then revealed by positionPanel
    el.style.maxHeight = `${window.innerHeight - 16}px`;
    if (this.layer) el.style.zIndex = layerZ(this.layer);

    const panel = { el, items, parentPanel, parentIndex, itemEls: [] };
    const showHints = !isCoarsePointer();

    items.forEach((item, index) => {
      if (item.type === 'separator') {
        const hr = document.createElement('div');
        hr.className = 'my-1 border-t border-white/10';
        hr.setAttribute('role', 'separator');
        el.appendChild(hr);
        panel.itemEls.push(null);
        return;
      }
      if (item.type === 'label') {
        const heading = document.createElement('p');
        heading.className =
          'px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500';
        heading.textContent = item.label;
        el.appendChild(heading);
        panel.itemEls.push(null);
        return;
      }
      if (item.type === 'custom') {
        const host = document.createElement('div');
        item.render?.(host, this);
        el.appendChild(host);
        panel.itemEls.push(null);
        return;
      }

      const row = document.createElement(item.href ? 'a' : 'button');
      if (item.href) row.href = item.href;
      else row.type = 'button';
      row.setAttribute('role', 'menuitem');
      // Highlight on :hover, and on :focus-visible only — the first item is
      // focused programmatically on open (keyboard support), and a plain
      // :focus style would paint it as "hovered" even when the user opened
      // the menu with the mouse and is hovering nothing. :focus-visible only
      // matches keyboard-driven focus, so pointer users see no default
      // highlight while keyboard users keep their focus indicator.
      row.className = item.danger
        ? 'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-red-300 transition-colors hover:bg-red-500/10 focus-visible:bg-red-500/10 focus:outline-none disabled:pointer-events-none disabled:opacity-40'
        : 'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-slate-200 transition-colors hover:bg-white/5 focus-visible:bg-white/5 focus:outline-none disabled:pointer-events-none disabled:opacity-40';
      if (item.disabled) {
        row.disabled = true;
        row.setAttribute('aria-disabled', 'true');
      }
      if (item.submenu) row.setAttribute('aria-haspopup', 'menu');
      row.innerHTML = `
        <span class="flex size-4 shrink-0 items-center justify-center ${item.danger ? '' : 'text-slate-400'}">${itemIconHtml(item)}</span>
        <span class="min-w-0 flex-1 truncate">${escapeHtml(item.label)}</span>
        ${item.hint && showHints ? `<span class="ml-3 shrink-0 text-xs text-slate-500">${escapeHtml(item.hint)}</span>` : ''}
        ${item.submenu ? `<span class="ml-1 shrink-0 text-slate-500">${icon('chevron-right', 'size-4')}</span>` : ''}
      `;
      row.addEventListener('click', (event) => this.activateItem(panel, index, event));
      row.addEventListener('pointerenter', () => this.onItemHover(panel, index));
      el.appendChild(row);
      panel.itemEls.push(row);
    });

    el.addEventListener('keydown', (event) => this.onKeydown(event, panel));
    if (this.onPanelPointerEnter) {
      el.addEventListener('pointerenter', this.onPanelPointerEnter);
      el.addEventListener('pointerleave', this.onPanelPointerLeave);
    }

    document.body.appendChild(el);
    this.panels.push(panel);
    return panel;
  }

  positionPanel(panel, anchor, placement, offset) {
    applyPosition(anchor, panel.el, { placement, offset, padding: 8 });
    // Scale-in animation grows from the anchor side.
    const side = panel.el.dataset.placement.split('-')[0];
    panel.el.style.transformOrigin = {
      top: 'bottom center',
      bottom: 'top center',
      left: 'center right',
      right: 'center left',
    }[side];
    panel.el.style.visibility = '';
  }

  closeDescendantsOf(panel) {
    const index = this.panels.indexOf(panel);
    if (index === -1) return;
    const removed = this.panels.splice(index + 1);
    for (const child of removed) child.el.remove();
  }

  openSubmenu(panel, index) {
    this.closeDescendantsOf(panel);
    const item = panel.items[index];
    if (!isSelectable(item) || !item.submenu) return;
    const items = typeof item.submenu === 'function' ? item.submenu() : item.submenu;
    if (!items?.length) return;
    const row = panel.itemEls[index];
    const child = this.createPanel(items, panel, index);
    this.positionPanel(child, row, 'right-start', 2);
    refreshIcons();
  }

  toggleSubmenu(panel, index) {
    const sibling = this.panels[this.panels.indexOf(panel) + 1];
    if (sibling?.parentPanel === panel && sibling.parentIndex === index) {
      this.closeDescendantsOf(panel);
    } else {
      this.openSubmenu(panel, index);
    }
  }

  onItemHover(panel, index) {
    panel.itemEls[index]?.focus({ preventScroll: true });
    clearTimeout(this.submenuTimer);
    this.submenuTimer = setTimeout(() => {
      this.closeDescendantsOf(panel);
      const item = panel.items[index];
      if (isSelectable(item) && item.submenu) this.openSubmenu(panel, index);
    }, SUBMENU_OPEN_DELAY);
  }

  activateItem(panel, index, event) {
    const item = panel.items[index];
    if (!isSelectable(item)) return;
    if (item.submenu) {
      this.toggleSubmenu(panel, index);
      return;
    }
    if (item.href) {
      // Let the SPA router intercept the navigation; the app:route event
      // closes the menu (closing here too keeps it synchronous).
      this.close();
      return;
    }
    item.onClick?.(item, event);
    if (!item.keepOpen) this.close();
  }

  focusFirst(panel) {
    const index = panel.items.findIndex(isSelectable);
    if (index >= 0) panel.itemEls[index]?.focus({ preventScroll: true });
    else panel.el.focus({ preventScroll: true });
  }

  focusBy(panel, direction) {
    const count = panel.items.length;
    if (count === 0) return;
    const current = panel.itemEls.findIndex((el) => el === document.activeElement);
    let index = current;
    for (let step = 0; step < count; step++) {
      index = (index + direction + count) % count;
      if (isSelectable(panel.items[index])) {
        panel.itemEls[index]?.focus({ preventScroll: true });
        return;
      }
    }
  }

  focusEdge(panel, edge) {
    const indexes = panel.items
      .map((item, index) => (isSelectable(item) ? index : -1))
      .filter((index) => index !== -1);
    const target = edge === 'first' ? indexes[0] : indexes[indexes.length - 1];
    if (target != null) panel.itemEls[target]?.focus({ preventScroll: true });
  }

  typeAhead(panel, char) {
    this.typeBuffer += char.toLowerCase();
    clearTimeout(this.typeTimer);
    this.typeTimer = setTimeout(() => (this.typeBuffer = ''), 600);
    const selectable = panel.items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => isSelectable(item) && item.label);
    const currentPos = selectable.findIndex(
      ({ index }) => panel.itemEls[index] === document.activeElement
    );
    const ordered = [...selectable.slice(currentPos + 1), ...selectable.slice(0, currentPos + 1)];
    const match = ordered.find(({ item }) =>
      item.label.toLowerCase().startsWith(this.typeBuffer)
    );
    if (match) panel.itemEls[match.index]?.focus({ preventScroll: true });
  }

  onKeydown(event, panel) {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.focusBy(panel, 1);
        return;
      case 'ArrowUp':
        event.preventDefault();
        this.focusBy(panel, -1);
        return;
      case 'Home':
        event.preventDefault();
        this.focusEdge(panel, 'first');
        return;
      case 'End':
        event.preventDefault();
        this.focusEdge(panel, 'last');
        return;
      case 'ArrowRight': {
        const index = panel.itemEls.findIndex((el) => el === document.activeElement);
        const item = panel.items[index];
        if (item?.submenu) {
          event.preventDefault();
          this.openSubmenu(panel, index);
          this.focusFirst(this.panels[this.panels.length - 1]);
        }
        return;
      }
      case 'ArrowLeft':
        if (panel.parentPanel) {
          event.preventDefault();
          this.closeDescendantsOf(panel.parentPanel);
          panel.parentPanel.itemEls[panel.parentIndex]?.focus({ preventScroll: true });
        }
        return;
      case 'Escape':
        event.preventDefault(); // the layer stack backs this path (see handleEscape)
        this.handleEscape();
        return;
      case 'Tab':
        this.close();
        return;
      default:
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          this.typeAhead(panel, event.key);
        }
    }
  }

  handleEscape() {
    if (this.panels.length > 1) {
      const child = this.panels[this.panels.length - 1];
      this.closeDescendantsOf(child.parentPanel);
      child.parentPanel.itemEls[child.parentIndex]?.focus({ preventScroll: true });
    } else {
      this.close();
    }
  }

  onDocumentPointerDown(event) {
    if (this.panels.some((panel) => panel.el.contains(event.target))) return;
    if (this.triggerEl?.contains(event.target)) return; // the trigger toggles
    this.close();
  }

  onScroll(event) {
    // Scrolling inside a menu list must not close it.
    if (this.panels.some((panel) => panel.el.contains(event.target))) return;
    this.close();
  }

  attachGlobalListeners() {
    document.addEventListener('pointerdown', this.handleDocumentPointerDown, true);
    window.addEventListener('scroll', this.handleScroll, true);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('app:route', this.handleRoute);
  }

  detachGlobalListeners() {
    document.removeEventListener('pointerdown', this.handleDocumentPointerDown, true);
    window.removeEventListener('scroll', this.handleScroll, true);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('app:route', this.handleRoute);
  }
}

export function attachMenu(trigger, options = {}) {
  const kinds = Array.isArray(options.trigger)
    ? options.trigger
    : [options.trigger ?? 'click'];

  let session = null;
  let hoverOpenTimer = null;
  let hoverCloseTimer = null;

  const isOpen = () => Boolean(session && !session.closed);

  function open(anchorOverride) {
    if (isOpen()) return session;
    clearTimeout(hoverCloseTimer);
    trigger.setAttribute('aria-expanded', 'true');
    session = new MenuSession({
      anchor: anchorOverride ?? trigger,
      items: options.items,
      placement: options.placement,
      offset: options.offset,
      triggerEl: trigger,
      returnFocus: options.returnFocus !== false,
      onClose: () => {
        trigger.setAttribute('aria-expanded', 'false');
        session = null;
        options.onClose?.();
      },
      // Hover-triggered menus stay alive while the pointer crosses the gap
      // between the trigger and the panel.
      onPanelPointerEnter: kinds.includes('hover')
        ? () => clearTimeout(hoverCloseTimer)
        : undefined,
      onPanelPointerLeave: kinds.includes('hover')
        ? () => {
            clearTimeout(hoverCloseTimer);
            hoverCloseTimer = setTimeout(() => close(), 250);
          }
        : undefined,
    });
    session.open();
    if (!session.closed) options.onOpen?.();
    return session;
  }

  function close() {
    session?.close();
  }

  function toggle() {
    if (isOpen()) close();
    else open();
  }

  const listeners = [];
  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    listeners.push([target, type, fn, opts]);
  };

  for (const kind of kinds) {
    if (kind === 'click') {
      on(trigger, 'click', (event) => {
        event.preventDefault();
        toggle();
      });
    } else if (kind === 'contextmenu') {
      on(trigger, 'contextmenu', (event) => {
        event.preventDefault();
        close(); // a right-click elsewhere reopens the menu at the cursor
        open({ x: event.clientX, y: event.clientY });
      });
    } else if (kind === 'hover') {
      on(trigger, 'pointerenter', () => {
        clearTimeout(hoverCloseTimer);
        hoverOpenTimer = setTimeout(() => open(), 150);
      });
      on(trigger, 'pointerleave', () => {
        clearTimeout(hoverOpenTimer);
        hoverCloseTimer = setTimeout(() => close(), 250);
      });
      on(trigger, 'click', (event) => {
        // Touch devices: "hover" never fires — fall back to tap-to-toggle.
        event.preventDefault();
        toggle();
      });
    }
  }

  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');

  return {
    open,
    close,
    toggle,
    isOpen,
    destroy() {
      clearTimeout(hoverOpenTimer);
      clearTimeout(hoverCloseTimer);
      close();
      for (const [target, type, fn, opts] of listeners) {
        target.removeEventListener(type, fn, opts);
      }
      trigger.removeAttribute('aria-haspopup');
      trigger.removeAttribute('aria-expanded');
    },
  };
}

export function openMenu({ anchor, x, y, items, placement = 'bottom-start', offset = 6, onClose } = {}) {
  const session = new MenuSession({
    anchor: anchor ?? { x: x ?? 0, y: y ?? 0 },
    items,
    placement,
    offset,
    returnFocus: false,
    onClose,
  });
  session.open();
  return session;
}

export function openContextMenu(event, items, options = {}) {
  event.preventDefault();
  return openMenu({ ...options, x: event.clientX, y: event.clientY, items });
}
