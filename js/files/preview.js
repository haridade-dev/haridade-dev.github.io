/**
 * Media preview (image / video / audio) on popup.js's 'media' variant, plus
 * PDFs through the browser's native viewer (files/pdfPreview.js) and text
 * files fetched + rendered escaped (files/textPreview.js).
 *
 * Desktop: the dialog shrink-wraps the media, so the media is sized to its
 * natural dimensions (video metadata fetched via preload="metadata") and
 * capped to the viewport minus the header. Mobile: the dialog is full-bleed
 * and CSS object-contain does the fitting; the media is centered by auto
 * margins — NOT items-center, which would clip the TOP of an overflowing
 * media under the header (auto margins clamp to 0 on overflow, so only the
 * bottom can clip).
 *
 * Playlist navigation swaps the media IN PLACE instead of reopening the
 * popup, preserving the layer stack and the browser-Back sentinel.
 * ArrowLeft/Right navigate except while the player (or a focused PDF
 * iframe) holds focus, where the keys keep their native role.
 *
 * The single-file view (/d/{fileUuid}) renders its preview inline in the
 * page instead — see mountInlinePreview(). Video/audio autoplay on open
 * and on navigation: the triggering gesture is the sticky activation most
 * autoplay policies require; where a stricter policy blocks it, the player
 * just starts paused.
 */
import { escapeHtml, icon, refreshIcons } from '../core/dom.js';
import { popup } from '../ui/popup.js';
import { isPdfLike, canRenderPdfInline, pdfFrameHtml, pdfFallbackHtml } from './pdfPreview.js';
import { isTextLike, fillTextPreview } from './textPreview.js';

const MOBILE_MAX_WIDTH = 640; // Tailwind 'sm' breakpoint
const VIEWPORT_MARGIN = 48; // media-variant wrap padding on sm+ (p-6 × 2)

// Desktop only: the dialog is media + header, so the measured header
// height comes out of the vertical budget.
function fitMedia(media, naturalWidth, naturalHeight) {
  if (!naturalWidth || !naturalHeight) return;
  if (window.innerWidth < MOBILE_MAX_WIDTH) {
    media.style.width = '';
    media.style.height = '';
    return;
  }
  const headerHeight = media.closest('[data-dialog]')?.querySelector('header')?.offsetHeight ?? 0;
  const scale = Math.min(
    1,
    (window.innerWidth - VIEWPORT_MARGIN) / naturalWidth,
    (window.innerHeight - VIEWPORT_MARGIN - headerHeight) / naturalHeight
  );
  media.style.width = `${Math.round(naturalWidth * scale)}px`;
  media.style.height = `${Math.round(naturalHeight * scale)}px`;
}

