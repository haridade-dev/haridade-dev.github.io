/**
 * In-house SPA router (no framework).
 *
 * Pages except home/404 are lazy { load() } entries fetched on first visit;
 * a failed load triggers ONE automatic reload, then a terminal error page.
 * Page swaps use the View Transitions API when available (class-based
 * fallback, prefers-reduced-motion support). Emits "app:route" on window.
 * Back/Forward is offered to the overlay stack first (core/layers.js), so
 * Back closes the top layer instead of navigating away.
 *
 * Route: { title, absoluteTitle?, description?, robots?, prerenderStatus?,
 *   deferPrerenderReady?, render(ctx) -> htmlString, onMount?(outlet, ctx),
 *   onUnmount?() } — onUnmount must tear down anything attached outside the
 *   outlet (listeners, timers, observers) or it leaks across navigations.
 * Lazy entry: { load() -> Promise<route> }. ctx = { params, path }.
 */
import { $, refreshIcons } from './dom.js';
import { consumeBackForLayer } from './layers.js';
import { applyRouteMeta, markPrerenderReady } from './meta.js';

// A route module taking longer than this to load gets the top progress bar —
// below it (browser module cache, fast network) the feedback would only flash.
const ROUTE_FEEDBACK_DELAY_MS = 150;

// Loop guard for the automatic reload: sessionStorage-backed so it survives
// the reload itself, with an in-memory fallback when storage is unavailable.
const ROUTE_RELOAD_KEY = 'gofile.routeLoadReload';
let routeReloadAttempted = false;
const shouldAutoReload = () => {
  if (routeReloadAttempted) return false;
  routeReloadAttempted = true;
  try {
    if (sessionStorage.getItem(ROUTE_RELOAD_KEY)) return false;
    sessionStorage.setItem(ROUTE_RELOAD_KEY, '1');
  } catch {
    // Storage blocked: the in-memory flag still prevents a reload loop.
  }
  return true;
};

export class Router {
  #routes = [];
  #outlet;
  #notFound;
  #currentRoute = null;
  #navSeq = 0;
  #feedbackTimer = null;
  #progressEl = null;
  constructor({ outlet, notFound }) {
    this.#outlet = outlet;
    this.#notFound = notFound;
  }

  register(path, route) {
    const keys = [];
    const regex = new RegExp(
      '^' +
        path
          .split('/')
          .map((segment) => {
            if (segment.startsWith(':')) {
              keys.push(segment.slice(1));
              return '([^/]+)';
            }
            return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          })
          .join('/') +
        '/?$'
    );
    this.#routes.push({ regex, keys, route });
    return this;
  }

  start() {
    document.addEventListener('click', this.#onLinkClick);
    window.addEventListener('popstate', this.#onPopState);
    this.#render(location.pathname, { scroll: false });
  }

  navigate(to, { replace = false } = {}) {
    const url = new URL(to, location.origin);
    if (url.pathname === location.pathname && url.search === location.search) return;
    history[replace ? 'replaceState' : 'pushState']({}, '', url.pathname + url.search);
    this.#render(url.pathname, { scroll: true });
  }

  get currentPath() {
    return location.pathname;
  }

  #resolve(pathname) {
    for (const { regex, keys, route } of this.#routes) {
      const match = pathname.match(regex);
      if (!match) continue;
      const params = Object.fromEntries(keys.map((key, i) => [key, decodeURIComponent(match[i + 1])]));
      return { route, params };
    }
    return null;
  }

  // Arrow-function class fields: pre-bound (private methods cannot be .bind() reassigned)
  #onLinkClick = (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const anchor = event.target.closest('a');
    if (!anchor) return;

    const href = anchor.getAttribute('href');
    if (!href || !href.startsWith('/') || href.startsWith('//')) return;
    if (anchor.target || anchor.hasAttribute('download') || anchor.rel === 'external') return;

    event.preventDefault();
    const url = new URL(href, location.origin);
    this.navigate(url.pathname + url.search);
  };

