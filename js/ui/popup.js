/**
 * Popup (modal dialog) system.
 *
 * Popups stack via the shared layer stack: only the topmost is interactive,
 * Escape/backdrop only dismiss the topmost, and page scroll is locked while
 * any popup is open. Focus is trapped inside the top dialog and restored on
 * close; all popups close on SPA navigation.
 *
 * variant 'media' turns the dialog into a lightbox: full-bleed on mobile,
 * shrink-wrapped to the media on desktop, with a solid header bar so its
 * controls stay visible over bright content.
 */
import { escapeHtml, icon, refreshIcons } from '../core/dom.js';
import { pushLayer, removeLayer, layerZ, isTopLayer } from '../core/layers.js';
import { lockScroll } from '../core/scrollLock.js';

const SIZES = {
  xs: 'max-w-xs',
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
};

const ACTION_VARIANTS = {
  primary: 'btn-primary',
  secondary: 'btn-secondary',
  danger: 'btn-danger',
  ghost: 'btn-ghost',
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), ' +
  'select:not([disabled]), [tabindex]:not([tabindex="-1"])';

let popupSeq = 0;
const openPopups = [];

/** Lower popups are inert (unfocusable + unclickable); only the top one lives. */
function syncInert() {
  openPopups.forEach((entry, index) => {
    entry.root.inert = index !== openPopups.length - 1;
  });
}

