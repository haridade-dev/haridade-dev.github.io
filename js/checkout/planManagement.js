/**
 * Plan-management popups — the /myprofile plan card actions. Two premium
 * models exist (subscription / pay-as-you-go credit) and subscriptions are
 * either internal (annual, one-time) or Patreon-managed (monthly) — what a
 * user can do about their plan depends on both.
 */
import { escapeHtml, formatDate, icon } from '../core/dom.js';
import { navigate } from '../core/navigation.js';
import { subscriptionProviderLabel } from '../accounts/identity.js';
import { popup } from '../ui/popup.js';
import {
  PATREON_MEMBERSHIP_URL,
  PRICING,
  infoBoxHtml,
  openCreditCheckout,
  openInternalCheckout,
} from './checkout.js';

/** 7 days — deactivation delay once flagged. */
const DOWNGRADE_GRACE_SECONDS = 604800;

/** Sentinel: an ongoing pledge — not a real date. */
const NO_FIXED_EXPIRY = 9_999_999_999;

/**
 * True when the end date is in the past. Patreon pledges carry the
 * no-expiry sentinel and are excluded.
 */
export function subscriptionExpired(account) {
  const endDate = Number(account?.subscriptionEndDate) || 0;
  return endDate > 0 && endDate < NO_FIXED_EXPIRY && endDate < Math.floor(Date.now() / 1000);
}

/** Projected deactivation date (unix seconds), once flagged. */
export function subscriptionGraceEnd(account) {
  const warning = Number(account?.downgradeWarning) || 0;
  return warning > 0 ? warning + DOWNGRADE_GRACE_SECONDS : null;
}

function stepHtml(n, text) {
  return `
    <li class="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
      <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-500/10 text-xs font-bold text-brand-400 ring-1 ring-brand-500/20">${n}</span>
      <span class="text-sm text-slate-300">${text}</span>
    </li>`;
}

function recapRowHtml(label, value, { highlight = false } = {}) {
  return `
    <div class="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
      <span class="text-xs text-slate-400">${label}</span>
      <span class="text-sm font-semibold ${highlight ? 'text-emerald-300' : 'text-white'}">${value}</span>
    </div>`;
}

function contactSupportAction(variant = 'primary') {
  return {
    label: 'Contact support',
    icon: 'mail',
    variant,
    onClick: (handle) => {
      handle.close();
      navigate('/contact');
    },
  };
}

/**
 * "Manage subscription" for provider-managed subscriptions. The generic
 * variant covers gumroad / unknown providers that older accounts may
 * still carry.
 */
export function openManageSubscriptionPopup(account) {
  const provider = account.subscriptionProvider;
  const label = subscriptionProviderLabel(provider) || 'an external provider';

  if (provider !== 'patreon') {
    popup.open({
      title: 'Manage your subscription',
      size: 'sm',
      content: `
        <div class="flex flex-col gap-4">
          <p class="text-sm leading-relaxed text-slate-300">
            Your subscription is managed by <strong class="font-semibold text-white">${escapeHtml(label)}</strong> —
            HariFile only mirrors its status. Every change (renewal, cancellation) happens on
            ${escapeHtml(label)}'s side, from the account or receipt emails you have there.
          </p>
          <p class="text-sm leading-relaxed text-slate-400">
            Can't find your membership, or something looks off? Contact support and we'll sort it out.
          </p>
        </div>`,
      actions: [{ label: 'Close', variant: 'ghost' }, contactSupportAction()],
    });
    return;
  }

  popup.open({
    title: 'Manage your subscription',
    size: 'md',
    content: `
      <div class="flex flex-col gap-5">
        <p class="text-sm leading-relaxed text-slate-300">
          Your monthly subscription is billed and managed by
          <strong class="font-semibold text-white">Patreon</strong> — HariFile only mirrors its status.
          Every change (payment method, cancellation) happens on Patreon:
        </p>
        <ol class="flex flex-col gap-2">
          ${stepHtml(1, 'Open your Patreon membership page')}
          ${stepHtml(2, 'Find your HariFile membership')}
          ${stepHtml(3, 'Edit or cancel it there')}
        </ol>
        ${infoBoxHtml(
          'info',
          'brand',
          'After a cancellation, Premium stays active until the end of the current Patreon billing period.'
        )}
        <a href="${PATREON_MEMBERSHIP_URL}" target="_blank" rel="noopener noreferrer" class="btn-primary w-full">
          ${icon('external-link', 'size-4')} Open Patreon
        </a>
        <p class="text-center text-xs leading-relaxed text-slate-500">
          Something looks off?
          <a href="/contact" class="font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300">Contact support</a>
        </p>
      </div>`,
  });
}

/**
 * "Extend duration": a new annual purchase adds 12 months on top of the
 * current end date while active; once expired, a fresh year starts from the
 * payment date. Goes straight into the annual internal checkout — extending
 * never means the monthly plan, so the billing-period picker is skipped on
 * purpose.
 */
