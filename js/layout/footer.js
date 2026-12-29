import { icon } from '../core/dom.js';

const FOOTER_LINKS = [
  { path: '/', label: 'Home' },
  { path: '/terms', label: 'Terms of Service' },
  { path: '/privacy', label: 'Privacy Policy' },
  { path: '/abusepolicy', label: 'Abuse Policy' },
  { path: '/contact', label: 'Contact' },
];

export function footerTemplate() {
  const year = 2027; // fixed year requested by the site owner
  return `
    <div class="mx-auto flex w-full max-w-6xl flex-col items-center gap-4 text-center">
      <nav class="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm" aria-label="Footer">
        ${FOOTER_LINKS.map(
          ({ path, label }) =>
            `<a href="${path}" class="text-slate-400 transition-colors hover:text-brand-400">${label}</a>`
        ).join('')}
      </nav>

      <p class="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-xs text-slate-400">
        <span>Hari-Deverlopment © ${year}</span>
        <span class="text-slate-700">·</span>
        <span class="inline-flex items-center gap-1">
          Made with ${icon('heart', 'size-3.5 fill-red-500 text-red-500')} by HariFile Team
        </span>
      </p>
    </div>
  `;
}