function focusablesIn(container) {
  return [...container.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
}

export function open(options = {}) {
  const opts = {
    size: 'md',
    dismissible: true,
    showClose: true,
    actions: [],
    bodyClass: 'px-5 py-4',
    className: '',
    ...options,
  };

  const media = opts.variant === 'media';
  const id = `popup-${++popupSeq}`;
  const previouslyFocused = document.activeElement;
  const unlockScroll = lockScroll();

  const layer = pushLayer({
    onEscape: () => {
      if (opts.dismissible) close(undefined);
    },
  });

  const root = document.createElement('div');
  root.className = 'fixed inset-0';
  root.style.zIndex = layerZ(layer);

  const hasHeader = Boolean(opts.title) || opts.showClose || (opts.headerActions?.length ?? 0) > 0;

  // Header actions never close the popup implicitly — the handler decides (handle.close()).
  const headerActionsHtml = (opts.headerActions ?? [])
    .map(
      (action, i) => `
                <button type="button" data-header-action="${i}" aria-label="${escapeHtml(action.label ?? 'Action')}" title="${escapeHtml(action.label ?? '')}"
                        class="icon-btn size-8 shrink-0">
                  ${icon(action.icon ?? 'ellipsis', 'size-4.5')}
                </button>`
    )
    .join('');

  const dialogClasses = media
    ? 'relative flex h-[100dvh] w-full max-w-full flex-col overflow-hidden rounded-none border-0 bg-black shadow-lg shadow-black/50 sm:h-auto sm:w-auto sm:max-h-[calc(100dvh-3rem)] sm:max-w-[calc(100dvw-3rem)] sm:rounded-2xl sm:border sm:border-white/10'
    : `${SIZES[opts.size] ?? SIZES.md} flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-surface-raised shadow-lg shadow-black/50 sm:max-h-[calc(100dvh-3rem)]`;

  const headerHtml = !hasHeader ? '' : media ? `
            <header class="flex shrink-0 items-center gap-2 border-b border-white/10 pb-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.25rem,env(safe-area-inset-right))] pt-[max(0.5rem,env(safe-area-inset-top))]">
              <h2 id="${id}-title" class="min-w-0 flex-1 truncate text-sm font-semibold text-white">${escapeHtml(opts.title ?? '')}</h2>
              ${headerActionsHtml}
              ${opts.showClose ? `
                <button type="button" data-close aria-label="Close dialog" class="icon-btn -mr-1 size-8 shrink-0">
                  ${icon('x', 'size-4.5')}
                </button>` : ''}
            </header>` : `
            <header class="flex shrink-0 items-center gap-3 border-b border-white/10 px-5 py-3.5">
              <h2 id="${id}-title" class="min-w-0 flex-1 truncate text-base font-semibold text-white">${escapeHtml(opts.title ?? '')}</h2>
              ${headerActionsHtml}
              ${opts.showClose ? `
                <button type="button" data-close aria-label="Close dialog" class="icon-btn -mr-1.5 size-8">
                  ${icon('x', 'size-4.5')}
                </button>` : ''}
            </header>`;

  root.innerHTML = `
    <div data-backdrop class="absolute inset-0 bg-surface-base/80"></div>
    <div data-scroll class="absolute inset-0 overflow-y-auto overscroll-contain">
      <div data-wrap class="flex min-h-full items-center justify-center ${media ? 'p-0 sm:p-6' : 'p-4 sm:p-6'}">
        <div data-dialog role="dialog" aria-modal="true" ${opts.title ? `aria-labelledby="${id}-title"` : ''}
             tabindex="-1"
             class="${dialogClasses} ${opts.className}">
          ${headerHtml}
          <div data-body class="${media ? 'flex-1 flex overflow-hidden' : 'min-h-0 flex-1 overflow-y-auto'} ${opts.bodyClass}"></div>
          ${opts.actions.length ? `
            <footer class="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-white/10 px-5 py-3.5">
              ${opts.actions.map((action, i) => `
                <button type="button" data-action="${i}" class="${ACTION_VARIANTS[action.variant] ?? ACTION_VARIANTS.secondary}">
                  ${action.icon ? icon(action.icon, 'size-4') : ''}${escapeHtml(action.label)}
                </button>`).join('')}
            </footer>` : ''}
        </div>
      </div>
    </div>
  `;

  const scrollArea = root.querySelector('[data-scroll]');
  const wrap = root.querySelector('[data-wrap]');
  const dialog = root.querySelector('[data-dialog]');
  const body = root.querySelector('[data-body]');

  let closed = false;
  let resolveClosed;
  const closedPromise = new Promise((resolve) => (resolveClosed = resolve));

  const handle = {
    root,
    dialog,
    body,
    closed: closedPromise,
    close,
    setTitle(title) {
      const el = root.querySelector('header h2');
      if (el) el.textContent = String(title ?? '');
    },
  };

  function close(result) {
    if (closed) return;
    closed = true;

    removeLayer(layer);
    const index = openPopups.indexOf(handle);
    if (index !== -1) openPopups.splice(index, 1);
    syncInert();

    // Instant close (no exit animation): dialogs feel snappier and nothing
    // animates on GPU-less devices.
    root.remove();
    unlockScroll();
    resolveClosed(result);
    opts.onClose?.(result);
    if (previouslyFocused?.isConnected) {
      previouslyFocused.focus({ preventScroll: true });
    }
  }

  if (typeof opts.content === 'function') {
    const out = opts.content(body, handle);
    if (out instanceof Node) body.append(out);
    else if (out != null) body.innerHTML = String(out);
  } else if (opts.content instanceof Node) {
    body.append(opts.content);
  } else if (opts.content != null) {
    body.innerHTML = String(opts.content);
  }

  root.querySelector('[data-close]')?.addEventListener('click', () => close(undefined));

  for (const button of root.querySelectorAll('[data-header-action]')) {
    button.addEventListener('click', () => {
      opts.headerActions?.[Number(button.dataset.headerAction)]?.onClick?.(handle);
    });
  }

  for (const button of root.querySelectorAll('[data-action]')) {
    button.addEventListener('click', () => {
      const action = opts.actions[Number(button.dataset.action)];
      const keepOpen = action.onClick?.(handle) === false;
      if (action.closeOnClick === false || keepOpen) return;
      close(action.value);
    });
  }

  // Backdrop click: only the empty area around the dialog counts and only the
  // topmost popup may dismiss (pointerdown, so selections ending outside don't close it).
  scrollArea.addEventListener('pointerdown', (event) => {
    if (event.target !== scrollArea && event.target !== wrap) return;
    if (isTopLayer(layer) && opts.dismissible) close(undefined);
  });

  // Media lightbox: on mobile there is no backdrop — the letterbox area
  // around the media (the body itself) plays that role; taps on the
  // media/controls never dismiss.
  if (media && opts.dismissible) {
    body.addEventListener('pointerdown', (event) => {
      if (event.target === body && isTopLayer(layer)) close(undefined);
    });
  }

  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const focusables = focusablesIn(dialog);
    if (focusables.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !dialog.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  });

  document.body.appendChild(root);
  openPopups.push(handle);
  syncInert();
  refreshIcons();

  const initial =
    (opts.initialFocus && root.querySelector(opts.initialFocus)) ||
    body.querySelector('[data-autofocus]') ||
    focusablesIn(body)[0] ||
    root.querySelector('[data-action]') ||
    dialog;
  initial.focus({ preventScroll: true });

  opts.onOpen?.(body, handle);

  return handle;
}

