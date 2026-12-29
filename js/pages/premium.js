/**
 * Checkout entry points live in checkout/checkout.js (shared with the
 * /myprofile plan actions) so every entry point opens the same flows. The
 * page is deliberately static — only the owned-card badge and CTA are
 * account-aware; plan detail lives on /myprofile, and every purchase applies
 * to the ACTIVE account. Pricing is hardcoded copy (PRICING in
 * checkout/checkout.js).
 */
import { icon, refreshIcons } from '../core/dom.js';
import { store, getActiveAccount } from '../accounts/accountStore.js';
import { accountsReady } from '../accounts/accountService.js';
import { isGuestAccount } from '../accounts/identity.js';
import { openSignInPopup } from '../layout/accountArea.js';
import {
  PRICING,
  openCreditCheckout,
  openSubscriptionCheckout,
  showPaymentSuccess,
} from '../checkout/checkout.js';
import { popup } from '../ui/popup.js';
import { toast } from '../ui/toast.js';

const annualMonthly = (PRICING.subscription.annual / 12).toFixed(2);

function heroHtml() {
  return `
    <header class="mb-10 text-center sm:mb-12">
      <span class="mb-5 inline-flex size-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/25">
        ${icon('crown', 'size-7')}
      </span>
      <h1 class="bg-gradient-to-br from-white via-white to-slate-400 bg-clip-text text-3xl font-bold tracking-tight text-transparent sm:text-4xl">
        HariFile Premium
      </h1>
      <p class="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-400 sm:text-base">
        Permanent storage, global distribution and every advanced feature — pick the billing model that fits: a simple subscription, or metered pay-as-you-go credit.
      </p>
    </header>`;
}

/* No plan is featured — the two paid models are equal choices and render
   identically; only the free tier recedes (its utilities override the .panel
   class, sorting in a later Tailwind layer). */
function planCardHtml({ chip, iconName, name, price, unit, subline, features, checkClass, footer, current, muted }) {
  return `
    <article class="panel relative flex flex-col p-6 ${muted ? 'border-white/5 bg-surface-raised/50' : ''}">
      ${current
        ? `<span class="absolute right-4 top-4 inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 ring-1 ring-amber-500/25">
             ${icon('circle-check', 'size-3')} Your plan
           </span>`
        : ''}
      <div class="mb-5 flex items-center gap-3">
        <span class="flex size-11 shrink-0 items-center justify-center rounded-xl ring-1 ${chip}">
          ${icon(iconName, 'size-5.5')}
        </span>
        <h3 class="text-lg font-semibold text-white">${name}</h3>
      </div>
      <p class="mb-1 flex items-baseline gap-2">
        <span class="text-4xl font-bold tracking-tight text-white">${price}</span>
        <span class="text-sm font-medium text-slate-400">${unit}</span>
      </p>
      <p class="mb-6 text-xs leading-relaxed text-slate-500">${subline}</p>
      <ul class="mb-8 flex flex-col gap-2.5">
        ${features
          .map(
            (feature) => `
              <li class="flex items-start gap-2.5 text-sm text-slate-300">
                ${icon('check', `mt-0.5 size-4 shrink-0 ${checkClass}`)}
                <span class="leading-relaxed">${feature}</span>
              </li>`
          )
          .join('')}
      </ul>
      <div class="mt-auto">${footer}</div>
    </article>`;
}