export function openMediaPreview(item, { playlist, index = 0, onDownload } = {}) {
  const items = Array.isArray(playlist) && playlist.length > 0 ? playlist : [item];
  let current = Math.min(Math.max(index, 0), items.length - 1);
  const navigable = items.length > 1;

  // A lone audio file keeps its plain small popup — there is nothing to
  // maximize on a player bar.
  if (!navigable && String(item.mimetype ?? '').startsWith('audio/')) {
    popup.open({
      title: item.name,
      size: 'md',
      headerActions: onDownload ? [{ icon: 'download', label: 'Download', onClick: () => onDownload(item) }] : [],
      content: `<audio controls autoplay class="w-full" src="${escapeHtml(item.link ?? '')}">Your browser cannot play this audio.</audio>`,
    });
    return;
  }

  let popupHandle = null;
  let media = null;
  let textController = null;
  let prevButton = null;
  let nextButton = null;
  let counterEl = null;
  const natural = { width: 0, height: 0 };
  const applyFit = () => media && fitMedia(media, natural.width, natural.height);
  const onResize = () => applyFit();

  function showItem(next, { initial = false } = {}) {
    if (next < 0 || next >= items.length) return; // the ends: no wrap
    if (!initial && next === current) return;
    current = next;
    const entry = items[current];
    const mime = String(entry.mimetype ?? '');
    const isVideo = mime.startsWith('video/');
    const isAudio = mime.startsWith('audio/');
    const isPdf = isPdfLike(entry);
    const isText = isTextLike(entry);
    const src = escapeHtml(entry.link ?? '');
    const name = escapeHtml(entry.name ?? '');

    popupHandle.setTitle(entry.name ?? '');
    if (counterEl) counterEl.textContent = `${current + 1} / ${items.length}`;
    if (prevButton) prevButton.disabled = current === 0;
    if (nextButton) nextButton.disabled = current === items.length - 1;
    // A button disabled while focused drops focus to <body> — out of the
    // dialog's keyboard reach. Hand it to the dialog so arrows keep working.
    if (document.activeElement?.disabled) popupHandle.dialog.focus({ preventScroll: true });

    // Pause the outgoing media before dropping it, or it keeps playing (and
    // downloading) after removal. (Images have no pause — duck-typed.)
    media?.pause?.();
    media = null;
    textController?.abort();
    textController = null;
    natural.width = 0;
    natural.height = 0;

    const body = popupHandle.body;
    popupHandle.dialog.classList.remove('popup-dialog-pdf', 'popup-dialog-text');

    // PDF: the browser's own viewer in a cross-origin iframe, or the mobile
    // fallback panel (files/pdfPreview.js). No spinner — a plugin-document
    // iframe has no reliable load signal. Sizing: an explicit height on the
    // flex-1 BODY cannot work (flex-basis: 0% overrides it), so the DIALOG
    // gets the near-viewport .popup-dialog-pdf class (input.css).
    if (isPdf) {
      const inline = canRenderPdfInline();
      popupHandle.dialog.classList.toggle('popup-dialog-pdf', inline);
      body.innerHTML = inline ? pdfFrameHtml(entry) : pdfFallbackHtml(entry);
      refreshIcons(); // the fallback panel carries icons
      return;
    }

    // Text: fetched and rendered escaped (files/textPreview.js). No natural
    // size either — same fixed-dialog trick (.popup-dialog-text).
    if (isText) {
      popupHandle.dialog.classList.add('popup-dialog-text');
      textController = fillTextPreview(body, entry);
      return;
    }

    const mediaHtml = isVideo
      ? `<video controls autoplay playsinline preload="metadata" class="m-auto max-h-full max-w-full object-contain max-sm:size-full" ${entry.thumbnail ? `poster="${escapeHtml(entry.thumbnail)}"` : ''}><source src="${src}" />Your browser cannot play this video.</video>`
      : isAudio
        ? `<audio controls autoplay class="m-auto w-72 max-w-full sm:w-96" src="${src}">Your browser cannot play this audio.</audio>`
        : `<img src="${src}" alt="${name}" class="m-auto max-h-full max-w-full object-contain" />`;

    body.innerHTML = `
      <span data-spinner class="absolute inset-0 flex items-center justify-center text-slate-500">${icon('loader-circle', 'size-8 animate-spin')}</span>
      ${mediaHtml}`;
    refreshIcons();

    media = body.querySelector(isVideo ? 'video' : isAudio ? 'audio' : 'img');
    const spinner = body.querySelector('[data-spinner]');
    const fail = () => {
      spinner?.remove();
      body.insertAdjacentHTML(
        'beforeend',
        `<p class="absolute inset-0 flex items-center justify-center px-6 text-center text-xs text-slate-400">This media could not be loaded.</p>`
      );
    };
    const ready = () => {
      if (isAudio) {
        spinner?.remove();
        return; // no natural dimensions: the fixed-width bar needs no fit
      }
      natural.width = isVideo ? media.videoWidth : media.naturalWidth;
      natural.height = isVideo ? media.videoHeight : media.naturalHeight;
      if (!natural.width || !natural.height) return fail();
      spinner?.remove();
      applyFit();
    };
    if (isVideo || isAudio) {
      if (media.readyState >= 1) ready(); // HAVE_METADATA
      else media.addEventListener('loadedmetadata', ready, { once: true });
    } else if (media.complete) {
      media.naturalWidth ? ready() : fail(); // cached: load already fired
    } else {
      media.addEventListener('load', ready, { once: true });
    }
    // capture: with a <source> child the error event fires ON the source and
    // does not bubble — the capture phase still sees it.
    media.addEventListener('error', fail, { once: true, capture: true });
  }

  function onKeydown(event) {
    if (event.defaultPrevented || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    if (event.target instanceof HTMLMediaElement) return;
    event.preventDefault();
    showItem(current + (event.key === 'ArrowRight' ? 1 : -1));
  }

  const handle = popup.open({
    title: items[current].name,
    variant: 'media',
    headerActions: [
      ...(navigable
        ? [
            { icon: 'chevron-left', label: 'Previous media', onClick: () => showItem(current - 1) },
            { icon: 'chevron-right', label: 'Next media', onClick: () => showItem(current + 1) },
          ]
        : []),
      ...(onDownload ? [{ icon: 'download', label: 'Download', onClick: () => onDownload(items[current]) }] : []),
    ],
    // Min sizes give the dialog presence while dimensions load (spinner) and
    // keep very small media from collapsing the popup (and its header).
    bodyClass: 'relative min-h-40 min-w-64 p-0 sm:min-w-80',
    content: '',
    onOpen(body, handle) {
      popupHandle = handle;
      if (navigable) {
        const buttons = handle.root.querySelectorAll('[data-header-action]');
        prevButton = buttons[0] ?? null;
        nextButton = buttons[1] ?? null;
        handle.root
          .querySelector('header h2')
          ?.insertAdjacentHTML(
            'afterend',
            `<span data-preview-counter class="shrink-0 text-xs font-medium tabular-nums text-slate-400"></span>`
          );
        counterEl = handle.root.querySelector('[data-preview-counter]');
        handle.dialog.addEventListener('keydown', onKeydown);
      }
      showItem(current, { initial: true });
      window.addEventListener('resize', onResize);
    },
  });
  handle.closed.finally(() => {
    window.removeEventListener('resize', onResize);
    media?.pause?.(); // the close animation stays silent (images: no-op)
    textController?.abort();
  });
}

/**
 * Single-file view: the preview renders inline in the page (fileViewTemplate),
 * not in this popup — drop the spinner and the min-* placeholders once the
 * dimensions are known. Audio cards need no wiring (a player bar has nothing
 * to "load"); sizing is pure CSS, so no fit pass; the manager owns pausing.
 */
export function mountInlinePreview(card) {
  const media = card.querySelector('img, video');
  if (!media) return; // audio: nothing to wait for
  const spinner = card.querySelector('[data-spinner]');
  const ready = () => {
    spinner?.remove();
    card.classList.remove('min-h-40', 'min-w-64');
  };
  const fail = () => {
    spinner?.remove();
    card.insertAdjacentHTML(
      'beforeend',
      `<p class="absolute inset-0 flex items-center justify-center px-6 text-center text-xs text-slate-400">This media could not be loaded.</p>`
    );
  };
  if (media.tagName === 'VIDEO') {
    if (media.readyState >= 1) ready(); // HAVE_METADATA
    else media.addEventListener('loadedmetadata', ready, { once: true });
  } else if (media.complete) {
    media.naturalWidth ? ready() : fail(); // cached: load already fired
  } else {
    media.addEventListener('load', ready, { once: true });
  }
  // capture: with a <source> child the error event fires ON the source and
  // does not bubble — the capture phase still sees it.
  media.addEventListener('error', fail, { once: true, capture: true });
}
