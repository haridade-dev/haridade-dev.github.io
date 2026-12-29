/**
 * Checkout funnels and purchase entry points, shared by pages/premium.js and
 * the /myprofile plan actions (checkout/planManagement.js) — import direction
 * is pages -> checkout.js, never the reverse.
 *
 * The invoice email is the account email — never an editable field; the
 * account chip is the UI. USD only today; money() is already EUR-ready.
 */
import { escapeHtml, formatDate, icon, refreshIcons } from '../core/dom.js';
import { getAccount } from '../accounts/accountStore.js';
import { refreshActiveAccount } from '../accounts/accountService.js';
import { accountDisplayName, accountIconUrl, accountTierBadge, subscriptionProviderLabel } from '../accounts/identity.js';
import { api, unreachableText } from '../services/api.js';
import {
  createBtcpayCheckoutLink,
  createInvoicePending,
  createStripeMorPaymentUrl,
  createStripePaymentUrl,
  getCountries,
} from '../services/payments.js';
import { navigate } from '../core/navigation.js';
import { popup } from '../ui/popup.js';
import { toast } from '../ui/toast.js';
import { renderPayPalButton } from './paypal.js';

export const PATREON_MEMBERSHIP_URL = 'https://www.patreon.com/gofile/membership';

/**
 * Stripe Managed Payments (merchant of record). When true, card payments from
 * premium accounts are routed to /createPaymentStripeMor: Stripe becomes the
 * merchant of record (taxes, invoicing and transaction-level support handled
 * by Stripe/Link, statement descriptor shows "LINK.COM*"). Stripe computes the
 * tax itself, so the order summary shows a pre-tax price + "calculated at
 * checkout" for that route instead of our own VAT estimate (summaryStepHtml).
 */
const STRIPE_MOR_ENABLED = true;

/**
 * Crypto payments (BTCPay, btcpay.gofile.net). Kill switch: when false, the
 * crypto method stays listed in the checkout but is greyed out and not
 * selectable, with a short "temporarily unavailable" note (also disable the
 * BTCPay webhook on the API side in that case).
 */
export const CRYPTO_ENABLED = true;

/* Tone classes are full literal strings (Tailwind static scan). */
const INFO_TONES = {
  brand: { box: 'border-brand-500/25 bg-brand-500/10', icon: 'text-brand-400', text: 'text-brand-200' },
  amber: { box: 'border-amber-500/25 bg-amber-500/10', icon: 'text-amber-400', text: 'text-amber-200' },
  emerald: { box: 'border-emerald-500/25 bg-emerald-500/10', icon: 'text-emerald-400', text: 'text-emerald-200' },
};

export function infoBoxHtml(iconName, tone, html) {
  const t = INFO_TONES[tone] ?? INFO_TONES.brand;
  return `
    <div class="flex items-start gap-2.5 rounded-xl border p-3.5 ${t.box}">
      <span class="mt-0.5 shrink-0 ${t.icon}">${icon(iconName, 'size-4.5')}</span>
      <p class="text-xs leading-relaxed ${t.text}">${html}</p>
    </div>`;
}

export function accountChipHtml(account) {
  const badge = accountTierBadge(account);
  return `
    <div class="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <img src="${accountIconUrl(account)}" alt="" width="36" height="36"
           class="size-9 shrink-0 rounded-full ring-1 ring-white/15" />
      <div class="min-w-0 flex-1">
        <div class="truncate text-sm font-semibold text-white">${escapeHtml(accountDisplayName(account))}</div>
        <div class="text-[11px] text-slate-500">This purchase applies to this account</div>
      </div>
      <span class="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${badge.classes}">
        ${icon(badge.icon, 'size-3')} ${badge.label}
      </span>
    </div>`;
}

/**
 * Pricing is hardcoded.
 */
export const PRICING = {
  free: { trafficPer30d: '100 GB' },
  subscription: { monthly: 9, annual: 90, storageTb: 3, trafficTb: 5 },
  credit: { storageRate: 3, trafficRate: 2, minMonthly: 10, packages: [50, 100, 200, 400] },
};

const annualMonthly = (PRICING.subscription.annual / 12).toFixed(2);

const OPTION_ACCENTS = {
  brand: {
    selected: ['border-brand-400/60', 'bg-brand-500/10', 'ring-1', 'ring-brand-500/25'],
    check: 'text-brand-400',
  },
  emerald: {
    selected: ['border-emerald-400/60', 'bg-emerald-500/10', 'ring-1', 'ring-emerald-500/25'],
    check: 'text-emerald-400',
  },
};
const OPTION_REST = ['border-white/10', 'bg-white/[0.03]'];

function radioHtml(accent) {
  return `
    <span data-radio-on class="hidden shrink-0 ${OPTION_ACCENTS[accent].check}">${icon('circle-check', 'size-5')}</span>
    <span data-radio-off class="shrink-0 text-slate-600">${icon('circle', 'size-5')}</span>`;
}

function paintOption(card, selected, accent) {
  card.setAttribute('aria-pressed', String(selected));
  const on = OPTION_ACCENTS[accent].selected;
  card.classList.remove(...(selected ? OPTION_REST : on));
  card.classList.add(...(selected ? on : OPTION_REST));
  card.querySelector('[data-radio-on]')?.classList.toggle('hidden', !selected);
  card.querySelector('[data-radio-off]')?.classList.toggle('hidden', selected);
}

