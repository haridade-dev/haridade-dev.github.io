/**
 * PDF preview — rendered by the browser's own viewer, never by in-page code.
 * The preview is an <iframe> to the file's download URL with ?inline=true:
 * the inline response is only served for non-active content types, so the
 * bytes are parsed by the browser vendor's viewer in a
 * plugin document on the STORAGE origin — nothing PDF-borne ever executes on
 * the app origin, and no PDF-parsing JavaScript is shipped here. isPdfLike()
 * additionally gates on a ".pdf" name as defense in depth.
 *
 * Browser reality: desktop browsers render inline PDFs natively; Android
 * Chrome has no inline viewer and iOS Safari renders only the first page of
 * an iframed PDF — both get pdfFallbackHtml() instead.
 */
import { escapeHtml, icon } from '../core/dom.js';

export function isPdfLike(item) {
  if (!item || item.type !== 'file') return false;
  if (String(item.mimetype ?? '') !== 'application/pdf') return false;
  return /\.pdf$/i.test(String(item.name ?? ''));
}

// iOS/iPadOS report pdfViewerEnabled === true but render only the first page.
export function canRenderPdfInline() {
  if (navigator.pdfViewerEnabled !== true) return false;
  if (/iP(hone|ad|od)/.test(navigator.userAgent)) return false;
  // iPadOS 13+ defaults to a macOS user agent; the touch points give it away.
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return false;
  return true;
}

export function pdfInlineUrl(item) {
  const link = String(item?.link ?? '');
  return `${link}${link.includes('?') ? '&' : '?'}inline=true`;
}

// No sandbox attribute (plugin documents misbehave under one) and no
// spinner (a plugin-document iframe has no reliable load signal) — the
// cross-origin plugin document is the security boundary.
export function pdfFrameHtml(item) {
  const name = String(item?.name ?? 'document.pdf');
  return `<iframe src="${escapeHtml(pdfInlineUrl(item))}" title="${escapeHtml(name)} — PDF preview" class="size-full border-0"></iframe>`;
}

// "Open in new tab" is a top-level navigation every mobile browser handles
// with its full PDF viewer; used by both the lightbox and the inline card.
export function pdfFallbackHtml(item) {
  return `
    <div class="m-auto flex w-full max-w-sm flex-col items-center gap-4 p-6 text-center">
      <span class="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-red-500/10 text-red-400 ring-1 ring-red-500/20">${icon('file-text', 'size-7')}</span>
      <div class="space-y-1.5">
        <p class="text-sm font-semibold text-white">PDF preview isn't available in this browser</p>
        <p class="text-xs leading-relaxed text-slate-400">This browser can't display PDFs inline. Open the file in a new tab to read it in your device's PDF viewer, or download it.</p>
      </div>
      <div class="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
        <a href="${escapeHtml(pdfInlineUrl(item))}" target="_blank" rel="noopener" class="btn-primary w-full sm:w-auto">${icon('external-link', 'size-4')} Open in new tab</a>
        <a href="${escapeHtml(String(item?.link ?? ''))}" rel="noopener" class="btn-secondary w-full sm:w-auto">${icon('download', 'size-4')} Download</a>
      </div>
    </div>`;
}