export function openExtendSubscriptionPopup(account) {
  const endDate = Number(account.subscriptionEndDate) || 0;
  const expired = subscriptionExpired(account);
  // Extending adds a year (setFullYear + 1 on the end date).
  const projected = Math.floor(
    new Date(endDate * 1000).setFullYear(new Date(endDate * 1000).getFullYear() + 1) / 1000
  );

  popup.open({
    title: 'Extend your subscription',
    size: 'md',
    content: `
      <div class="flex flex-col gap-5">
        ${
          expired
            ? infoBoxHtml(
                'triangle-alert',
                'amber',
                `Your subscription expired on <strong class="font-semibold">${escapeHtml(formatDate(endDate))}</strong>.
                 A new annual period starts as soon as the payment completes.`
              )
            : `
              <p class="text-sm leading-relaxed text-slate-300">
                Purchasing a new annual period adds <strong class="font-semibold text-white">12 months on top</strong>
                of your current subscription — no day is lost:
              </p>
              <div class="flex flex-col gap-2">
                ${recapRowHtml('Current validity', escapeHtml(formatDate(endDate)))}
                ${recapRowHtml('Validity after extension', escapeHtml(formatDate(projected)), { highlight: true })}
              </div>
            `
        }
        <p class="text-center text-xs leading-relaxed text-slate-500">
          Annual subscription — $${PRICING.subscription.annual} / year, excluding VAT (calculated at checkout).
          Card, PayPal or cryptocurrency.
        </p>
      </div>`,
    actions: [
      { label: 'Close', variant: 'ghost' },
      {
        label: 'Continue to payment',
        icon: 'lock',
        variant: 'primary',
        onClick: (handle) => {
          handle.close();
          openInternalCheckout(account, { premiumType: 'subscription', amount: PRICING.subscription.annual });
        },
      },
    ],
  });
}

/**
 * "Switch to Pay As You Go": purchasing credit converts the account to
 * metered billing. The remaining subscription time is NOT paused or
 * converted — its end date keeps counting down — hence the up-front
 * warning; converting it into credit is a manual support operation.
 */
export function openSwitchToPaygPopup(account) {
  const endDate = Number(account.subscriptionEndDate) || 0;
  const validUntil = endDate > 0 && endDate < NO_FIXED_EXPIRY ? formatDate(endDate) : null;

  popup.open({
    title: 'Switch to Pay As You Go',
    size: 'md',
    content: `
      <div class="flex flex-col gap-5">
        <p class="text-sm leading-relaxed text-slate-300">
          Pay-as-you-go turns Premium into metered billing:
          <strong class="font-semibold text-white">$${PRICING.credit.storageRate}</strong> per TB / month of storage,
          <strong class="font-semibold text-white">$${PRICING.credit.trafficRate}</strong> per TB of traffic,
          <strong class="font-semibold text-white">$${PRICING.credit.minMonthly}</strong> minimum monthly usage.
          Purchasing credit converts your account as soon as the payment completes.
        </p>
        ${infoBoxHtml(
          'triangle-alert',
          'amber',
          `Your remaining subscription time${validUntil ? ` (valid until <strong class="font-semibold">${escapeHtml(validUntil)}</strong>)` : ''}
           is <strong class="font-semibold">not paused and not converted</strong> — it keeps running in the
           background. To convert the remaining period into credit instead, contact support
           <strong class="font-semibold">before</strong> adding credit.`
        )}
      </div>`,
    actions: [
      contactSupportAction('ghost'),
      {
        label: 'Continue to credit purchase',
        icon: 'coins',
        variant: 'primary',
        onClick: (handle) => {
          handle.close();
          openCreditCheckout(account);
        },
      },
    ],
  });
}

/**
 * "Cancel" for internal subscriptions: nothing to cancel — one-time payments
 * that never renew automatically. The popup exists to say exactly that (and
 * route account deletion to support).
 */
export function openCancelSubscriptionPopup(account) {
  const endDate = Number(account.subscriptionEndDate) || 0;
  const validUntil = endDate > 0 && endDate < NO_FIXED_EXPIRY ? formatDate(endDate) : null;

  popup.open({
    title: 'Cancel your subscription',
    size: 'sm',
    content: `
      <div class="flex flex-col gap-4">
        <p class="text-sm leading-relaxed text-slate-300">
          There is nothing to cancel: HariFile subscriptions are one-time purchases and
          <strong class="font-semibold text-white">never renew automatically</strong>.
          ${validUntil ? `Your Premium stays active until <strong class="font-semibold text-white">${escapeHtml(validUntil)}</strong> and simply ends afterwards — no further payment is ever taken.` : ''}
        </p>
        <p class="text-sm leading-relaxed text-slate-400">
          If you want to delete your account instead, Premium accounts are reviewed manually —
          the request goes through support.
        </p>
      </div>`,
    actions: [{ label: 'Close', variant: 'ghost' }, contactSupportAction()],
  });
}

/**
 * "Convert to subscription": turning a credit balance into subscription time
 * is a manual support operation. (Subscribing directly is always possible
 * and freezes the balance until the subscription ends — only the conversion
 * of the balance goes through support.)
 */
export function openConvertToSubscriptionPopup(account) {
  const sign = account.currencySign ?? '$';
  const credit = (Number(account.credit) || 0).toFixed(2);

  popup.open({
    title: 'Convert to a subscription',
    size: 'sm',
    content: `
      <div class="flex flex-col gap-4">
        <p class="text-sm leading-relaxed text-slate-300">
          Your remaining credit balance (<strong class="font-semibold text-white">${escapeHtml(sign)}${credit}</strong>)
          can be converted into subscription time on the annual plan — this is done manually by our team.
        </p>
        <p class="text-sm leading-relaxed text-slate-400">
          Contact support and we'll take care of it.
        </p>
      </div>`,
    actions: [{ label: 'Close', variant: 'ghost' }, contactSupportAction()],
  });
}
