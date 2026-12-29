/**
 * Toast notification system.
 *
 * Viewports are created lazily per position, so different parts of the app can
 * use different corners at once.
 */
import { escapeHtml, icon, refreshIcons } from '../core/dom.js';

export const TOAST_POSITIONS = [
  'top-left', 'top-center', 'top-right',
  'bottom-left', 'bottom-center', 'bottom-right',
  'center', // screen middle — mutation/server-wait feedback
]

const DEFAULTS = {
  position: 'top-right',
  duration: 4000,
  maxVisible: 5,
  pauseOnHover: true,
};

const TYPES = {
  info:    { icon: 'info',           border: 'border-brand-500/30',   accent: 'text-brand-300',    bar: 'bg-brand-400' },
  success: { icon: 'circle-check',   border: 'border-emerald-500/30', accent: 'text-emerald-300',  bar: 'bg-emerald-400' },
  warning: { icon: 'triangle-alert', border: 'border-amber-500/30',   accent: 'text-amber-300',    bar: 'bg-amber-400' },
  error:   { icon: 'octagon-x',      border: 'border-red-500/30',     accent: 'text-red-300',      bar: 'bg-red-400' },
  loading: { icon: 'loader-circle',  border: 'border-slate-500/30',   accent: 'text-slate-300',    bar: 'bg-slate-400', spin: true },
};

let defaults = { ...DEFAULTS };

/** position -> { el, active: Set<record>, queue: record[] } */
const viewports = new Map();

function getViewport(position) {
  if (!viewports.has(position)) {
    const el = document.createElement('div');
    if (position === 'center') {
      el.className = 'pointer-events-none fixed inset-0 z-[90] mx-auto flex w-full max-w-sm flex-col items-center justify-center gap-2 p-4';
    } else {
      const [vertical, horizontal] = position.split('-');
      el.className = [
        'pointer-events-none fixed z-[90] flex w-full max-w-sm gap-2 p-4',
        // Newest toast is always prepended; column direction puts it nearest the screen edge.
        vertical === 'top' ? 'top-0 flex-col' : 'bottom-0 flex-col-reverse',
        horizontal === 'left' ? 'left-0'
          : horizontal === 'right' ? 'right-0'
          : 'left-1/2 -translate-x-1/2',
      ].join(' ');
    }
    el.dataset.toastPosition = position;
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
    viewports.set(position, { el, active: new Set(), queue: [] });
  }
  return viewports.get(position);
}

function normalizeOptions(input, options) {
  const base =
    input !== null && typeof input === 'object' && !(input instanceof Node)
      ? input
      : { message: input };
  const opts = { ...defaults, ...base, ...options };
  if (!TOAST_POSITIONS.includes(opts.position)) opts.position = defaults.position;
  return opts;
}

