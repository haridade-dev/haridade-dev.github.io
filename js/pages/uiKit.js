/**
 * UI Kit — preview page for the UI primitives (toast / popup / menu). Not
 * part of the navigation and not linked anywhere in the UI; reachable only
 * by typing /ui directly.
 */
import { $, icon } from '../core/dom.js';
import { toast, TOAST_POSITIONS } from '../ui/toast.js';
import { popup } from '../ui/popup.js';
import { attachMenu } from '../ui/menu.js';
import { attachSortable } from '../ui/sortable.js';

function demoButton(id, label, { icon: iconName, primary = false } = {}) {
  return `
    <button type="button" data-demo="${id}" class="${primary ? 'btn-primary' : 'btn-secondary'}">
      ${iconName ? icon(iconName, 'size-4') : ''}${label}
    </button>
  `;
}

function section(title, description, inner) {
  return `
    <section class="panel p-5 sm:p-6">
      <header class="mb-5">
        <h2 class="flex items-center gap-2.5 text-lg font-semibold text-white">
          ${section.icons[title] ?? ''}${title}
        </h2>
        <p class="mt-1 text-sm leading-relaxed text-slate-400">${description}</p>
      </header>
      ${inner}
    </section>
  `;
}
section.icons = {
  Toasts: icon('bell', 'size-5 text-brand-300'),
  Popups: icon('app-window', 'size-5 text-brand-300'),
  Menus: icon('square-stack', 'size-5 text-brand-300'),
  Sortable: icon('arrow-up-down', 'size-5 text-brand-300'),
};

function group(label, buttons) {
  return `
    <div class="mb-4 last:mb-0">
      <p class="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">${label}</p>
      <div class="flex flex-wrap gap-2">${buttons}</div>
    </div>
  `;
}

function wait(ms, { fail = false } = {}) {
  return new Promise((resolve, reject) =>
    setTimeout(() => (fail ? reject(new Error('Network error (simulated)')) : resolve()), ms)
  );
}

function simulateProgressToast() {
  const handle = toast({
    title: 'Uploading…',
    message: 'report.pdf',
    type: 'loading',
    progress: 0,
  });
  let progress = 0;
  const interval = setInterval(() => {
    progress += 0.06 + Math.random() * 0.1;
    if (progress >= 1) {
      clearInterval(interval);
      handle.update({
        title: 'Upload complete',
        message: 'report.pdf — ready to share',
        type: 'success',
        progress: null,
        duration: 4000,
      });
    } else {
      handle.update({ progress });
    }
  }, 220);
}

function openCustomFormPopup() {
  popup.open({
    title: 'Custom form popup',
    size: 'sm',
    content: `
      <form id="uikit-form" class="flex flex-col gap-4" novalidate>
        <p class="text-sm leading-relaxed text-slate-400">
          Any HTML (or DOM node, or render function) can live in a popup body.
          Focus is trapped, <kbd class="rounded border border-white/15 bg-white/5 px-1 text-[11px]">Tab</kbd> cycles inside.
        </p>
        <div class="flex flex-col gap-1.5">
          <label for="uikit-name" class="text-xs font-semibold text-slate-300">Display name</label>
          <input id="uikit-name" data-autofocus type="text" class="input" placeholder="Ada Lovelace" autocomplete="off" />
        </div>
        <div class="flex flex-col gap-1.5">
          <label for="uikit-bio" class="text-xs font-semibold text-slate-300">Bio</label>
          <textarea id="uikit-bio" rows="3" class="input resize-none" placeholder="A few words…"></textarea>
        </div>
        <button type="submit" class="hidden" aria-hidden="true" tabindex="-1"></button>
      </form>
    `,
    actions: [
      { label: 'Cancel', variant: 'ghost' },
      {
        label: 'Save',
        variant: 'primary',
        closeOnClick: false,
        onClick: (handle) => {
          const name = handle.body.querySelector('#uikit-name').value.trim();
          handle.close({ name });
        },
      },
    ],
    onOpen(body, handle) {
      body.querySelector('#uikit-form').addEventListener('submit', (event) => {
        event.preventDefault();
        handle.close({ name: body.querySelector('#uikit-name').value.trim() });
      });
    },
    onClose: (result) => {
      if (result) toast.success(`Saved “${result.name || 'anonymous'}” (demo — nothing persisted).`);
    },
  });
}