function subscriptionStateHtml(account) {
  if (account.tier !== 'premium') return '';
  if (account.premiumType === 'credit') {
    const sign = account.currencySign ?? '$';
    const credit = (Number(account.credit) || 0).toFixed(2);
    // The subscription starts immediately and the credit is FROZEN, not
    // consumed — it resumes being charged when the subscription ends.
    return infoBoxHtml(
      'coins',
      'amber',
      `This account runs on pay-as-you-go credit (<strong class="font-semibold">${escapeHtml(sign)}${credit}</strong> left).
       The subscription starts as soon as the payment completes — the credit balance is kept and
       automatically resumes being used when the subscription ends. To convert the credit into
       subscription time instead, <a href="/contact" class="font-medium underline decoration-current/40 underline-offset-2 hover:text-white">contact support</a>.`
    );
  }
  const provider = account.subscriptionProvider;
  if (provider === 'internal') {
    const end = Number(account.subscriptionEndDate) || 0;
    if (end < 9_999_999_999 && end < Math.floor(Date.now() / 1000)) {
      // Expired: a fresh year starts from the payment date.
      return infoBoxHtml(
        'triangle-alert',
        'amber',
        `Your subscription expired on <strong class="font-semibold">${escapeHtml(formatDate(end))}</strong> —
         a new annual period starts as soon as the payment completes.`
      );
    }
    const until = end >= 9_999_999_999 ? 'no fixed expiry' : `until <strong class="font-semibold">${escapeHtml(formatDate(end))}</strong>`;
    return infoBoxHtml(
      'circle-check',
      'emerald',
      `Your subscription is active ${until}. An additional period is added on top of the current one.`
    );
  }
  if (provider === 'patreon' || provider === 'gumroad') {
    const label = subscriptionProviderLabel(provider);
    return infoBoxHtml(
      'repeat',
      'brand',
      `You have an active monthly subscription via <strong class="font-semibold">${escapeHtml(label)}</strong>.
       An annual plan gives you a full year of Premium, independent of ${escapeHtml(label)} —
       you can then cancel the monthly renewal there.`
    );
  }
  return '';
}

function periodOptionHtml(period) {
  if (period === 'monthly') {
    return `
      <button type="button" data-period="monthly" aria-pressed="false"
              class="flex flex-col gap-3 rounded-xl border p-4 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400">
        <span class="flex items-center gap-2.5">
          ${radioHtml('brand')}
          <span class="text-sm font-semibold text-white">Monthly</span>
        </span>
        <span class="flex items-baseline gap-1.5">
          <span class="text-2xl font-bold tracking-tight text-white">$${PRICING.subscription.monthly}</span>
          <span class="text-xs text-slate-400">/ month</span>
        </span>
        <span class="flex flex-col gap-1.5 text-xs text-slate-400">
          <span class="flex items-center gap-1.5">${icon('repeat', 'size-3.5 shrink-0 text-slate-500')} Recurring — cancel anytime</span>
          <span class="flex items-center gap-1.5">${icon('heart-handshake', 'size-3.5 shrink-0 text-slate-500')} Billed via Patreon</span>
        </span>
      </button>`;
  }
  return `
    <button type="button" data-period="annual" aria-pressed="true"
            class="flex flex-col gap-3 rounded-xl border p-4 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400">
      <span class="flex items-center gap-2.5">
        ${radioHtml('brand')}
        <span class="text-sm font-semibold text-white">Annual</span>
        <span class="ml-auto rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">SAVE 17%</span>
      </span>
      <span class="flex items-baseline gap-1.5">
        <span class="text-2xl font-bold tracking-tight text-white">$${PRICING.subscription.annual}</span>
        <span class="text-xs text-slate-400">/ year</span>
      </span>
      <span class="flex flex-col gap-1.5 text-xs text-slate-400">
        <span class="flex items-center gap-1.5">${icon('badge-percent', 'size-3.5 shrink-0 text-slate-500')} Equals $${annualMonthly} / month — 2 months free</span>
        <span class="flex items-center gap-1.5">${icon('credit-card', 'size-3.5 shrink-0 text-slate-500')} One-time — card, PayPal or crypto</span>
      </span>
    </button>`;
}

export function openSubscriptionCheckout(account) {
  let period = 'annual';

  const handle = popup.open({
    title: 'Premium subscription',
    size: 'lg',
    content: `
      <div class="flex flex-col gap-5">
        ${accountChipHtml(account)}
        ${subscriptionStateHtml(account)}
        <div class="grid gap-3 sm:grid-cols-2" role="group" aria-label="Billing period">
          ${periodOptionHtml('monthly')}
          ${periodOptionHtml('annual')}
        </div>
        <div>
          <button type="button" data-continue class="btn-primary w-full">
            ${icon('lock', 'size-4')} Continue to payment
          </button>
          <p class="mt-2.5 text-center text-[11px] leading-relaxed text-slate-500">
            Prices exclude tax — applicable tax is shown before you pay.
          </p>
        </div>
      </div>`,
    onOpen(body) {
      const cards = [...body.querySelectorAll('[data-period]')];
      const repaint = () => {
        for (const card of cards) paintOption(card, card.dataset.period === period, 'brand');
      };
      for (const card of cards) {
        card.addEventListener('click', () => {
          period = card.dataset.period;
          repaint();
        });
      }
      repaint();
      body.querySelector('[data-continue]')?.addEventListener('click', () => {
        handle.close();
        if (period === 'monthly') openPatreonCheckout(account);
        else openInternalCheckout(account, { premiumType: 'subscription', amount: PRICING.subscription.annual });
      });
    },
  });
}

function creditStateHtml(account) {
  if (account.tier !== 'premium') {
    return infoBoxHtml(
      'coins',
      'brand',
      `Credit powers metered Premium — <strong class="font-semibold">$${PRICING.credit.storageRate}</strong> per TB / month of storage,
       <strong class="font-semibold">$${PRICING.credit.trafficRate}</strong> per TB of traffic,
       <strong class="font-semibold">$${PRICING.credit.minMonthly}</strong> minimum monthly usage.
       Premium features stay active while the balance is above $0.`
    );
  }
  if (account.premiumType === 'credit') {
    const sign = account.currencySign ?? '$';
    const credit = (Number(account.credit) || 0).toFixed(2);
    return infoBoxHtml(
      'circle-check',
      'emerald',
      `Current balance: <strong class="font-semibold">${escapeHtml(sign)}${credit}</strong> — new credit is added on top of it.`
    );
  }
  // premiumType flips to "credit" immediately; the subscription end date
  // keeps counting down — the remaining time is NOT paused or converted.
  const provider = account.subscriptionProvider;
  if (provider === 'patreon' || provider === 'gumroad') {
    const label = subscriptionProviderLabel(provider);
    return infoBoxHtml(
      'triangle-alert',
      'amber',
      `This account has an <strong class="font-semibold">active subscription via ${escapeHtml(label)}</strong>.
       Adding credit converts it to pay-as-you-go — from then on, storage and traffic are billed metered
       from your balance, and your ${escapeHtml(label)} membership keeps renewing there until you cancel
       it on ${escapeHtml(label)}.`
    );
  }
  return infoBoxHtml(
    'triangle-alert',
    'amber',
    `This account has an <strong class="font-semibold">active subscription</strong>. Adding credit converts it to
     pay-as-you-go — from then on, storage and traffic are billed metered from your balance. The remaining
     subscription time is not paused or converted: it keeps running in the background. To convert it into
     credit instead, <a href="/contact" class="font-medium underline decoration-current/40 underline-offset-2 hover:text-white">contact support</a> first.`
  );
}

