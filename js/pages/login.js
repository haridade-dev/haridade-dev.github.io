import { escapeHtml, icon, refreshIcons } from '../core/dom.js';
import { toast } from '../ui/toast.js';
import { accountsReady, addAccountByToken } from '../accounts/accountService.js';
import { accountDisplayName } from '../accounts/identity.js';
import { navigate } from '../core/navigation.js';

function describeFailure(error) {
  if (error?.kind === 'invalid' || error?.kind === 'input') {
    // 'invalid' = rejected by the API, 'input' = malformed link — same message to the user either way.
    return 'This login link is invalid or has expired. Request a fresh one from the account menu in the sidebar.';
  }
  if (error?.kind === 'rateLimit') {
    return 'Too many attempts — please wait a minute, then open the link again.';
  }
  return 'The HariFile API could not be reached. Check your connection, then open the link again.';
}

export const loginPage = {
  title: 'Logging in',
  description: 'Signing you in to your HariFile account.',
  robots: 'noindex', // token-bearing URLs must never be indexed (also disallowed in robots.txt)

  // Same guard as the /myfiles redirect: onMount is async (boot + network), so
  // if the user navigates away mid-flight the continuation must not act — no
  // stray toast, no forced navigation yanking them off the page they chose.
  destroyed: false,

  render() {
    return `
      <div class="mx-auto flex max-w-md flex-col items-center gap-4 py-24 text-center">
        <span class="size-10 animate-spin rounded-full border-2 border-slate-700 border-t-brand-500" role="status" aria-label="Loading"></span>
        <p class="text-sm text-slate-400">Signing you in…</p>
      </div>
    `;
  },

  async onMount(outlet, ctx) {
    this.destroyed = false;
    try {
      // Never race the boot sequence (a guest might be getting minted).
      await accountsReady;
      if (this.destroyed) return;
      const account = await addAccountByToken(ctx.params.token);
      if (this.destroyed) return;
      toast.success(`Signed in as ${accountDisplayName(account)}`);
      navigate('/', { replace: true });
    } catch (error) {
      if (this.destroyed) return;
      console.error('[login] failed:', error);
      outlet.innerHTML = `
        <div class="mx-auto max-w-md py-24">
          <div class="panel flex flex-col items-center gap-4 p-8 text-center">
            <span class="flex size-12 items-center justify-center rounded-full bg-red-500/10 text-red-400 ring-1 ring-red-500/25">
              ${icon('key-round', 'size-6')}
            </span>
            <h1 class="text-lg font-semibold text-white">This login link didn't work</h1>
            <p class="text-sm leading-relaxed text-slate-400">${escapeHtml(describeFailure(error))}</p>
            <a href="/" class="btn-primary mt-2">${icon('house', 'size-4')} Back to home</a>
          </div>
        </div>
      `;
      refreshIcons();
    }
  },

  onUnmount() {
    this.destroyed = true;
  },
};