  #onPopState = () => {
    // Open overlays own Back: their sentinel entry is what got popped —
    // close the top layer, don't navigate.
    if (consumeBackForLayer()) return;
    this.#render(location.pathname, { scroll: false });
  };

  #render(path, { scroll }) {
    const match = this.#resolve(path) ?? { route: this.#notFound, params: {} };
    const ctx = { params: match.params, path };
    const navId = ++this.#navSeq;

    // The extra microtask turn normalizes a synchronously-throwing load()
    // into a rejection handled by #failLoad instead of breaking navigation.
    const entry = match.route;
    const loading = Promise.resolve().then(() => (typeof entry?.load === 'function' ? entry.load() : entry));

    clearTimeout(this.#feedbackTimer);
    if (!this.#currentRoute) {
      // First render: outlet is empty — boot spinner (an eager first route
      // commits before any paint, so it never flashes).
      this.#outlet.innerHTML = `
        <div class="flex items-center justify-center py-24 sm:py-32">
          <div class="size-10 animate-spin rounded-full border-2 border-slate-700 border-t-brand-500" role="status" aria-label="Loading"></div>
        </div>`;
    } else {
      this.#feedbackTimer = setTimeout(() => {
        if (navId === this.#navSeq) this.#showProgress();
      }, ROUTE_FEEDBACK_DELAY_MS);
    }

    loading.then(
      (route) => {
        if (navId !== this.#navSeq) return;
        clearTimeout(this.#feedbackTimer);
        this.#hideProgress();
        this.#commit(route, ctx, { scroll });
      },
      (error) => {
        if (navId !== this.#navSeq) return;
        clearTimeout(this.#feedbackTimer);
        this.#hideProgress();
        this.#failLoad(error);
      },
    );
  }

  #commit(route, ctx, { scroll }) {
    const { path } = ctx;

    const commit = () => {
      // A page teardown must never break navigation: report and keep going.
      try {
        this.#currentRoute?.onUnmount?.();
      } catch (error) {
        console.error('[router] onUnmount failed:', error);
      }
      this.#currentRoute = route;

      // Same contract as teardown: a failing render/mount must not break
      // navigation (it would also reject the transition's promises).
      try {
        this.#outlet.innerHTML = route.render(ctx);
        route.onMount?.(this.#outlet, ctx);
      } catch (error) {
        console.error('[router] render failed:', error);
      }

      applyRouteMeta(route, path);
      // The page-done signal fires on every route's first commit, except
      // async-content routes (the file manager), which mark themselves once
      // their content has settled.
      if (!route.deferPrerenderReady) markPrerenderReady();

      refreshIcons();
      window.dispatchEvent(new CustomEvent('app:route', { detail: { path, route } }));
      if (scroll) window.scrollTo({ top: 0, behavior: 'instant' });
    };

    // Route changes commit synchronously: page-transition animations
    // (View Transitions crossfade, outlet fade/slide) were removed — too
    // expensive on devices without GPU acceleration.
    commit();
  }

  /**
   * Terminal handling for a route module that failed to load. One automatic
   * reload heals transient failures; if it already happened, render a
   * deterministic error page.
   */
  #failLoad(error) {
    console.error('[router] route module failed to load:', error);
    if (shouldAutoReload()) {
      location.reload();
      return;
    }
    try {
      this.#currentRoute?.onUnmount?.();
    } catch (unmountError) {
      console.error('[router] onUnmount failed:', unmountError);
    }
    const route = { title: 'Something went wrong', robots: 'noindex' };
    this.#currentRoute = route;
    this.#outlet.innerHTML = `
      <div class="mx-auto flex max-w-lg flex-col items-center py-16 text-center sm:py-24">
        <h1 class="text-2xl font-bold text-white">This page could not be loaded</h1>
        <p class="mt-3 leading-relaxed text-slate-400">
          The connection hiccupped — or the app was updated while you were browsing.
          Reloading fixes almost every case.
        </p>
        <button id="route-load-retry" type="button" class="btn-primary mt-8">Reload</button>
      </div>`;
    $('#route-load-retry', this.#outlet)?.addEventListener('click', () => location.reload());
    applyRouteMeta(route, location.pathname);
    markPrerenderReady();
    window.dispatchEvent(new CustomEvent('app:route', { detail: { path: location.pathname, route } }));
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  #showProgress() {
    if (!this.#progressEl) {
      const el = document.createElement('div');
      el.id = 'route-progress';
      el.className = 'pointer-events-none fixed inset-x-0 top-0 z-[60] hidden h-0.5 overflow-hidden';
      el.setAttribute('role', 'progressbar');
      el.setAttribute('aria-label', 'Loading page');
      el.innerHTML = '<div class="h-full w-2/5 animate-route-progress bg-brand-500 shadow-[0_0_8px_rgb(59_130_246/0.6)]"></div>';
      document.body.appendChild(el);
      this.#progressEl = el;
    }
    this.#progressEl.classList.remove('hidden');
  }

  #hideProgress() {
    this.#progressEl?.classList.add('hidden');
  }
}