export function openCreditCheckout(account) {
  let amount = 100;

  const handle = popup.open({
    title: 'Purchase credits',
    size: 'lg',
    content: `
      <div class="flex flex-col gap-5">
        ${accountChipHtml(account)}
        ${creditStateHtml(account)}
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4" role="group" aria-label="Credit amount">
          ${PRICING.credit.packages
            .map(
              (value) => `
                <button type="button" data-amount="${value}" aria-pressed="${value === amount}"
                        class="flex flex-col items-center gap-0.5 rounded-xl border p-4 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400">
                  <span class="text-xl font-bold tracking-tight text-white">$${value}</span>
                  <span class="text-[10px] font-medium uppercase tracking-wide text-slate-500">credit</span>
                </button>`
            )
            .join('')}
        </div>
        <div class="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-slate-400">
          <span class="inline-flex items-center gap-1.5">${icon('credit-card', 'size-4 text-slate-500')} Card</span>
          <span class="inline-flex items-center gap-1.5">${icon('wallet', 'size-4 text-slate-500')} PayPal</span>
          <span class="inline-flex items-center gap-1.5">${icon('bitcoin', 'size-4 text-slate-500')} Cryptocurrency</span>
        </div>
        <div>
          <button type="button" data-continue class="btn-primary w-full">
            ${icon('lock', 'size-4')} <span data-continue-label>Continue to payment — $${amount}</span>
          </button>
          <p class="mt-2.5 text-center text-[11px] leading-relaxed text-slate-500">
            Prices exclude tax — applicable tax is shown before you pay.
          </p>
        </div>
      </div>`,
    onOpen(body) {
      const cards = [...body.querySelectorAll('[data-amount]')];
      const label = body.querySelector('[data-continue-label]');
      const repaint = () => {
        for (const card of cards) paintOption(card, Number(card.dataset.amount) === amount, 'emerald');
        if (label) label.textContent = `Continue to payment — $${amount}`;
      };
      for (const card of cards) {
        card.addEventListener('click', () => {
          amount = Number(card.dataset.amount);
          repaint();
        });
      }
      repaint();
      body.querySelector('[data-continue]')?.addEventListener('click', () => {
        handle.close();
        openInternalCheckout(account, { premiumType: 'credit', amount });
      });
    },
  });
}

/** Invoice currency drives the sign (USD today, EUR-ready). */
function money(invoice, value) {
  const sign = invoice?.currency === 'EUR' ? '€' : '$';
  return `${sign}${(Number(value) || 0).toFixed(2)}`;
}

function describeCheckoutError(error, { rateLimitMessage }) {
  if (error?.kind === 'rateLimit') return rateLimitMessage;
  switch (error?.apiStatus) {
    case 'error-vat':
      return 'We could not calculate the sales tax for the selected country — pick another country or contact support.';
    case 'error-userInfo':
      return 'Some billing details were rejected — please review the fields and try again.';
    case 'error-invoiceNotFound':
      return 'This checkout session has expired — please start the checkout again.';
    case 'error-createOrder':
      return 'The payment provider could not be reached — please try again in a moment.';
    default:
      if (error?.kind === 'transient') return unreachableText().short;
      return 'Something went wrong on our side — please try again in a moment.';
  }
}

function awaitingPaymentNoteHtml() {
  return `
    <p class="flex items-start justify-center gap-1.5 text-center text-[11px] leading-relaxed text-slate-500">
      ${icon('lock', 'mt-0.5 size-3.5 shrink-0')}
      <span>Please complete the checkout process — your account is upgraded automatically if the payment succeeds.</span>
    </p>`;
}

/**
 * Focus moves to the step's [data-autofocus] field, else to the dialog itself —
 * the previously focused element was just removed with the old step, and leaving
 * focus on document.body would let Tab escape the focus trap.
 */
function showStep(handle, html, wire) {
  handle.body.innerHTML = html;
  handle.body.scrollTop = 0; // steps differ in height — never carry scroll over
  refreshIcons();
  wire?.(handle.body);
  const target = handle.body.querySelector('[data-autofocus]') ?? handle.dialog;
  target?.focus({ preventScroll: true });
}

export function showPaymentSuccess() {
  popup.open({
    title: 'Payment successful',
    size: 'sm',
    content: `
      <div class="flex flex-col items-center gap-4 py-2 text-center">
        <span class="flex size-14 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-500/25">
          ${icon('circle-check', 'size-7')}
        </span>
        <div class="flex flex-col gap-2">
          <p class="text-sm font-medium text-white">Thank you! Your payment was completed successfully.</p>
          <p class="text-sm leading-relaxed text-slate-400">
            Your account is upgraded to Premium as soon as the payment provider confirms —
            usually within a few minutes. You will receive a confirmation email.
          </p>
          <p class="text-xs leading-relaxed text-slate-500">
            Still nothing after a few minutes?
            <a href="/contact" class="font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300">Contact support</a>
            and we will sort it out.
          </p>
        </div>
      </div>`,
    actions: [
      { label: 'Close', variant: 'ghost' },
      {
        label: 'View my profile',
        icon: 'circle-user-round',
        variant: 'primary',
        onClick: () => navigate('/myprofile'),
      },
    ],
  });

  // The upgrade can lag the payment by a few seconds — refresh now, then one
  // delayed retry. Store subscribers (premium page, sidebar) repaint by themselves.
  refreshActiveAccount({ force: true }).catch(() => {});
  setTimeout(() => refreshActiveAccount({ force: true }).catch(() => {}), 8000);
}