function openScrollablePopup() {
  const paragraphs = Array.from({ length: 12 }, (_, i) => {
    return `<p class="text-sm leading-relaxed text-slate-400">
      Paragraph ${i + 1} — long content scrolls inside the popup body while the
      header and footer stay put. HariFile keeps your files available anywhere in
      the world, replicated across secure locations, with pricing that stays
      predictable as you grow.
    </p>`;
  }).join('');
  popup.open({
    title: 'Scrollable content',
    size: 'md',
    content: `<div class="flex flex-col gap-3">${paragraphs}</div>`,
    actions: [{ label: 'Got it', variant: 'primary' }],
  });
}

function openStackedPopup() {
  popup.open({
    title: 'First popup',
    size: 'sm',
    content: `
      <p class="text-sm leading-relaxed text-slate-400">
        Popups stack: the one below becomes inert, Escape and the backdrop only
        affect the topmost one.
      </p>`,
    actions: [
      { label: 'Close', variant: 'ghost' },
      {
        label: 'Open another',
        variant: 'primary',
        closeOnClick: false,
        onClick: () => {
          popup.confirm({
            title: 'Second popup',
            message: 'This one sits above the first. Escape closes only it.',
          }).then((ok) => toast.info(`Second popup resolved: ${ok}`));
          return false;
        },
      },
    ],
  });
}

function fileActionItems({ withDanger = true } = {}) {
  return [
    { label: 'Open', icon: 'folder-open', onClick: () => toast.info('Open (demo)') },
    { label: 'Copy link', icon: 'copy', hint: 'Ctrl+C', onClick: () => toast.success('Link copied (demo)') },
    {
      label: 'Share', icon: 'share-2',
      submenu: [
        { label: 'Copy public link', icon: 'link', onClick: () => toast.success('Public link copied (demo)') },
        { label: 'Email…', icon: 'mail', onClick: () => toast.info('Share by email (demo)') },
        {
          label: 'Social', icon: 'at-sign',
          submenu: [
            { label: 'X / Twitter', onClick: () => toast.info('Share on X (demo)') },
            { label: 'Reddit', onClick: () => toast.info('Share on Reddit (demo)') },
          ],
        },
      ],
    },
    { type: 'separator' },
    { label: 'Rename…', icon: 'pencil', hint: 'F2', onClick: () => renameDemo() },
    { label: 'Restricted action', icon: 'ban', disabled: true },
    ...(withDanger
      ? [
          { type: 'separator' },
          { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => deleteDemo() },
        ]
      : []),
  ];
}

async function renameDemo() {
  const name = await popup.prompt({
    title: 'Rename folder',
    label: 'Folder name',
    value: 'Holiday photos',
    validate: (value) => value.trim().length >= 3 || 'At least 3 characters required.',
  });
  if (name != null) toast.success(`Renamed to “${name}” (demo).`);
}

async function deleteDemo() {
  const ok = await popup.confirm({
    title: 'Delete this folder?',
    message: 'The folder and its 12 files will be permanently removed. This cannot be undone.',
    confirmText: 'Delete',
    danger: true,
  });
  if (ok) toast.success('Deleted (demo).');
  else toast.info('Deletion cancelled.');
}

/* Sort menu with persistent checked state. */
let sortBy = 'name';
function sortMenuItems() {
  return [
    { type: 'label', label: 'Sort by' },
    { label: 'Name', checked: sortBy === 'name', onClick: () => { sortBy = 'name'; } },
    { label: 'Size', checked: sortBy === 'size', onClick: () => { sortBy = 'size'; } },
    { label: 'Upload date', checked: sortBy === 'date', onClick: () => { sortBy = 'date'; } },
    { type: 'separator' },
    { label: `Current: ${sortBy}`, icon: 'check-check', onClick: () => toast.info(`Sorting by ${sortBy}`) },
  ];
}

