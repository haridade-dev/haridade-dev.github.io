/** Presentation helpers for account records — pure functions, nothing persisted. */
import * as blockies from '../vendor/blockies.js';

// Guest accounts get a synthetic email (the regex below is the exact shape).
const GUEST_EMAIL = /^guest(\d+)@gofile\.io$/;

export function accountDisplayName(account) {
  const match = GUEST_EMAIL.exec(account?.email ?? '');
  if (match) return `Guest ${match[1]}`;
  return account?.email ?? 'Unknown account';
}

export function isGuestAccount(account) {
  return account?.tier === 'guest';
}

export function accountTierLabel(account) {
  switch (account?.tier) {
    case 'guest':
      return 'Guest account';
    case 'premium':
      return account?.isAdmin === true ? 'Premium Master account' : 'Premium';
    case 'standard':
      return 'Standard account';
    default:
      return 'Account';
  }
}

export function accountTierBadge(account) {
  switch (account?.tier) {
    case 'premium':
      return account?.isAdmin === true
        ? { label: 'Premium Master', icon: 'crown', classes: 'bg-amber-500/10 text-amber-300 ring-amber-500/25' }
        : { label: 'Premium', icon: 'crown', classes: 'bg-amber-500/10 text-amber-300 ring-amber-500/25' };
    case 'standard':
      return { label: 'Standard', icon: 'circle-user-round', classes: 'bg-brand-500/10 text-brand-300 ring-brand-500/25' };
    case 'guest':
      return { label: 'Guest', icon: 'user-round', classes: 'bg-slate-500/10 text-slate-300 ring-white/15' };
    default:
      return { label: 'Account', icon: 'circle-user-round', classes: 'bg-slate-500/10 text-slate-300 ring-white/15' };
  }
}

/** 'credit' premium accounts are billed pay-as-you-go; others subscribe. */
export function premiumTypeLabel(account) {
  if (account?.tier !== 'premium') return null;
  return account.premiumType === 'credit' ? 'Pay-as-you-go' : 'Subscription';
}

/** Provider label; "internal" = sold by HariFile directly. */
export function subscriptionProviderLabel(provider) {
  switch (provider) {
    case 'internal':
      return 'HariFile';
    case 'patreon':
      return 'Patreon';
    case 'gumroad':
      return 'Gumroad';
    default:
      return provider ?? '';
  }
}

/**
 * Identicon seed. MUST stay stable, so avatars never change: guests were
 * keyed by their domain-stripped email, standard accounts by their plain
 * email.
 */
function accountIconSeed(account) {
  const email = account?.email ?? '';
  return GUEST_EMAIL.test(email) ? email.replace(/@.*/, '') : email;
}

const iconCache = new Map();

/** 64x64 identicon data URL — deterministic per account, so avatars are stable. */
export function accountIconUrl(account) {
  const seed = accountIconSeed(account);
  let url = iconCache.get(seed);
  if (!url) {
    url = blockies.create({ seed, size: 16 }).toDataURL();
    iconCache.set(seed, url);
  }
  return url;
}