function patreonIntroHtml(account) {
  return `
    <div class="flex flex-col gap-5">
      ${accountChipHtml(account)}
      <p class="text-sm leading-relaxed text-slate-300">
        Monthly billing is handled by <strong class="font-semibold text-white">Patreon</strong> —
        you will be redirected to <span class="font-medium text-slate-200">patreon.com</span> to
        complete the subscription on Patreon's checkout.
      </p>
      ${infoBoxHtml(
        'triangle-alert',
        'amber',
        `Patreon matches your membership to your HariFile account by <strong class="font-semibold">email address</strong>.
         Register or sign in on Patreon with the exact same email:
         <span class="mt-2 block select-all rounded-lg bg-black/30 px-3 py-1.5 text-center font-mono text-[13px] font-semibold text-white">${escapeHtml(account.email)}</span>`
      )}
      ${infoBoxHtml(
        'info',
        'brand',
        `Your account is upgraded automatically once Patreon confirms the subscription — usually
         right away, but it can take up to a few hours depending on Patreon's synchronization.`
      )}
      <div class="flex flex-col gap-2">
        <button type="button" data-patreon-continue class="btn-primary w-full">
          ${icon('external-link', 'size-4')} Continue to Patreon
        </button>
        <button type="button" data-patreon-cancel class="btn-ghost w-full">Cancel</button>
      </div>
    </div>`;
}

function patreonFollowUpHtml(account) {
  return `
    <div class="flex flex-col items-center gap-4 py-2 text-center">
      <span class="flex size-14 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-400 ring-1 ring-brand-500/25">
        ${icon('heart-handshake', 'size-7')}
      </span>
      <div class="flex flex-col gap-2">
        <p class="text-sm font-medium text-white">Complete your subscription on Patreon</p>
        <p class="text-sm leading-relaxed text-slate-400">
          The Patreon membership page has opened in a new tab. Once your payment is confirmed there,
          <strong class="font-semibold text-slate-200">${escapeHtml(account.email)}</strong> is upgraded automatically —
          usually right away, sometimes within a few hours.
        </p>
        <p class="text-xs leading-relaxed text-slate-500">You can safely close this dialog while waiting.</p>
      </div>
      <div class="flex w-full flex-col gap-2">
        <button type="button" data-patreon-reopen class="btn-secondary w-full">
          ${icon('external-link', 'size-4')} Reopen the Patreon page
        </button>
        <button type="button" data-patreon-close class="btn-ghost w-full">Close</button>
      </div>
    </div>`;
}

export function openPatreonCheckout(account) {
  const openPatreon = () => window.open(PATREON_MEMBERSHIP_URL, '_blank', 'noopener');
  popup.open({
    title: 'Subscribe via Patreon',
    size: 'md',
    content: patreonIntroHtml(account),
    onOpen(body, handle) {
      body.querySelector('[data-patreon-cancel]')?.addEventListener('click', () => handle.close());
      body.querySelector('[data-patreon-continue]')?.addEventListener('click', () => {
        // Direct click -> the new tab is never popup-blocked.
        openPatreon();
        showStep(handle, patreonFollowUpHtml(account), (stepBody) => {
          stepBody.querySelector('[data-patreon-reopen]')?.addEventListener('click', openPatreon);
          stepBody.querySelector('[data-patreon-close]')?.addEventListener('click', () => handle.close());
        });
      });
    },
  });
}

/* Billing-form field contract — mirrors the server's validation. */
const BILLING_FIELDS = [
  { id: 'co-firstname', key: 'firstname', label: 'First name', autocomplete: 'given-name', maxLength: 50, autofocus: true },
  { id: 'co-lastname', key: 'lastname', label: 'Last name', autocomplete: 'family-name', maxLength: 50 },
  { id: 'co-address1', key: 'address1', label: 'Address line 1', autocomplete: 'address-line1', maxLength: 100 },
  {
    id: 'co-address2',
    key: 'address2',
    label: 'Address line 2 (city / postal code)',
    maxLength: 100,
  },
];

function fieldHtml(field) {
  return `
    <div class="space-y-1.5">
      <label for="${field.id}" class="text-xs font-semibold text-slate-300">${field.label}</label>
      <input id="${field.id}" name="${field.key}" type="text" required maxlength="${field.maxLength}"
             ${field.autofocus ? 'data-autofocus' : ''}
             ${field.autocomplete ? `autocomplete="${field.autocomplete}"` : ''} spellcheck="false" class="input" />
      <p id="${field.id}-error" class="hidden text-xs font-medium text-red-400" role="alert"></p>
    </div>`;
}

function billingStepHtml(session) {
  const method = METHODS[session.method];
  return `
    <div class="flex flex-col gap-5">
      ${accountChipHtml(session.account)}
      <div class="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-slate-400">
        <span class="inline-flex items-center gap-1.5">
          ${icon('shopping-bag', 'size-4 text-slate-500')}
          <strong class="font-semibold text-slate-200">${escapeHtml(orderLabel(session))}</strong>
        </span>
        <span class="inline-flex items-center gap-1.5">
          ${icon(method.icon, 'size-4 text-slate-500')} ${method.title}
        </span>
      </div>
      <form data-billing-form novalidate class="flex flex-col gap-4">
        <div class="grid gap-4 sm:grid-cols-2">
          ${fieldHtml(BILLING_FIELDS[0])}
          ${fieldHtml(BILLING_FIELDS[1])}
        </div>
        ${fieldHtml(BILLING_FIELDS[2])}
        ${fieldHtml(BILLING_FIELDS[3])}
        <div class="space-y-1.5">
          <label for="co-country" class="text-xs font-semibold text-slate-300">Country</label>
          <select id="co-country" name="country" required disabled class="input disabled:cursor-not-allowed disabled:opacity-60">
            <option value="" disabled selected>Loading countries…</option>
          </select>
          <p id="co-country-error" class="hidden text-xs font-medium text-red-400" role="alert"></p>
          <p data-countries-error class="hidden items-center gap-2 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2.5 text-xs font-medium text-red-300" role="alert">
            <span class="flex-1">The countries list could not be loaded.</span>
            <button type="button" data-countries-retry class="font-semibold underline underline-offset-2 hover:text-red-200">Retry</button>
          </p>
        </div>
        <button type="submit" data-submit class="btn-primary w-full">
          ${icon('arrow-right', 'size-4')} Review order
        </button>
        <p class="text-center text-[11px] leading-relaxed text-slate-500">
          By proceeding, you agree to our
          <a href="/terms" class="font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 hover:text-brand-300">Terms of Service</a>
          and acknowledge our
          <a href="/privacy" class="font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 hover:text-brand-300">Privacy Policy</a>.
        </p>
      </form>
      <button type="button" data-back-methods class="btn-ghost self-center">
        ${icon('arrow-left', 'size-4')} Change payment method
      </button>
    </div>`;
}

function fieldError(body, fieldId, message) {
  const input = body.querySelector(`#${fieldId}`);
  const errorEl = body.querySelector(`#${fieldId}-error`);
  if (!input || !errorEl) return;
  if (message) {
    errorEl.textContent = message;
    errorEl.classList.remove('hidden');
    input.classList.add('border-red-500/60', 'ring-2', 'ring-red-500/20');
  } else {
    errorEl.classList.add('hidden');
    input.classList.remove('border-red-500/60', 'ring-2', 'ring-red-500/20');
  }
}

