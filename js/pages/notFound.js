import { icon } from '../core/dom.js';

export const notFoundPage = {
  title: 'Page not found',
  description: 'This page does not exist.',
  robots: 'noindex',
  // Carries a real 404 status for bots.
  prerenderStatus: 404,
  render() {
    return `
      <div class="mx-auto flex max-w-lg flex-col items-center py-16 text-center sm:py-24">
        <p class="bg-gradient-to-br from-brand-400 to-cyan-400 bg-clip-text text-7xl font-black tracking-tight text-transparent sm:text-8xl">404</p>
        <h1 class="mt-4 text-2xl font-bold text-white">This page drifted away</h1>
        <p class="mt-3 leading-relaxed text-slate-400">
          The link you followed does not exist — or the content has expired, like an old share.
        </p>
        <a href="/" class="btn-primary mt-8">
          ${icon('house', 'size-4')} Back to home
        </a>
      </div>
    `;
  },
};
