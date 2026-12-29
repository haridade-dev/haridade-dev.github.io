/**
 * Mimetype → presentation mapping for file rows (Lucide icon + accent color);
 * folders are handled by the templates directly.
 *
 * Class strings are full literals on purpose (Tailwind static scanning).
 */

import { isPdfLike } from './pdfPreview.js';
import { isTextLike } from './textPreview.js';

const MIME_RULES = [
  { match: (m) => m.startsWith('image/'), icon: 'file-image', classes: 'text-violet-400' },
  { match: (m) => m.startsWith('video/'), icon: 'file-video', classes: 'text-rose-400' },
  { match: (m) => m.startsWith('audio/'), icon: 'file-audio', classes: 'text-emerald-400' },
  { match: (m) => m === 'application/pdf', icon: 'file-text', classes: 'text-red-400' },
  { match: (m) => m.startsWith('text/'), icon: 'file-text', classes: 'text-sky-400' },
  {
    match: (m) => /zip|x-7z|x-rar|x-tar|gzip|x-bzip|x-xz|compressed/.test(m),
    icon: 'file-archive',
    classes: 'text-amber-400',
  },
  {
    match: (m) => /json|javascript|xml|x-sh|x-python|x-httpd-php/.test(m),
    icon: 'file-code',
    classes: 'text-teal-400',
  },
  {
    match: (m) => /spreadsheet|excel|csv/.test(m),
    icon: 'file-spreadsheet',
    classes: 'text-green-400',
  },
  {
    match: (m) => /presentation|powerpoint/.test(m),
    icon: 'presentation',
    classes: 'text-orange-400',
  },
  {
    match: (m) => /wordprocessingml|msword|opendocument/.test(m),
    icon: 'file-text',
    classes: 'text-blue-400',
  },
  { match: (m) => m === 'application/json', icon: 'file-json', classes: 'text-teal-400' },
];

const DEFAULT_FILE = { icon: 'file', classes: 'text-slate-400' };

export function iconForMimetype(mimetype = '') {
  const mime = String(mimetype).toLowerCase();
  for (const rule of MIME_RULES) {
    if (rule.match(mime)) return rule;
  }
  return DEFAULT_FILE;
}

export function isPreviewable(item) {
  if (!item || item.type !== 'file') return false;
  const m = String(item.mimetype ?? '');
  return m.startsWith('image/') || m.startsWith('video/') || m.startsWith('audio/') || isPdfLike(item) || isTextLike(item);
}

// The prev/next playlist for the preview popup: every previewable item of
// the listing, in list order. Frozen / overloaded files are excluded —
// they cannot be viewed (same gates as the row's Preview action).
export function previewableItems(items) {
  return (items ?? []).filter((item) => isPreviewable(item) && !item.isFrozen && !item.overloaded);
}
