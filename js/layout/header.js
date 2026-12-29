import { icon } from '../core/dom.js';

export function headerTemplate() {
  return `
    <!-- Asymmetric padding on desktop: the sidebar toggle hugs the sidebar
         (same 16px offset as mobile, mirroring the sidebar's own p-4), while
         the right side keeps the page content's wider lg:px-10 alignment. -->
    <div class="flex h-16 items-center gap-3 px-4 sm:px-6 lg:pl-4 lg:pr-10">
      <button id="sidebar-toggle" class="icon-btn" aria-label="Toggle sidebar" aria-expanded="false" aria-controls="sidebar">
        ${icon('menu', 'size-5')}
      </button>

      <!-- Chrome page label, deliberately NOT an h1: each page provides its
           own single h1 (home hero, folder name, legal/api/faq headers…). -->
      <div id="header-title" class="min-w-0 truncate text-base font-semibold text-white sm:text-lg">Home</div>
    </div>
  `;
}