export const uiKitPage = {
  title: 'UI Kit',
  description: 'Internal preview of the new HariFile UI primitives.',
  robots: 'noindex', // internal page, absent from nav (also disallowed in robots.txt)

  render() {
    return `
      <div class="mx-auto flex max-w-4xl flex-col gap-6">
        <header class="pt-2">
          <p class="mb-1 inline-flex items-center gap-1.5 rounded-full border border-brand-500/25 bg-brand-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-brand-300">
            ${icon('flask-conical', 'size-3.5')} Internal preview
          </p>
          <h1 class="text-2xl font-bold text-white">UI Kit</h1>
          <p class="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
            The building blocks of the new frontend: toasts, popups and menus.
            Everything on this page is a live demo of the shared libraries in
            <code class="rounded bg-white/5 px-1 text-[13px] text-slate-300">/js/ui/</code>.
          </p>
        </header>

        ${section(
          'Toasts',
          'Transient feedback under one spatial contract: CENTER = “wait” (busy spinners) and “read this” (errors); SUCCESS = a passive corner toast that never covers the workspace. Timed toasts dismiss with a click anywhere on the card, pause on hover, and support actions, custom content and in-place progress updates.',
          [
            group('Types', [
              demoButton('toast-info', 'Info', { icon: 'info' }),
              demoButton('toast-success', 'Success', { icon: 'circle-check' }),
              demoButton('toast-warning', 'Warning', { icon: 'triangle-alert' }),
              demoButton('toast-error', 'Error', { icon: 'octagon-x' }),
              demoButton('toast-loading', 'Loading → success', { icon: 'loader-circle' }),
            ].join('')),
            group('Mutation feedback (toast.busy)', [
              demoButton('toast-busy-success', 'Busy → corner success', { icon: 'loader-circle' }),
              demoButton('toast-busy-error', 'Busy → center error', { icon: 'octagon-x' }),
              demoButton('toast-busy-fast', 'Fast op (no center flash)', { icon: 'zap' }),
            ].join('')),
            group('Positions', TOAST_POSITIONS.map(
              (pos) => demoButton(`toast-pos-${pos}`, pos.replace('-', ' '))
            ).join('')),
            group('Advanced', [
              demoButton('toast-sticky', 'Sticky (manual dismiss)'),
              demoButton('toast-actions', 'With actions'),
              demoButton('toast-html', 'Custom HTML'),
              demoButton('toast-progress', 'Progress (simulated upload)', { icon: 'cloud-upload' }),
              demoButton('toast-promise-ok', 'Promise → success', { icon: 'check-check' }),
              demoButton('toast-promise-fail', 'Promise → error', { icon: 'circle-x' }),
              demoButton('toast-storm', 'Burst of 8 (queueing)'),
            ].join('')),
          ].join('')
        )}

        ${section(
          'Popups',
          'Modals that stack with focus trapping and scroll locking — from one-line alerts to full custom forms. Helpers: alert, confirm, prompt; anything else uses popup.open.',
          [
            group('Helpers', [
              demoButton('popup-alert', 'Alert'),
              demoButton('popup-confirm', 'Confirm'),
              demoButton('popup-confirm-danger', 'Danger confirm', { icon: 'trash-2' }),
              demoButton('popup-prompt', 'Prompt (validated)', { icon: 'pencil' }),
            ].join('')),
            group('Custom', [
              demoButton('popup-form', 'Form popup', { icon: 'keyboard' }),
              demoButton('popup-scroll', 'Scrollable content'),
              demoButton('popup-stacked', 'Stacked popups', { icon: 'layers' }),
              demoButton('popup-locked', 'Non-dismissible'),
              demoButton('popup-large', 'Large (2xl)', { icon: 'app-window' }),
              demoButton('popup-header-actions', 'Header actions', { icon: 'download' }),
            ].join('')),
          ].join('')
        )}

        ${section(
          'Menus',
          'One menu engine for dropdowns and context menus: icons, hints, checkmarks, disabled and danger rows, nested submenus, keyboard navigation (arrows, Home/End, type-ahead) and viewport-aware placement.',
          `
          ${group('Triggers & content', [
            demoButton('menu-dropdown', 'Dropdown (click)', { icon: 'mouse-pointer-click' }),
            demoButton('menu-hover', 'Hover trigger'),
            demoButton('menu-sort', 'Checked / dynamic items'),
            demoButton('menu-submenu', 'Submenus + danger', { icon: 'square-stack' }),
          ].join(''))}
          <div>
            <p class="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Context menu</p>
            <div id="uikit-context"
                 class="flex h-32 cursor-context-menu select-none items-center justify-center rounded-xl border-2 border-dashed border-white/10 bg-white/[0.02] text-sm text-slate-500 transition-colors hover:border-brand-500/30 hover:text-slate-400">
              Right-click anywhere in this area
            </div>
          </div>
          `,
        )}

        ${section(
          'Sortable',
          'Vertical drag-to-reorder with one gesture model for mouse and touch: drag with the mouse, long-press (~0.4s) then drag on touch — an immediate swipe keeps scrolling. Rows never move in the DOM during the gesture; the new order commits once, on drop. Escape cancels.',
          `
          <div class="max-w-md">
            <ul id="uikit-sortable" class="flex max-h-64 flex-col gap-1 overflow-y-auto overscroll-y-contain" aria-label="Sortable demo list">
              ${[
                ['documents', 'Documents', '1.2 GB'],
                ['photos', 'Photos', '4.8 GB'],
                ['music', 'Music', '2.1 GB'],
                ['videos', 'Videos', '12.6 GB'],
                ['archives', 'Archives', '8.3 GB'],
                ['backups', 'Backups', '5.0 GB'],
                ['shared', 'Shared', '0.7 GB'],
              ]
                .map(
                  ([id, name, size]) => `
                <li data-sort-id="${id}"
                    class="flex touch-pan-y select-none touch-callout-none items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                  <span class="shrink-0 text-slate-500">${icon('grip-vertical', 'size-4')}</span>
                  <span class="min-w-0 flex-1 truncate text-sm font-medium text-slate-200">${name}</span>
                  <span class="shrink-0 text-xs text-slate-500">${size}</span>
                </li>`
                )
                .join('')}
            </ul>
            <p class="mt-3 text-xs leading-relaxed text-slate-500">
              Desktop: press a row and drag. Touch: hold ~0.4s until the row lifts, then drag.
              The list auto-scrolls near its edges.
            </p>
          </div>
          `,
        )}
      </div>
    `;
  },

  onMount(outlet) {
    const controls = [];

    const demos = {
      'toast-info': () => toast('Heads up — a new version is available.'),
      'toast-success': () => toast.success('Settings saved successfully.'),
      'toast-warning': () => toast.warning('This share link expires in 24 hours.'),
      'toast-error': () => toast.error('Upload failed: the server did not respond.'),
      'toast-loading': () => {
        const t = toast.loading('Contacting the server…');
        setTimeout(() => t.update({ type: 'success', message: 'Server responded.', duration: 3500 }), 2500);
      },
      'toast-busy-success': () => {
        const busy = toast.busy({ title: 'Deleting 3 items…' });
        setTimeout(() => busy.succeed({ title: '3 items deleted' }), 2000);
      },
      'toast-busy-error': () => {
        const busy = toast.busy({ title: 'Deleting 3 items…' });
        setTimeout(() => busy.fail({ title: 'Could not delete (error-quota)' }), 2000);
      },
      'toast-busy-fast': () => {
        // Under the 150ms show-delay: the spinner never mounts, only the
        // corner success appears.
        const busy = toast.busy({ title: 'Renaming…' });
        setTimeout(() => busy.succeed({ title: 'Renamed to “report-final.pdf”' }), 60);
      },
      'toast-sticky': () =>
        toast({
          title: 'Sticky toast',
          message: 'I stay until you dismiss me (duration: 0).',
          duration: 0,
        }),
      'toast-actions': () =>
        toast({
          title: 'File deleted',
          message: 'report.pdf was moved to trash.',
          type: 'success',
          actions: [
            { label: 'Undo', onClick: () => toast.info('Undo (demo)') },
            { label: 'File manager', href: '/myfiles' },
          ],
        }),
      'toast-html': () =>
        toast({
          message: 'Trusted HTML works: <strong class="text-white">bold</strong>, <a class="text-brand-300 underline underline-offset-2" href="/faq">links</a>, <code class="rounded bg-white/10 px-1">code</code>.',
          html: true,
        }),
      'toast-progress': simulateProgressToast,
      'toast-promise-ok': () =>
        toast.promise(wait(1800), {
          loading: 'Creating guest account…',
          success: 'Guest account created.',
          error: 'Could not create the account.',
        }),
      'toast-promise-fail': () =>
        toast.promise(wait(1800, { fail: true }), {
          loading: 'Uploading chunk 4/9…',
          success: 'Chunk uploaded.',
          error: (err) => ({ title: 'Upload failed', message: err.message }),
        }),
      'toast-storm': () => {
        for (let i = 1; i <= 8; i++) toast(`Queued toast #${i} — only 5 visible at once.`);
      },

      'popup-alert': () =>
        popup.alert({ title: 'Scheduled maintenance', message: 'HariFile will be read-only on Sunday between 02:00 and 03:00 UTC.' }),
      'popup-confirm': async () => {
        const ok = await popup.confirm({
          title: 'Move 12 files?',
          message: 'They will be moved to “Archive”. You can undo this later from the file manager.',
          confirmText: 'Move files',
        });
        toast.info(`Confirm resolved: ${ok}`);
      },
      'popup-confirm-danger': deleteDemo,
      'popup-prompt': renameDemo,
      'popup-form': openCustomFormPopup,
      'popup-scroll': openScrollablePopup,
      'popup-stacked': openStackedPopup,
      'popup-header-actions': () =>
        popup.open({
          title: 'photo.jpg',
          size: 'sm',
          headerActions: [
            { icon: 'download', label: 'Download', onClick: () => toast.success('Download clicked (demo) — the popup stays open') },
          ],
          content: `<p class="text-sm leading-relaxed text-slate-400">Header actions are icon buttons next to the close button — the media preview uses one for its download shortcut. They never close the popup by themselves.</p>`,
          actions: [{ label: 'Close', variant: 'primary' }],
        }),
      'popup-locked': () =>
        popup.open({
          title: 'Choice required',
          size: 'xs',
          dismissible: false,
          showClose: false,
          content: `<p class="text-sm leading-relaxed text-slate-400">This popup cannot be dismissed with Escape or the backdrop — pick an option.</p>`,
          actions: [
            { label: 'Decline', variant: 'ghost', onClick: () => toast.warning('Declined (demo)') },
            { label: 'Accept', variant: 'primary', onClick: () => toast.success('Accepted (demo)') },
          ],
        }),
      'popup-large': () =>
        popup.open({
          title: 'Large popup (2xl)',
          size: '2xl',
          content: `
            <div class="grid gap-4 sm:grid-cols-3">
              ${['Storage', 'Distribution', 'Security'].map((word, i) => `
                <div class="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                  <p class="mb-1 text-sm font-semibold text-white">${word}</p>
                  <p class="text-xs leading-relaxed text-slate-400">
                    Sizes: xs, sm, md, lg, xl, 2xl. Complex layouts are just HTML in the body. (Panel ${i + 1}/3)
                  </p>
                </div>`).join('')}
            </div>`,
          actions: [{ label: 'Close', variant: 'primary' }],
        }),
    };

    for (const pos of TOAST_POSITIONS) {
      demos[`toast-pos-${pos}`] = () => toast(`I appear at ${pos.replace('-', ' ')}.`, { position: pos });
    }

    const onClick = (event) => {
      const button = event.target.closest('[data-demo]');
      if (!button) return;
      demos[button.dataset.demo]?.();
    };
    outlet.addEventListener('click', onClick);

    controls.push(
      attachMenu($('[data-demo="menu-dropdown"]', outlet), {
        placement: 'bottom-start',
        items: [
          { label: 'Upload files', icon: 'cloud-upload', hint: 'U', onClick: () => toast.info('Upload (demo)') },
          { label: 'New folder', icon: 'folder-plus', hint: 'N', onClick: () => toast.info('New folder (demo)') },
          { type: 'separator' },
          { label: 'Back to home', icon: 'house', href: '/' },
        ],
      })
    );

    controls.push(
      attachMenu($('[data-demo="menu-hover"]', outlet), {
        trigger: 'hover',
        placement: 'bottom-start',
        items: [
          { label: 'I open on hover', icon: 'sparkles', onClick: () => toast.info('Hover menus work too.') },
          { label: 'Touch falls back to tap', icon: 'monitor-smartphone', onClick: () => toast.info('Tap toggle (demo)') },
        ],
      })
    );

    controls.push(
      attachMenu($('[data-demo="menu-sort"]', outlet), {
        placement: 'bottom-start',
        items: sortMenuItems, // function: re-evaluated at each open
      })
    );

    controls.push(
      attachMenu($('[data-demo="menu-submenu"]', outlet), {
        placement: 'bottom-start',
        items: () => [
          { type: 'label', label: 'report.pdf' },
          ...fileActionItems(),
        ],
      })
    );

    // Right-click zone — touch devices fall back to left-click (same items).
    const contextZone = $('#uikit-context', outlet);
    controls.push(
      attachMenu(contextZone, {
        trigger: 'contextmenu',
        items: () => [
          { type: 'label', label: 'Context actions' },
          ...fileActionItems({ withDanger: true }),
        ],
      })
    );

    const sortableList = $('#uikit-sortable', outlet);
    if (sortableList) {
      controls.push(
        attachSortable(sortableList, {
          itemSelector: '[data-sort-id]',
          onReorder: (keys) => {
            // No store here: apply the committed order to the DOM directly.
            for (const id of keys) {
              sortableList.appendChild(sortableList.querySelector(`[data-sort-id="${id}"]`));
            }
            toast.success(`New order: ${keys.join(' → ')}`);
          },
        })
      );
    }

    this._teardown = () => {
      outlet.removeEventListener('click', onClick);
      for (const control of controls) control.destroy();
    };
  },

  onUnmount() {
    this._teardown?.();
    this._teardown = null;
  },
};
