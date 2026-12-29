/**
 * Text preview — bytes fetched from the file's download URL through a Range
 * request capped at TEXT_PREVIEW_MAX_BYTES (gofileDownload's CORS allows
 * credentialed gofile.io fetches with Range, and only the fetched bytes count
 * as traffic), decoded as UTF-8 and rendered ESCAPED — never iframed: active
 * markup served inline on the storage origin would be stored XSS (the same
 * reason isInlineSafe blocks it there).
 */
import { escapeHtml, formatBytes, icon, refreshIcons } from '../core/dom.js';

export const TEXT_PREVIEW_MAX_BYTES = 1024 * 1024;
const OFFER_MAX_SIZE = 100 * 1024 * 1024;

const EXTRA_MIMETYPES = new Set([
  'application/json',
  'application/xml',
  'application/javascript',
  'application/x-javascript',
  'application/typescript',
  'application/x-sh',
  'application/x-python-code',
  'application/x-httpd-php',
  'application/sql',
  'application/yaml',
  'application/x-yaml',
  'application/toml',
]);

export function isTextLike(item) {
  if (!item || item.type !== 'file') return false;
  if (Number(item.size) > OFFER_MAX_SIZE) return false;
  const mime = String(item.mimetype ?? '').toLowerCase().split(';')[0].trim();
  return mime.startsWith('text/') || EXTRA_MIMETYPES.has(mime);
}

export async function fetchTextPreview(item, { signal } = {}) {
  const response = await fetch(String(item?.link ?? ''), {
    headers: { Range: `bytes=0-${TEXT_PREVIEW_MAX_BYTES - 1}` },
    credentials: 'include',
    signal,
  });
  if (response.status !== 206 && !response.ok) throw new Error(`http-${response.status}`);
  // A missing/expired download auth stamp redirects to the /d/ page (HTML).
  const contentType = response.headers.get('Content-Type') ?? '';
  if (response.redirected || contentType.includes('text/html')) throw new Error('auth');

  let total = Number(item?.size) || 0;
  const rangeMatch = /^bytes \d+-\d+\/(\d+)$/.exec(response.headers.get('Content-Range') ?? '');
  if (rangeMatch) total = Number(rangeMatch[1]);

  let bytes;
  let overflow = false;
  if (response.status === 206) {
    bytes = new Uint8Array(await response.arrayBuffer());
  } else {
    // Range ignored: read up to the cap, then drop the rest of the body.
    const reader = response.body.getReader();
    const chunks = [];
    let received = 0;
    while (received < TEXT_PREVIEW_MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      if (received >= TEXT_PREVIEW_MAX_BYTES) overflow = true;
    }
    await reader.cancel().catch(() => {});
    bytes = new Uint8Array(Math.min(received, TEXT_PREVIEW_MAX_BYTES));
    let offset = 0;
    for (const chunk of chunks) {
      if (offset >= bytes.byteLength) break;
      const slice = chunk.subarray(0, bytes.byteLength - offset);
      bytes.set(slice, offset);
      offset += slice.byteLength;
    }
  }
  // Non-fatal decode: the cap can split a multi-byte character at the boundary.
  return {
    text: new TextDecoder('utf-8').decode(bytes),
    truncated: overflow || total > bytes.byteLength,
    totalSize: total,
  };
}

export function textPreviewHtml({ text, truncated, totalSize }) {
  return `
    <div class="flex size-full min-h-0 flex-col">
      ${truncated ? `<p class="shrink-0 border-b border-white/10 px-4 py-2 text-xs text-slate-400">Showing the first ${formatBytes(TEXT_PREVIEW_MAX_BYTES)}${totalSize ? ` of ${formatBytes(totalSize)}` : ''} — download the file to view it in full.</p>` : ''}
      ${text === ''
        ? `<p class="p-4 text-xs text-slate-500">This file is empty.</p>`
        : `<pre class="min-h-0 flex-1 overflow-auto whitespace-pre p-4 font-mono text-xs leading-relaxed text-slate-300">${escapeHtml(text)}</pre>`}
    </div>`;
}

const loadingHtml = `<span data-spinner class="absolute inset-0 flex items-center justify-center text-slate-500">${icon('loader-circle', 'size-8 animate-spin')}</span>`;
const errorHtml = `<p class="absolute inset-0 flex items-center justify-center px-6 text-center text-xs text-slate-400">This file could not be loaded.</p>`;

/** Fills a positioned container with the loading → content/error states; returns the AbortController. */
export function fillTextPreview(container, item) {
  const controller = new AbortController();
  container.innerHTML = loadingHtml;
  refreshIcons();
  fetchTextPreview(item, { signal: controller.signal })
    .then((result) => {
      if (!controller.signal.aborted) container.innerHTML = textPreviewHtml(result);
    })
    .catch(() => {
      if (!controller.signal.aborted) container.innerHTML = errorHtml;
    });
  return controller;
}