async function populateCountries(body, session) {
  const select = body.querySelector('#co-country');
  const errorBox = body.querySelector('[data-countries-error]');
  if (!select) return;
  try {
    const countries = await getCountries();
    if (session.closed || !select.isConnected) return;
    const selected = session.billing?.country ?? '';
    select.innerHTML =
      `<option value="" disabled ${selected ? '' : 'selected'}>Select your country…</option>` +
      countries
        .map(
          (country) =>
            `<option value="${escapeHtml(country.code)}" ${country.code === selected ? 'selected' : ''}>${escapeHtml(country.name)}</option>`
        )
        .join('');
    select.disabled = false;

    // Prefill from the visitor's IP country — only when the form has no
    // restored value (a user going "back to edit" keeps their pick).
    if (!selected) {
      api
        .getIpInfo()
        .then((info) => {
          if (session.closed || !select.isConnected || select.value) return;
          if (info?.country && countries.some((country) => country.code === info.country)) {
            select.value = info.country;
          }
        })
        .catch(() => {});
    }
  } catch {
    if (session.closed || !select.isConnected) return;
    // hidden <-> flex: toggle BOTH (display utilities sort independently in
    // the generated CSS — toggling one alone could lose the cascade).
    errorBox?.classList.remove('hidden');
    errorBox?.classList.add('flex');
  }
}

function wireBillingStep(handle, session) {
  const body = handle.body;

  body.querySelector('[data-back-methods]')?.addEventListener('click', () => {
    if (session.pending) return;
    renderMethodStep(handle, session);
  });

  populateCountries(body, session);
  body.querySelector('[data-countries-retry]')?.addEventListener('click', (event) => {
    const errorBox = event.target.closest('[data-countries-error]');
    errorBox?.classList.add('hidden');
    errorBox?.classList.remove('flex');
    populateCountries(body, session);
  });

  for (const field of BILLING_FIELDS) {
    const input = body.querySelector(`#${field.id}`);
    if (input && session.billing?.[field.key]) input.value = session.billing[field.key];
    input?.addEventListener('input', () => fieldError(body, field.id, null));
  }
  body.querySelector('#co-country')?.addEventListener('change', () => fieldError(body, 'co-country', null));

  body.querySelector('[data-billing-form]')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (session.pending) return;

    let firstInvalid = null;
    const values = {};
    for (const field of BILLING_FIELDS) {
      const value = (body.querySelector(`#${field.id}`)?.value ?? '').trim();
      values[field.key] = value;
      const valid = value.length >= 1 && value.length <= field.maxLength;
      fieldError(body, field.id, valid ? null : `Required — ${field.maxLength} characters max.`);
      if (!valid && !firstInvalid) firstInvalid = field.id;
    }
    const countrySelect = body.querySelector('#co-country');
    const country = countrySelect?.value ?? '';
    if (!/^[a-zA-Z]{2}$/.test(country)) {
      fieldError(body, 'co-country', 'Select your country.');
      if (!firstInvalid) firstInvalid = 'co-country';
    }
    if (firstInvalid) {
      body.querySelector(`#${firstInvalid}`)?.focus();
      return;
    }

    const countryName =
      countrySelect?.selectedOptions?.[0]?.textContent?.trim() || country;
    session.billing = { ...values, country, countryName };

    session.pending = true;
    const submitButton = body.querySelector('[data-submit]');
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.innerHTML = `${icon('loader-circle', 'size-4 animate-spin')} Creating your invoice…`;
      refreshIcons();
    }
    const busy = toast.busy('Creating your invoice…');
    try {
      session.invoice = await createInvoicePending({
        email: session.account.email,
        clientType: 'Individual',
        premiumType: session.premiumType,
        firstname: values.firstname,
        lastname: values.lastname,
        address1: values.address1,
        address2: values.address2,
        country,
        premiumPriceSelected: session.amount,
        currency: 'USD',
      });
      busy.dismiss(); // the summary step carries the follow-up
      session.pending = false;
      if (session.closed) return;
      renderSummaryStep(handle, session);
    } catch (error) {
      busy.fail({
        title: 'Could not create the invoice',
        message: describeCheckoutError(error, {
          rateLimitMessage: 'Too many attempts in a short time — please wait a few seconds and try again.',
        }),
      });
      session.pending = false;
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.innerHTML = `${icon('arrow-right', 'size-4')} Review order`;
        refreshIcons();
      }
    }
  });
}

function summaryRowHtml(label, value, { strong = false } = {}) {
  return `
    <div class="flex items-baseline justify-between gap-4 ${strong ? 'border-t border-white/10 pt-2.5' : ''}">
      <span class="${strong ? 'text-sm font-semibold text-white' : 'text-sm text-slate-400'}">${label}</span>
      <span class="shrink-0 ${strong ? 'text-base font-bold text-white' : 'text-sm font-medium text-slate-200'}">${value}</span>
    </div>`;
}