function pricingHtml(account) {
  const premium = account?.tier === 'premium';
  const credit = premium && account.premiumType === 'credit';
  const subscription = premium && !credit;

  const freeCard = planCardHtml({
    chip: 'bg-slate-500/10 text-slate-300 ring-white/15',
    iconName: 'gift',
    name: 'Free',
    price: '$0',
    unit: 'forever',
    subline: 'For quick shares and trying things out.',
    features: [
      'Ephemeral storage',
      `${PRICING.free.trafficPer30d} traffic / 30 days`,
      'Core upload, share &amp; organize features',
      'No account required',
    ],
    checkClass: 'text-slate-500',
    current: account != null && !premium,
    muted: true,
    footer: `<p class="flex items-center justify-center py-2.5 text-xs text-slate-500">The default experience — no purchase needed</p>`,
  });

  const subscriptionCard = planCardHtml({
    chip: 'bg-brand-500/10 text-brand-400 ring-brand-500/20',
    iconName: 'repeat',
    name: 'Subscription',
    price: `$${annualMonthly}`,
    unit: '/ month',
    subline: `billed $${PRICING.subscription.annual} yearly — or $${PRICING.subscription.monthly} month-to-month`,
    features: [
      `${PRICING.subscription.storageTb} TB permanent storage`,
      `${PRICING.subscription.trafficTb} TB monthly traffic`,
      'Every Premium feature included',
      'Monthly or annual billing',
    ],
    checkClass: 'text-brand-400',
    current: subscription,
    footer: `<button type="button" data-action="subscribe" class="btn-primary w-full">
               ${icon('crown', 'size-4')} ${subscription ? 'Extend subscription' : 'Subscribe'}
             </button>`,
  });

  const creditCard = planCardHtml({
    chip: 'bg-emerald-500/10 text-emerald-400 ring-emerald-500/20',
    iconName: 'coins',
    name: 'Pay-as-you-go',
    // No dollar anchor on purpose: the per-TB rates read far cheaper than the
    // subscription, and the monthly minimum is a floor, not a price — lead
    // with the model itself; rates and minimum live in the feature list.
    price: 'Variable',
    unit: 'pricing',
    subline: 'Unlimited usage — no fixed storage or traffic caps.',
    features: [
      `Storage billed at $${PRICING.credit.storageRate} / TB / month`,
      `Traffic billed at $${PRICING.credit.trafficRate} / TB`,
      `$${PRICING.credit.minMonthly} minimum monthly usage`,
      'Every Premium feature included',
      'Recommended for high-volume use',
    ],
    checkClass: 'text-emerald-400',
    current: credit,
    // Filled CTA in emerald (the .btn-primary recipe) — both paid CTAs carry
    // identical visual weight.
    footer: `<button type="button" data-action="add-credit" class="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-emerald-950/40 transition-colors duration-150 hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400">
               ${icon('coins', 'size-4')} ${credit ? 'Add credits' : 'Purchase credits'}
             </button>`,
  });

  return `
    <section aria-labelledby="pricing-heading" class="mb-16 sm:mb-20">
      <header class="mx-auto mb-8 max-w-2xl text-center sm:mb-10">
        <p class="mb-2 text-xs font-semibold uppercase tracking-widest text-brand-400">Pricing</p>
        <h2 id="pricing-heading" class="text-2xl font-bold tracking-tight text-white sm:text-3xl">
          Three ways to use HariFile
        </h2>
        <p class="mt-3 text-sm leading-relaxed text-slate-400">
          Start free, upgrade when you need permanence or scale — both paid models
          unlock the same Premium features.
        </p>
      </header>
      <div class="grid items-stretch gap-4 sm:gap-5 lg:grid-cols-3">
        ${freeCard}
        ${subscriptionCard}
        ${creditCard}
      </div>
    </section>`;
}

const PREMIUM_FEATURES = [
  {
    icon: 'hard-drive',
    chip: 'bg-brand-500/10 text-brand-400 ring-brand-500/20',
    title: 'Permanent storage',
    text: 'Reliable multi-region storage — your data never expires and remains accessible at all times.',
  },
  {
    icon: 'link',
    chip: 'bg-violet-500/10 text-violet-400 ring-violet-500/20',
    title: 'Direct links &amp; CDN',
    text: 'Embed content in websites and applications with customizable direct links: expiry, allowed IPs, domains and HTTP auth.',
  },
  {
    icon: 'folder-cog',
    chip: 'bg-amber-500/10 text-amber-400 ring-amber-500/20',
    title: 'Advanced file manager',
    text: 'Content import, bulk ZIP downloads, copy &amp; paste, search, tags and the recycle bin.',
  },
  {
    icon: 'chart-line',
    chip: 'bg-cyan-500/10 text-cyan-400 ring-cyan-500/20',
    title: 'Account statistics',
    text: 'A detailed 30-day history of your storage, traffic and credit consumption.',
  },
  {
    icon: 'code-xml',
    chip: 'bg-indigo-500/10 text-indigo-400 ring-indigo-500/20',
    title: 'Full API access',
    text: 'Every API endpoint unlocked, for seamless integration and automation.',
  },
  {
    icon: 'gauge',
    chip: 'bg-orange-500/10 text-orange-400 ring-orange-500/20',
    title: 'Priority access',
    text: 'Priority server access during high-traffic periods.',
  },
  {
    icon: 'ban',
    chip: 'bg-rose-500/10 text-rose-400 ring-rose-500/20',
    title: 'Ad-free experience',
    text: 'A clean, distraction-free interface without advertisements.',
  },
  {
    icon: 'monitor-smartphone',
    chip: 'bg-emerald-500/10 text-emerald-400 ring-emerald-500/20',
    title: 'Desktop app',
    soon: true,
    text: 'Synchronize and access your files locally — available soon for Premium accounts.',
  },
];