export function closeAll() {
  for (const handle of [...openPopups]) handle.close();
}

/** alert — `message` is plain text (escaped). */
export function alert({ title = 'Notice', message = '', okText = 'OK', size = 'sm' } = {}) {
  return new Promise((resolve) => {
    open({
      title,
      size,
      content: `<p class="text-sm leading-relaxed text-slate-400">${escapeHtml(message)}</p>`,
      actions: [{ label: okText, variant: 'primary', value: true }],
      onClose: () => resolve(true),
    });
  });
}

/** confirm — resolves true only via the confirm action; Esc/backdrop/cancel = false. */
export function confirm({
  title = 'Are you sure?',
  message = '',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  danger = false,
  size = 'sm',
} = {}) {
  return new Promise((resolve) => {
    open({
      title,
      size,
      content: message
        ? `<p class="text-sm leading-relaxed text-slate-400">${escapeHtml(message)}</p>`
        : '',
      actions: [
        { label: cancelText, variant: 'ghost', value: false },
        { label: confirmText, variant: danger ? 'danger' : 'primary', value: true },
      ],
      onClose: (result) => resolve(result === true),
    });
  });
}

/** prompt — `validate(value)` returns true or an error string; resolves null on any dismissal. */
export function prompt({
  title = 'Enter a value',
  message,
  label,
  value = '',
  placeholder = '',
  confirmText = 'Save',
  cancelText = 'Cancel',
  validate,
  size = 'sm',
} = {}) {
  const inputId = `popup-prompt-${++popupSeq}`;

  function submit(handle) {
    const input = handle.body.querySelector('[data-prompt-input]');
    const error = handle.body.querySelector('[data-prompt-error]');
    const nextValue = input.value;
    if (validate) {
      const verdict = validate(nextValue);
      if (verdict !== true) {
        error.textContent = typeof verdict === 'string' ? verdict : 'Invalid value.';
        error.classList.remove('hidden');
        input.focus();
        return false;
      }
    }
    handle.close(nextValue);
    return false; // already closed with the value
  }

  return new Promise((resolve) => {
    open({
      title,
      size,
      content: `
        <form data-prompt-form class="flex flex-col gap-4" novalidate>
          ${message ? `<p class="text-sm leading-relaxed text-slate-400">${escapeHtml(message)}</p>` : ''}
          <div class="flex flex-col gap-1.5">
            ${label ? `<label for="${inputId}" class="text-xs font-semibold text-slate-300">${escapeHtml(label)}</label>` : ''}
            <input id="${inputId}" data-prompt-input data-autofocus type="text" class="input"
                   value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}"
                   autocomplete="off" spellcheck="false" />
            <p data-prompt-error class="hidden text-xs font-medium text-red-400" role="alert"></p>
          </div>
          <button type="submit" class="hidden" aria-hidden="true" tabindex="-1"></button>
        </form>
      `,
      actions: [
        { label: cancelText, variant: 'ghost' },
        { label: confirmText, variant: 'primary', closeOnClick: false, onClick: submit },
      ],
      onOpen(body, handle) {
        body.querySelector('[data-prompt-form]').addEventListener('submit', (event) => {
          event.preventDefault();
          submit(handle);
        });
        const input = body.querySelector('[data-prompt-input]');
        input.focus();
        input.select();
      },
      onClose: (result) => resolve(typeof result === 'string' ? result : null),
    });
  });
}

/** Aggregate for namespace-style imports: popup.open / popup.confirm / ... */
export const popup = { open, closeAll, alert, confirm, prompt };

// Modals never outlive the page they belong to.
window.addEventListener('app:route', () => closeAll());