function methodButtonHtml(method, iconName, title, subtitle, disabled = false) {
  return `
    <button type="button" data-method="${method}"${disabled ? ' disabled aria-disabled="true"' : ''}
            class="group flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-left transition-colors duration-150 hover:border-white/20 hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 disabled:pointer-events-none disabled:opacity-50">
      <span class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-slate-300 ring-1 ring-white/10 transition-colors group-hover:text-white">
        ${icon(iconName, 'size-5')}
      </span>
      <span class="min-w-0 flex-1">
        <span class="block text-sm font-semibold text-white">${title}</span>
        <span class="block text-xs text-slate-500">${subtitle}</span>
      </span>
      ${icon('chevron-right', 'size-4.5 shrink-0 text-slate-600 transition-colors group-hover:text-slate-300')}
    </button>`;
}

const METHODS = {
  card: { icon: 'credit-card', title: 'Credit card', subtitle: 'Secure card checkout' },
  paypal: { icon: 'wallet', title: 'PayPal', subtitle: 'Pay with your PayPal account' },
  crypto: { icon: 'bitcoin', title: 'Cryptocurrency', subtitle: 'Bitcoin and other cryptocurrencies' },
};

function orderLabel(session) {
  return session.premiumType === 'subscription'
    ? `Annual subscription — $${session.amount} / year`
    : `Pay-as-you-go credit — $${session.amount} pack`;
}

/**
 * Which provider actually handles the chosen method. Card routing:
 * premium accounts -> Stripe (Managed Payments when STRIPE_MOR_ENABLED),
 * everyone else -> PayPal's card funding. Resolved at summary time from a
 * fresh account read (the tier may have changed since the popup opened).
 */
function resolveRoute(session) {
  if (session.method === 'paypal') return 'paypal';
  if (session.method === 'crypto') return 'crypto';
  const fresh = getAccount(session.accountId) ?? session.account;
  if (fresh.tier === 'premium') return STRIPE_MOR_ENABLED ? 'stripe-mor' : 'stripe';
  return 'paypal-card';
}

/* Step 1 — payment method, before any personal data or tax figure. */
function methodStepHtml(session) {
  return `
    <div class="flex flex-col gap-5">
      ${accountChipHtml(session.account)}
      <p class="flex items-center justify-center gap-2 text-xs text-slate-400">
        ${icon('shopping-bag', 'size-4 text-slate-500')}
        <span><strong class="font-semibold text-slate-200">${escapeHtml(orderLabel(session))}</strong> — excluding tax</span>
      </p>
      <div class="flex flex-col gap-2.5" role="group" aria-label="Payment method">
        <h3 class="text-xs font-semibold uppercase tracking-wider text-slate-400">Choose a payment method</h3>
        ${Object.entries(METHODS)
          .map(([key, m]) =>
            key === 'crypto' && !CRYPTO_ENABLED
              ? methodButtonHtml(key, m.icon, m.title, 'Temporarily unavailable — back in a few days', true)
              : methodButtonHtml(key, m.icon, m.title, m.subtitle)
          )
          .join('')}
      </div>
      <p class="text-center text-[11px] leading-relaxed text-slate-500">
        Applicable tax depends on your country and is shown before you pay.
      </p>
    </div>`;
}

function renderMethodStep(handle, session) {
  handle.setTitle(session.baseTitle);
  session.pending = false;
  showStep(handle, methodStepHtml(session), (body) => {
    for (const button of body.querySelectorAll('[data-method]')) {
      button.addEventListener('click', () => onMethodChosen(handle, session, button.dataset.method));
    }
  });
}

function onMethodChosen(handle, session, method) {
  if (session.pending || session.closed) return;
  if (method === 'crypto' && !CRYPTO_ENABLED) return;
  session.method = method;
  // The invoice does not depend on the method: when billing details and an
  // invoice already exist (user came back to change the method), go straight
  // to the summary instead of asking for the same details again.
  if (session.billing && session.invoice) return renderSummaryStep(handle, session);
  handle.setTitle(session.baseTitle);
  showStep(handle, billingStepHtml(session), () => wireBillingStep(handle, session));
}

/*
 * Step 3 — order summary for the chosen method. Stripe Managed Payments
 * computes the tax itself (merchant of record), so that route shows the
 * pre-tax price + "calculated at checkout"; every other route shows our own
 * VAT computation, which is exactly what PayPal/crypto charge.
 */
const PAY_LABELS = {
  'stripe-mor': 'Continue to secure checkout',
  stripe: 'Continue to secure checkout',
  'paypal-card': 'Continue to card payment',
  paypal: 'Continue to PayPal',
  crypto: 'Continue to crypto payment',
};

