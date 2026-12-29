/**
 * App shell: renders the persistent chrome (sidebar, header, footer) once;
 * only #page is swapped by the router. The account area is delegated to
 * layout/accountArea.js; everything else in the chrome lives here.
 */
import { $, $$, refreshIcons } from '../core/dom.js';
import { pushLayer, removeLayer } from '../core/layers.js';
import { lockScroll } from '../core/scrollLock.js';
import { sidebarTemplate, NAV_ITEMS } from './sidebar.js';
import { headerTemplate } from './header.js';
import { footerTemplate } from './footer.js';
import { initAccountArea } from './accountArea.js';
import { initUploadTray } from '../uploads/uploadTray.js';
import { hideAds } from '../core/adsOptional.js';

const COLLAPSE_STORAGE_KEY = 'gofile.sidebar.collapsed';
const MOBILE_QUERY = '(max-width: 1023.5px)';

export function initShell(mount) {
  // localStorage can THROW here (blocked site data: "block all cookies"
  // browser modes) — an uncaught throw at boot would take the whole SPA down
  // with it. The sidebar simply falls back to its default state.
  let collapsed = false;
  try {
    collapsed = localStorage.getItem(COLLAPSE_STORAGE_KEY) === '1';
  } catch {
    /* storage blocked */
  }

  mount.innerHTML = `
    <div class="relative flex min-h-dvh">
      <div id="sidebar-overlay" class="pointer-events-none fixed inset-0 z-40 bg-surface-base/70 opacity-0 lg:hidden"></div>

      <aside id="sidebar" data-collapsed="${collapsed ? 'true' : 'false'}"
             class="group/sidebar fixed inset-y-0 left-0 z-50 flex w-72 -translate-x-full flex-col border-r border-white/10 bg-surface-raised lg:sticky lg:top-0 lg:z-auto lg:h-dvh lg:translate-x-0 lg:data-[collapsed=true]:w-[4.5rem]">
        ${sidebarTemplate()}
      </aside>

      <div class="flex min-h-dvh min-w-0 flex-1 flex-col">
        <!-- Solid header: backdrop blur was dropped (CPU cost without GPU);
             bg-surface-base matches the page background, so the header/page
             transition stays seamless -->
        <header id="app-header" class="sticky top-0 z-30 border-b border-white/10 bg-surface-base">
          ${headerTemplate()}
        </header>

        <!-- Ad slot (core/ads.js) — outside #page so route swaps never touch it. -->
        <div id="ad-slot" class="hidden flex-col items-center gap-1 border-b border-white/10 px-4 py-3"></div>

        <main id="page" class="w-full flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-10 lg:py-8" tabindex="-1"></main>

        <footer id="app-footer" class="border-t border-white/10 px-4 py-6 sm:px-6 lg:px-10">
          ${footerTemplate()}
        </footer>
      </div>
    </div>
  `;

  const sidebar = $('#sidebar');
  const overlay = $('#sidebar-overlay');
  const toggleButton = $('#sidebar-toggle');
  const closeButton = $('#sidebar-close');

  const isMobile = () => window.matchMedia(MOBILE_QUERY).matches;

  /** Keep the header toggle's aria-expanded truthful in both modes. */
  function syncToggleAria() {
    const expanded = isMobile()
      ? !sidebar.classList.contains('-translate-x-full')
      : sidebar.dataset.collapsed !== 'true';
    toggleButton?.setAttribute('aria-expanded', String(expanded));
  }

  // While the drawer is open it behaves as an overlay: the page behind is
  // scroll-locked (touch gestures would otherwise chain to the document and
  // could scroll the background or trigger pull-to-refresh), and it joins the
  // shared layer stack so Escape closes it — after any popup/menu above it.
  let releaseScrollLock = null;
  let drawerLayer = null;

  function openSidebar() {
    sidebar.classList.remove('-translate-x-full');
    overlay.classList.remove('opacity-0', 'pointer-events-none');
    releaseScrollLock ??= lockScroll();
    drawerLayer ??= pushLayer({ onEscape: () => closeSidebar() });
    syncToggleAria();
    sidebar.querySelector('a, button')?.focus({ preventScroll: true });
  }

  function closeSidebar({ restoreFocus = false } = {}) {
    if (isMobile()) sidebar.classList.add('-translate-x-full');
    overlay.classList.add('opacity-0', 'pointer-events-none');
    releaseScrollLock?.();
    releaseScrollLock = null;
    if (drawerLayer) {
      removeLayer(drawerLayer);
      drawerLayer = null;
    }
    syncToggleAria();
    if (restoreFocus) toggleButton?.focus({ preventScroll: true });
  }

  closeButton?.addEventListener('click', () => closeSidebar({ restoreFocus: true }));
  overlay?.addEventListener('click', () => closeSidebar());

  function applyCollapsed(state) {
    sidebar.dataset.collapsed = String(state);
    try {
      localStorage.setItem(COLLAPSE_STORAGE_KEY, state ? '1' : '0');
    } catch {
      /* storage blocked: the preference just won't persist */
    }
    syncToggleAria();
  }

  toggleButton?.addEventListener('click', () => {
    if (isMobile()) openSidebar();
    else applyCollapsed(sidebar.dataset.collapsed !== 'true');
  });

  window.matchMedia(MOBILE_QUERY).addEventListener('change', () => {
    // Drawer state resets when crossing the breakpoint.
    releaseScrollLock?.();
    releaseScrollLock = null;
    if (drawerLayer) {
      removeLayer(drawerLayer);
      drawerLayer = null;
    }
    syncToggleAria();
  });
  syncToggleAria();

  initAccountArea();

  /* Upload tray: global upload progress — outside #page so it survives
     navigation. */
  initUploadTray();

  const headerTitle = $('#header-title');

  const setNavActive = (link, isActive) => {
    link.classList.toggle('bg-brand-500/10', isActive);
    link.classList.toggle('text-brand-300', isActive);
    link.classList.toggle('shadow-[inset_0_0_0_1px_rgb(59_130_246/0.25)]', isActive);
    link.classList.toggle('text-slate-400', !isActive);
    if (isActive) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  };

  window.addEventListener('app:route', (event) => {
    const { path, route } = event.detail;

    hideAds();
    if (headerTitle) headerTitle.textContent = route.title ?? 'HariFile';

    for (const link of $$('[data-nav]')) {
      const item = NAV_ITEMS.find((entry) => entry.path === link.dataset.navPath);
      const isActive = item?.exact ? path === item.path : path === item.path || path.startsWith(item.path + '/');
      setNavActive(link, isActive);
    }

    closeSidebar();
  });

  // Content browsing lives under /d/<id> for everyone (owners and visitors),
  // so the path alone cannot decide whether "File Manager" is active — the
  // file manager reports the ownership once the content is loaded, and the
  // item is highlighted only while browsing the ACTIVE account's own content.
  window.addEventListener('app:files-context', (event) => {
    if (!location.pathname.startsWith('/d/')) return;
    const link = $('[data-nav-path="/myfiles"]');
    if (link) setNavActive(link, event.detail?.ownerView === true);
  });

  refreshIcons();

  return { closeSidebar };
}