export function toast(input, options = {}) {
  const opts = normalizeOptions(input, options);
  const viewport = getViewport(opts.position);

  let el = null;
  let mounted = false;
  let removed = false;
  let resolveDismissed;
  const dismissed = new Promise((resolve) => (resolveDismissed = resolve));

  let timeoutId = null;
  let startedAt = 0;
  let remaining = 0;

  const handle = {
    get el() { return el; },
    dismissed,
    update,
    dismiss,
  };

  const record = { opts, handle, mount, unmount };

  function typeConfig() {
    return TYPES[opts.type] ?? TYPES.info;
  }

  function render() {
    const type = typeConfig();

    el.className = [
      'pointer-events-auto relative w-full overflow-hidden rounded-xl border',
      'bg-surface-overlay shadow-lg shadow-black/40',
      type.border,
    ].join(' ');
    el.setAttribute('role', opts.type === 'error' ? 'alert' : 'status');

    el.innerHTML = `
      <div class="flex items-start gap-3 px-4 py-3">
        <span data-icon class="mt-0.5 shrink-0 ${type.accent}">
          ${icon(opts.icon ?? type.icon, `size-5 ${type.spin ? 'animate-spin' : ''}`)}
        </span>
        <div data-body class="min-w-0 flex-1"></div>
        ${opts.closable === false ? '' : `
        <button type="button" data-close aria-label="Dismiss notification"
                class="-mr-1.5 -mt-1 inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-2 focus-visible:outline-brand-400">
          ${icon('x', 'size-4')}
        </button>`}
      </div>
      <span data-bar class="absolute bottom-0 left-0 h-0.5"></span>
    `;

    const body = el.querySelector('[data-body]');
    if (opts.content != null) {
      const out = typeof opts.content === 'function' ? opts.content(body, handle) : opts.content;
      if (out instanceof Node) body.append(out);
      else if (out != null) body.innerHTML = String(out);
    } else {
      let html = '';
      if (opts.title) html += `<p class="text-sm font-semibold text-white">${escapeHtml(opts.title)}</p>`;
      if (opts.message != null && opts.message !== '') {
        html += `<p class="text-sm leading-snug text-slate-300 ${opts.title ? 'mt-0.5' : ''}">${opts.html ? opts.message : escapeHtml(opts.message)}</p>`;
      }
      body.innerHTML = html;
      if (opts.actions?.length) body.append(renderActions());
    }

    el.querySelector('[data-close]')?.addEventListener('click', () => dismiss());
    renderBar();
    refreshIcons();
  }

  function renderActions() {
    const row = document.createElement('div');
    row.className = 'mt-2.5 flex flex-wrap items-center gap-2';
    const classes =
      'inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 ' +
      'text-xs font-semibold text-slate-200 transition-colors hover:bg-white/10 hover:text-white ' +
      'focus-visible:outline-2 focus-visible:outline-brand-400';
    for (const action of opts.actions) {
      let node;
      if (action.href) {
        node = document.createElement('a');
        node.href = action.href;
      } else {
        node = document.createElement('button');
        node.type = 'button';
      }
      node.className = classes;
      node.textContent = action.label;
      node.addEventListener('click', () => {
        action.onClick?.(handle);
        if (!action.keepOpen) dismiss();
      });
      row.appendChild(node);
    }
    return row;
  }

  function renderBar() {
    const bar = el.querySelector('[data-bar]');
    const type = typeConfig();
    if (opts.progress != null) {
      const pct = Math.min(1, Math.max(0, Number(opts.progress) || 0));
      bar.className = `absolute bottom-0 left-0 h-0.5 ${type.bar} transition-[width] duration-200`;
      bar.style.removeProperty('animation-duration');
      bar.style.removeProperty('animation-play-state');
      bar.style.width = `${pct * 100}%`;
    } else if (opts.duration > 0) {
      bar.className = `absolute bottom-0 left-0 h-0.5 ${type.bar} animate-toast-progress`;
      bar.style.width = '';
      bar.style.animationDuration = `${opts.duration}ms`;
      bar.style.animationPlayState = 'running';
      // Force a reflow so the animation restarts from full on update().
      void bar.offsetWidth;
    } else {
      bar.className = 'hidden';
    }
  }

  function startTimer() {
    stopTimer();
    if (opts.progress != null || !(opts.duration > 0)) return;
    remaining = opts.duration;
    resumeTimer();
  }

  function resumeTimer() {
    if (timeoutId != null || !(remaining > 0)) return;
    startedAt = Date.now();
    timeoutId = setTimeout(() => dismiss(), remaining);
  }

  function pauseTimer() {
    if (timeoutId == null) return;
    clearTimeout(timeoutId);
    timeoutId = null;
    remaining -= Date.now() - startedAt;
    const bar = el?.querySelector('[data-bar]');
    if (bar) bar.style.animationPlayState = 'paused';
  }

  function unpauseTimer() {
    const bar = el?.querySelector('[data-bar]');
    if (bar) bar.style.animationPlayState = 'running';
    resumeTimer();
  }

  function stopTimer() {
    if (timeoutId != null) clearTimeout(timeoutId);
    timeoutId = null;
  }

  function mount() {
    if (removed || mounted) return;
    mounted = true;
    el = document.createElement('div');
    // Attach before render: refreshIcons() only sweeps the live document.
    viewport.el.prepend(el);
    render();
    if (opts.pauseOnHover) {
      el.addEventListener('mouseenter', pauseTimer);
      el.addEventListener('mouseleave', unpauseTimer);
      el.addEventListener('focusin', pauseTimer);
      el.addEventListener('focusout', unpauseTimer);
    }
    // Body-click dismisses timed, non-loading toasts — an easy out beyond the
    // small X. Clicks on action buttons/links or form controls (custom content)
    // keep their normal role; a non-collapsed selection means the user was
    // selecting text, not dismissing.
    el.addEventListener('click', (event) => {
      if (opts.type === 'loading' || !(opts.duration > 0)) return;
      if (event.target.closest('button, a, input, textarea, select')) return;
      if (!window.getSelection()?.isCollapsed) return;
      dismiss();
    });
    viewport.active.add(record);
    startTimer();
  }

  function unmount() {
    stopTimer();
    el?.remove();
    viewport.active.delete(record);
    const next = viewport.queue.shift();
    next?.mount();
  }

  function update(patch = {}) {
    Object.assign(opts, patch);
    if (!mounted) return;
    render();
    startTimer();
  }

  function dismiss() {
    if (removed) return;
    removed = true;
    if (!mounted) {
      const index = viewport.queue.indexOf(record);
      if (index !== -1) viewport.queue.splice(index, 1);
      resolveDismissed();
      opts.onDismiss?.();
      return;
    }
    // Instant dismissal (no exit animation).
    stopTimer();
    unmount();
    resolveDismissed();
    opts.onDismiss?.();
  }

  if (viewport.active.size >= (opts.maxVisible ?? defaults.maxVisible)) {
    viewport.queue.push(record);
  } else {
    mount();
  }

  return handle;
}