function summaryStepHtml(session) {
  const { invoice, billing } = session;
  const route = resolveRoute(session);
  const method = METHODS[session.method];
  const taxByStripe = route === 'stripe-mor';
  const vatPercent = Number(((invoice.priceVatRate ?? 0) * 100).toFixed(2));
  const description =
    session.premiumType === 'subscription'
      ? 'HariFile Premium subscription — 12 months'
      : `Pay-as-you-go credit — $${session.amount} pack`;
  const amountRows = taxByStripe
    ? `
          ${summaryRowHtml(description, money(invoice, invoice.priceFinal))}
          ${summaryRowHtml('Tax (VAT / sales tax)', '<span class="text-slate-400">Calculated at checkout</span>')}
          ${summaryRowHtml('Total', `${money(invoice, invoice.priceFinal)} <span class="text-xs font-medium text-slate-500">USD + tax</span>`, { strong: true })}`
    : `
          ${summaryRowHtml(description, money(invoice, invoice.priceFinal))}
          ${summaryRowHtml(`VAT ${vatPercent}% (${escapeHtml(billing.countryName)})`, money(invoice, invoice.priceVat))}
          ${summaryRowHtml('Total', `${money(invoice, invoice.priceFinalVAT)} <span class="text-xs font-medium text-slate-500">USD</span>`, { strong: true })}`;
  return `
    <div class="flex flex-col gap-5">
      ${accountChipHtml(session.account)}
      <div class="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <h3 class="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">Order summary</h3>
        <div class="flex flex-col gap-2">${amountRows}
        </div>
      </div>
      ${taxByStripe
        ? infoBoxHtml(
            'info',
            'brand',
            `Applicable VAT or sales tax for your location is calculated and added on the secure checkout page
             by our payment partner Stripe, before you confirm the payment.`
          )
        : ''}
      <div class="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <div class="mb-3 flex items-center justify-between gap-3">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-slate-400">Payment method</h3>
          <button type="button" data-change-method
                  class="inline-flex items-center gap-1 text-xs font-medium text-brand-400 transition-colors hover:text-brand-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 disabled:pointer-events-none disabled:opacity-50">
            ${icon('pencil', 'size-3.5')} Change
          </button>
        </div>
        <p class="flex items-center gap-2 text-sm text-slate-200">${icon(method.icon, 'size-4 text-slate-400')} ${method.title}</p>
      </div>
      <div class="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <div class="mb-3 flex items-center justify-between gap-3">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-slate-400">Billing details</h3>
          <button type="button" data-edit-billing
                  class="inline-flex items-center gap-1 text-xs font-medium text-brand-400 transition-colors hover:text-brand-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 disabled:pointer-events-none disabled:opacity-50">
            ${icon('pencil', 'size-3.5')} Edit
          </button>
        </div>
        <dl class="grid grid-cols-1 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">
          <div class="flex gap-2"><dt class="shrink-0 text-slate-500">Name</dt><dd class="min-w-0 truncate text-slate-200">${escapeHtml(billing.firstname)} ${escapeHtml(billing.lastname)}</dd></div>
          <div class="flex gap-2"><dt class="shrink-0 text-slate-500">Email</dt><dd class="min-w-0 truncate text-slate-200">${escapeHtml(session.account.email)}</dd></div>
          <div class="flex gap-2 sm:col-span-2"><dt class="shrink-0 text-slate-500">Address</dt><dd class="min-w-0 text-slate-200">${escapeHtml(billing.address1)}, ${escapeHtml(billing.address2)}</dd></div>
          <div class="flex gap-2"><dt class="shrink-0 text-slate-500">Country</dt><dd class="min-w-0 truncate text-slate-200">${escapeHtml(billing.countryName)}</dd></div>
        </dl>
      </div>
      <button type="button" data-pay data-autofocus class="btn-primary w-full">
        ${icon('lock', 'size-4')} ${PAY_LABELS[route]}
      </button>
      ${awaitingPaymentNoteHtml()}
    </div>`;
}

function renderSummaryStep(handle, session) {
  handle.setTitle(session.baseTitle);
  session.pending = false;
  showStep(handle, summaryStepHtml(session), (body) => {
    body.querySelector('[data-edit-billing]')?.addEventListener('click', () => {
      if (session.pending) return;
      handle.setTitle(session.baseTitle);
      showStep(handle, billingStepHtml(session), () => wireBillingStep(handle, session));
    });
    body.querySelector('[data-change-method]')?.addEventListener('click', () => {
      if (session.pending) return;
      renderMethodStep(handle, session);
    });
    body.querySelector('[data-pay]')?.addEventListener('click', () => startPayment(handle, session));
  });
}

function startPayment(handle, session) {
  if (session.pending || session.closed) return;
  switch (resolveRoute(session)) {
    case 'stripe-mor':
      return startStripeMorPayment(handle, session);
    case 'stripe':
      return startStripePayment(handle, session);
    case 'paypal-card':
      return renderPayPalStep(handle, session, 'card');
    case 'paypal':
      return renderPayPalStep(handle, session, 'paypal');
    case 'crypto':
      if (!CRYPTO_ENABLED) return renderMethodStep(handle, session);
      return startCryptoPayment(handle, session);
  }
}

/**
 * While a provider session is being created (Stripe/crypto), the review
 * step's exits are disabled — methods AND the billing Edit. Leaving mid-flight
 * would let the async continuation (redirect / step swap) land on a stale
 * invoice while the user edits a new one.
 */
function setReviewDisabled(body, disabled) {
  for (const button of body.querySelectorAll('[data-pay], [data-edit-billing], [data-change-method]')) button.disabled = disabled;
}

async function startStripePayment(handle, session) {
  session.pending = true;
  setReviewDisabled(handle.body, true);
  const busy = toast.busy('Redirecting to our secure card checkout…');
  try {
    const paymentUrl = await createStripePaymentUrl(session.invoice.id);
    busy.dismiss();
    // Closing the popup mid-flight cancels the intent: do not yank the user
    // to Stripe from under a closed checkout.
    if (session.closed) return;
    // Stripe returns the user to /premium?billing=success|cancel — the return
    // URL keeps the user on their own host.
    window.location.assign(paymentUrl);
  } catch (error) {
    busy.fail({
      title: 'Could not start the card checkout',
      message: describeCheckoutError(error, {
        rateLimitMessage: 'Too many payment attempts — please wait a few minutes and try again.',
      }),
    });
    session.pending = false;
    if (!session.closed) setReviewDisabled(handle.body, false);
  }
}

/**
 * Stripe Managed Payments (merchant of record) card checkout — same redirect
 * as the classic Stripe flow above, only the server endpoint differs (there,
 * Stripe computes and withholds the tax itself). Activated by STRIPE_MOR_ENABLED.
 */
async function startStripeMorPayment(handle, session) {
  if (session.pending || session.closed) return;
  session.pending = true;
  setReviewDisabled(handle.body, true);
  const busy = toast.busy('Redirecting to our secure card checkout…');
  try {
    const paymentUrl = await createStripeMorPaymentUrl(session.invoice.id);
    busy.dismiss();
    // Closing the popup mid-flight cancels the intent: do not yank the user
    // to Stripe from under a closed checkout.
    if (session.closed) return;
    // Stripe returns the user to /premium?billing=success|cancel — the return
    // URL keeps the user on their own host.
    window.location.assign(paymentUrl);
  } catch (error) {
    busy.fail({
      title: 'Could not start the card checkout',
      message: describeCheckoutError(error, {
        rateLimitMessage: 'Too many payment attempts — please wait a few minutes and try again.',
      }),
    });
    session.pending = false;
    if (!session.closed) setReviewDisabled(handle.body, false);
  }
}

