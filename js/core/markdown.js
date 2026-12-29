/**
 * Safe markdown rendering for user-authored folder descriptions.
 *
 * Descriptions reach ANY viewer of the folder (anonymous visitors included),
 * so the renderer is safe by construction and never relies on the API's
 * server-side stripping: raw HTML is escaped, link/image URLs pass an
 * allowlist checked after entity + percent decoding, images are never
 * clickable, and links open in a new tab with rel="nofollow noopener
 * noreferrer ugc".
 *
 * breaks: true — authors of plain-text descriptions expect their line breaks
 * to survive.
 */
import { marked } from '../vendor/marked.js';
import { escapeHtml } from './dom.js';

/* Decode HTML entities the same way a browser does when reading an href
 * attribute, so entity-obfuscated protocols can't slip past isSafeUrl. */
const decodeEntities = (value) => String(value)
  .replace(/&#(\d{1,7});?/g, (_m, d) => String.fromCodePoint(parseInt(d, 10) % 0x110000))
  .replace(/&#[xX]([0-9a-fA-F]{1,6});?/g, (_m, h) => String.fromCodePoint(parseInt(h, 16) % 0x110000))
  .replace(/&(colon|tab|newline|amp|lt|gt|quot);?/gi,
    (m, n) => ({ colon: ':', tab: '\t', newline: '\n', amp: '&', lt: '<', gt: '>', quot: '"' }[n.toLowerCase()] ?? m));

function isSafeUrl(url) {
  if (typeof url !== 'string' || url.length === 0) return false;
  let decoded = decodeEntities(url);
  try { decoded = decodeURIComponent(decoded); } catch { /* keep as-is */ }
  // Strip whitespace/control chars a browser would ignore, then compare.
  const compact = [...decoded]
    .filter((ch) => ch > ' ' && ch !== '\u007F' && ch !== '\uFEFF')
    .join('').toLowerCase();
  return compact.startsWith('#') || /^(https?:\/\/|mailto:|\/|\?)/.test(compact);
}

const containsImageToken = (tokens) => {
  if (!Array.isArray(tokens)) return false;
  return tokens.some((t) => t.type === 'image' || containsImageToken(t.tokens));
};

let configured = false;
function configure() {
  if (configured) return;
  configured = true;
  marked.use({
    breaks: true,
    renderer: {
      // Raw HTML is never trusted: render it as visible, escaped text.
      html(token) {
        return escapeHtml(token.raw ?? token.text ?? '');
      },
      link(token) {
        // Images must never be clickable, and unsafe protocols must never
        // produce an <a>: keep the inner content, drop the link wrapper.
        if (containsImageToken(token.tokens) || !isSafeUrl(token.href)) {
          return this.parser.parseInline(token.tokens);
        }
        const safeLink = marked.Renderer.prototype.link.call(this, token);
        return safeLink.replace('<a ', '<a target="_blank" rel="nofollow noopener noreferrer ugc" ');
      },
      image(token) {
        if (!isSafeUrl(token.href)) {
          return escapeHtml(token.text || '');
        }
        const safeImage = marked.Renderer.prototype.image.call(this, token);
        return safeImage.replace('<img ', '<img loading="lazy" referrerpolicy="no-referrer" ');
      },
    },
  });
}

/** Never throws: on any parser failure the input degrades to escaped plain text. */
export function renderMarkdown(markdownText) {
  const text = String(markdownText ?? '');
  try {
    configure();
    return marked.parse(text);
  } catch {
    return `<p>${escapeHtml(text)}</p>`;
  }
}