for (const type of ['info', 'success', 'warning', 'error']) {
  toast[type] = (input, options = {}) => toast(input, { ...options, type });
}
toast.loading = (input, options = {}) => toast(input, { duration: 0, ...options, type: 'loading' });

/** Strings become a one-line title (objects pass through unchanged). */
const busyPatch = (value) => (value !== null && typeof value === 'object' ? value : { title: value });

/**
 * Mutation/server-wait feedback, encoding the center↔corner contract:
 * a CENTER loading spinner (shown only past a show-delay so fast operations
 * never flash it; no close button — the operation cannot be cancelled from
 * here) that resolves into a passive CORNER success toast (`.succeed()`) or a
 * CENTER error (`.fail()`, morphing the spinner in place when visible so the
 * error lands where the user is watching). `.dismiss()` exits silently for
 * branches that are not user-facing failures (premium upsell, proof prompt…).
 * Settling is idempotent.
 */
toast.busy = (input, { showDelay = 150 } = {}) => {
  const patch = busyPatch(input);
  let loadingHandle = null;
  let settled = false;

  const timer = setTimeout(() => {
    loadingHandle = toast.loading({ ...patch, position: 'center', closable: false });
  }, showDelay);

  return {
    /** Retitle while waiting — applies pre-mount too (the patch feeds the delayed spinner). */
    update(next = {}) {
      Object.assign(patch, next);
      loadingHandle?.update(next);
    },
    succeed(result = {}) {
      if (settled) return null;
      settled = true;
      clearTimeout(timer);
      loadingHandle?.dismiss();
      return toast.success(busyPatch(result));
    },
    fail(result = {}) {
      if (settled) return null;
      settled = true;
      clearTimeout(timer);
      const errorPatch = { type: 'error', duration: 6000, ...busyPatch(result) };
      if (loadingHandle) {
        loadingHandle.update({ ...errorPatch, closable: true }); // update() keeps the loading toast's closable:false — bring the X back
        return loadingHandle;
      }
      return toast({ ...errorPatch, position: 'center' });
    },
    /** Silent exit — the follow-up UI (popup, upsell) carries the feedback. */
    dismiss() {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      loadingHandle?.dismiss();
    },
  };
};

toast.promise = (promise, { loading = 'Working…', success = 'Done', error = 'Something went wrong', ...options } = {}) => {
  const resolvePatch = (value, arg) => {
    const resolved = typeof value === 'function' ? value(arg) : value;
    return resolved !== null && typeof resolved === 'object' ? resolved : { message: resolved };
  };
  if (options.position === 'center') {
    const busy = toast.busy(resolvePatch(loading));
    Promise.resolve(promise).then(
      (value) => busy.succeed(resolvePatch(success, value)),
      (reason) => busy.fail(resolvePatch(error, reason))
    );
    return promise;
  }
  const handle = toast({ ...resolvePatch(loading), type: 'loading', duration: 0, ...options });
  Promise.resolve(promise).then(
    (value) => handle.update({ ...resolvePatch(success, value), type: 'success', duration: options.duration ?? 4000 }),
    (reason) => handle.update({ ...resolvePatch(error, reason), type: 'error', duration: options.duration ?? 6000 })
  );
  return promise;
};

toast.configure = (options = {}) => {
  defaults = { ...defaults, ...options };
  if (!TOAST_POSITIONS.includes(defaults.position)) defaults.position = DEFAULTS.position;
};

toast.dismissAll = () => {
  for (const viewport of viewports.values()) {
    for (const record of [...viewport.active]) record.handle.dismiss();
    for (const record of viewport.queue.splice(0)) record.handle.dismiss();
  }
};