function payPalStepHtml(funding, invoice) {
  return `
    <div class="flex flex-col gap-5">
      ${infoBoxHtml(
        'info',
        'brand',
        `${funding === 'card' ? 'Pay with your credit or debit card — no PayPal account needed.' : 'Pay with your PayPal account.'}
         Your account is upgraded automatically once the payment succeeds.`
      )}
      <div class="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <p class="mb-3 text-center text-xs text-slate-400">
          Total: <strong class="font-semibold text-slate-200">${money(invoice, invoice.priceFinalVAT)} USD</strong>
          — secure payment processed by PayPal
        </p>
        <div data-paypal-loading class="flex min-h-[120px] items-center justify-center text-slate-500">
          ${icon('loader-circle', 'size-6 animate-spin')}
        </div>
        <div data-paypal-container></div>
        <p data-paypal-error class="mt-3 hidden rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2.5 text-xs font-medium text-red-300" role="alert"></p>
      </div>
      ${awaitingPaymentNoteHtml()}
      <button type="button" data-back-summary class="btn-ghost self-center">
        ${icon('arrow-left', 'size-4')} Back to order summary
      </button>
    </div>`;
}

function renderPayPalStep(handle, session, funding) {
  handle.setTitle(funding === 'card' ? 'Card payment' : 'PayPal payment');
  showStep(handle, payPalStepHtml(funding, session.invoice), async (body) => {
    body.querySelector('[data-back-summary]')?.addEventListener('click', () => renderSummaryStep(handle, session));

    const showError = (message) => {
      const errorEl = body.querySelector('[data-paypal-error]');
      if (!errorEl || !errorEl.isConnected) return;
      errorEl.textContent = message;
      errorEl.classList.remove('hidden');
    };

    try {
      await renderPayPalButton(body.querySelector('[data-paypal-container]'), {
        funding,
        order: {
          invoiceId: session.invoice.id,
          amount: session.invoice.priceFinalVAT,
          currency: session.invoice.currency,
        },
        onApprove: () => {
          // Capture succeeded — the server finalizes the upgrade asynchronously.
          handle.close();
          showPaymentSuccess();
        },
        onError: () => {
          // Also fires when the buyer closes the PayPal window mid-flow:
          // the button stays usable, so this is an inline note, not a toast.
          showError('The payment did not complete — you can try again below, or go back to pick another payment method.');
        },
      });
      if (session.closed) return;
      body.querySelector('[data-paypal-loading]')?.classList.add('hidden');
    } catch {
      if (session.closed) return;
      body.querySelector('[data-paypal-loading]')?.classList.add('hidden');
      showError('The PayPal checkout could not be loaded — check your connection (or an ad blocker) and go back to try again.');
    }
  });
}

async function startCryptoPayment(handle, session) {
  session.pending = true;
  setReviewDisabled(handle.body, true);
  const busy = toast.busy('Preparing your crypto payment…');
  try {
    const checkoutLink = await createBtcpayCheckoutLink(session.invoice.id);
    busy.dismiss();
    if (session.closed) return;
    renderCryptoStep(handle, session, checkoutLink);
  } catch (error) {
    busy.fail({
      title: 'Could not create the crypto payment',
      message: describeCheckoutError(error, {
        rateLimitMessage: 'Too many payment attempts — please wait a few minutes and try again.',
      }),
    });
    session.pending = false;
    if (!session.closed) setReviewDisabled(handle.body, false);
  }
}

function cryptoStepHtml(invoice, checkoutLink) {
  return `
    <div class="flex flex-col gap-5">
      <div class="flex flex-col items-center gap-3 py-1 text-center">
        <span class="flex size-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/25">
          ${icon('bitcoin', 'size-7')}
        </span>
        <p class="text-sm leading-relaxed text-slate-300">
          Your crypto payment of <strong class="font-semibold text-white">${money(invoice, invoice.priceFinalVAT)} USD</strong>
          is ready on our secure checkout (btcpay.gofile.net).
        </p>
      </div>
      <a href="${escapeHtml(checkoutLink)}" target="_blank" rel="noopener noreferrer" data-crypto-open data-autofocus class="btn-primary w-full">
        ${icon('external-link', 'size-4')} Open the payment page
      </a>
      ${infoBoxHtml(
        'info',
        'brand',
        `Once your cryptocurrency payment is confirmed, your account is upgraded automatically and you
         receive a confirmation email. You can safely close this dialog while waiting.`
      )}
      <button type="button" data-back-summary class="btn-ghost self-center">
        ${icon('arrow-left', 'size-4')} Back to order summary
      </button>
    </div>`;
}

function renderCryptoStep(handle, session, checkoutLink) {
  handle.setTitle('Cryptocurrency payment');
  // A real anchor (href + target=_blank) opened by a direct click: never
  // popup-blocked, middle-clickable, and inspectable before leaving.
  showStep(handle, cryptoStepHtml(session.invoice, checkoutLink), (body) => {
    body.querySelector('[data-back-summary]')?.addEventListener('click', () => renderSummaryStep(handle, session));
  });
}

/** Guests are gated upstream by pages/premium.js (a receipt needs an email). */
export function openInternalCheckout(account, { premiumType, amount }) {
  const session = {
    account,
    accountId: account.id,
    premiumType,
    amount,
    baseTitle: premiumType === 'subscription' ? 'Premium subscription — annual' : 'Purchase credits',
    method: null,
    billing: null,
    invoice: null,
    pending: false,
    closed: false,
  };

  const handle = popup.open({
    title: session.baseTitle,
    size: 'lg',
    content: methodStepHtml(session),
    // onOpen's own handle parameter: popup.open() fires onOpen BEFORE
    // returning, so the `handle` const is still in its TDZ here.
    onOpen: (_body, openedHandle) => {
      for (const button of openedHandle.body.querySelectorAll('[data-method]')) {
        button.addEventListener('click', () => onMethodChosen(openedHandle, session, button.dataset.method));
      }
    },
  });
  handle.closed.then(() => {
    session.closed = true;
  });
}