function featuresHtml() {
  return `
    <section aria-labelledby="features-heading" class="mb-16 sm:mb-20">
      <header class="mx-auto mb-8 max-w-2xl text-center sm:mb-10">
        <p class="mb-2 text-xs font-semibold uppercase tracking-widest text-brand-400">Premium features</p>
        <h2 id="features-heading" class="text-2xl font-bold tracking-tight text-white sm:text-3xl">
          What Premium unlocks
        </h2>
      </header>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
        ${PREMIUM_FEATURES.map(
          (feature) => `
            <article class="panel group flex items-start gap-4 p-5 transition-colors duration-200 hover:border-white/10 sm:flex-col">
              <span class="flex size-10 shrink-0 items-center justify-center rounded-xl ring-1 ${feature.chip}">
                ${icon(feature.icon, 'size-5')}
              </span>
              <div class="min-w-0">
                <h3 class="mb-1 flex items-center gap-2 font-semibold text-white">
                  ${feature.title}
                  ${feature.soon
                    ? `<span class="rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">SOON</span>`
                    : ''}
                </h3>
                <p class="text-sm leading-relaxed text-slate-400">${feature.text}</p>
              </div>
            </article>`
        ).join('')}
      </div>
    </section>`;
}

function contactHtml() {
  return `
    <p class="text-center text-sm text-slate-500">
      Questions about Premium?
      <a href="/contact" class="font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300 hover:decoration-brand-300">Contact support</a>
    </p>`;
}

/** Guests can't purchase — Premium requires an email-backed account.
 *  Route them to the shared sign-in popup (accountArea owns it). */
function openGuestGate() {
  popup.open({
    title: 'Sign in to upgrade',
    size: 'sm',
    content: `
      <div class="flex flex-col gap-4">
        <div class="flex items-start gap-3">
          <span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/25">
            ${icon('crown', 'size-5')}
          </span>
          <p class="text-sm leading-relaxed text-slate-300">
            Premium is purchased per account and requires an account with an email address —
            <strong class="text-white">guest accounts are anonymous</strong> and cannot hold a paid plan.
          </p>
        </div>
        <p class="text-sm leading-relaxed text-slate-400">
          Sign in with your email first, then come back here to pick a plan.
        </p>
      </div>`,
    actions: [
      { label: 'Maybe later', variant: 'ghost' },
      {
        label: 'Sign in with email',
        icon: 'mail',
        variant: 'primary',
        onClick: (h) => {
          h.close();
          openSignInPopup();
        },
      },
    ],
  });
}

function pageHtml(account) {
  return `
    <div class="mx-auto max-w-6xl">
      ${heroHtml()}
      ${pricingHtml(account)}
      ${featuresHtml()}
      ${contactHtml()}
    </div>`;
}

let view = null;

function paint() {
  if (!view) return;
  view.outlet.innerHTML = pageHtml(getActiveAccount());
  refreshIcons();
}

async function onOutletClick(event) {
  const el = event.target.closest('[data-action]');
  if (!el || !view) return;
  const action = el.dataset.action;

  if (action === 'sign-in') {
    openSignInPopup();
    return;
  }
  if (action !== 'subscribe' && action !== 'add-credit') return;

  // A CTA can be hit during the first-ever boot (guest still minting).
  await accountsReady;
  const account = getActiveAccount();
  if (!account) {
    toast.error('No account available yet — try again in a moment.');
    return;
  }
  if (isGuestAccount(account)) {
    openGuestGate();
    return;
  }
  if (action === 'subscribe') openSubscriptionCheckout(account);
  else openCreditCheckout(account);
}

export const premiumPage = {
  title: 'Premium',
  description:
    'HariFile Premium — permanent storage, global distribution and every advanced feature. Subscription or pay-as-you-go credit.',

  render() {
    // Fast path: cached account paints instantly; the badge refines after boot via the store subscription.
    return pageHtml(getActiveAccount());
  },

  async onMount(outlet) {
    view = { outlet, unsubs: [] };
    outlet.addEventListener('click', onOutletClick);
    await accountsReady;
    if (!view) return; // navigated away while booting
    paint();
    view.unsubs = ['accounts', 'activeId', 'status'].map((key) => store.subscribe(key, paint));

    // Payment return URLs: the Stripe hosted checkout is a full-page redirect
    // that lands back here on the same host. Strip the param immediately so
    // a refresh or Back never replays it.
    const url = new URL(location.href);
    const billing = url.searchParams.get('billing');
    if (billing === 'success' || billing === 'cancel') {
      url.searchParams.delete('billing');
      history.replaceState({}, '', url.pathname + url.search);
      if (billing === 'success') {
        showPaymentSuccess();
      } else {
        toast.info({
          title: 'Checkout canceled',
          message: 'No payment was made — your account was not charged.',
        });
      }
    }
  },

  onUnmount() {
    if (!view) return;
    view.outlet.removeEventListener('click', onOutletClick);
    for (const unsub of view.unsubs) unsub();
    view = null;
  },
};
