/**
 * NOTE: responsive/state variants are written as full literal class strings on
 * purpose — Tailwind scans source files statically, so dynamically composed
 * class names would never make it into the compiled CSS.
 */
import { icon, discordIcon } from '../core/dom.js';

export const NAV_ITEMS = [
  { path: '/', label: 'Home', icon: 'house', exact: true },
  { path: '/myfiles', label: 'File Manager', icon: 'folder-open' },
  { path: '/premium', label: 'Premium', icon: 'crown' },
  { path: '/api', label: 'API', icon: 'braces' },
  { path: '/faq', label: 'FAQ', icon: 'circle-help' },
  { path: '/contact', label: 'Contact', icon: 'mail' },
];

function navLink({ path, label, icon: iconName }) {
  return `
    <a href="${path}" data-nav data-nav-path="${path}"
       class="group/link relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400 transition-colors duration-150 hover:bg-white/5 hover:text-white lg:group-data-[collapsed=true]/sidebar:justify-center">
      ${icon(iconName, 'size-5 shrink-0')}
      <span class="truncate lg:group-data-[collapsed=true]/sidebar:hidden">${label}</span>
      <span class="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 rounded-lg border border-white/10 bg-surface-overlay px-2.5 py-1 text-xs font-medium whitespace-nowrap text-white shadow-md lg:group-data-[collapsed=true]/sidebar:group-hover/link:block">${label}</span>
    </a>
  `;
}

export function sidebarTemplate() {
  return `
    <div class="flex h-full flex-col gap-5 overflow-y-auto overscroll-y-contain p-4">
      <div class="flex items-center gap-2.5 px-1 pt-1 lg:group-data-[collapsed=true]/sidebar:justify-center lg:group-data-[collapsed=true]/sidebar:px-0">
        <a href="/" class="flex min-w-0 items-center gap-2.5" aria-label="HariFile home">
          <img src="/assets/img/logo-small-70.png" alt="" width="70" height="48"
               class="h-9 w-auto shrink-0 lg:group-data-[collapsed=true]/sidebar:h-6" />
          <span class="truncate text-xl font-bold text-white lg:group-data-[collapsed=true]/sidebar:hidden">HariFile</span>
        </a>
        <button id="sidebar-close" class="icon-btn ml-auto lg:hidden" aria-label="Close sidebar">
          ${icon('x', 'size-5')}
        </button>
      </div>

      <!-- Boot skeleton; account rows render after boot. -->
      <div>
        <div id="account-list" class="flex max-h-60 flex-col gap-1 overflow-y-auto overscroll-y-contain">
          <div class="flex items-center gap-3 rounded-xl px-3 py-2.5 lg:group-data-[collapsed=true]/sidebar:justify-center lg:group-data-[collapsed=true]/sidebar:px-2" aria-hidden="true">
            <span class="size-9 shrink-0 animate-pulse rounded-full bg-white/10"></span>
            <span class="min-w-0 flex-1 lg:group-data-[collapsed=true]/sidebar:hidden">
              <span class="mb-1.5 block h-3 w-24 animate-pulse rounded-full bg-white/10"></span>
              <span class="block h-2.5 w-16 animate-pulse rounded-full bg-white/5"></span>
            </span>
          </div>
        </div>
        <button id="add-account" type="button"
                class="mt-1 flex w-full items-center gap-3 rounded-xl border border-dashed border-white/15 px-3 py-2.5 text-sm font-medium text-slate-400 transition-colors duration-150 hover:border-white/30 hover:bg-white/5 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 lg:group-data-[collapsed=true]/sidebar:justify-center lg:group-data-[collapsed=true]/sidebar:border-transparent lg:group-data-[collapsed=true]/sidebar:px-2">
          <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/5">
            ${icon('plus', 'size-4 shrink-0')}
          </span>
          <span class="lg:group-data-[collapsed=true]/sidebar:hidden">Add account</span>
        </button>
      </div>

      <nav class="flex flex-col gap-1" aria-label="Main">
        ${NAV_ITEMS.map(navLink).join('')}
      </nav>

      <div class="mt-auto flex flex-col gap-1 border-t border-white/10 pt-3">
        <a href="https://discord.gg/2WuGMEtr8F" target="_blank" rel="noopener noreferrer"
           aria-label="Discord"
           class="group/link relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400 transition-colors duration-150 hover:bg-white/5 hover:text-white lg:group-data-[collapsed=true]/sidebar:justify-center">
          ${discordIcon('size-5 shrink-0')}
          <span class="truncate lg:group-data-[collapsed=true]/sidebar:hidden">Discord</span>
          ${icon('external-link', 'size-3.5 ml-auto text-slate-600 lg:group-data-[collapsed=true]/sidebar:hidden')}
          <span class="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 rounded-lg border border-white/10 bg-surface-overlay px-2.5 py-1 text-xs font-medium whitespace-nowrap text-white shadow-md lg:group-data-[collapsed=true]/sidebar:group-hover/link:block">discord.gg/2WuGMEtr8F</span>
        </a>
      </div>
    </div>
  `;
}
