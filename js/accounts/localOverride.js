/**
 * HariFile — local owner override (front-end only).
 *
 * Account tier/roles come from the Gofile API (api.gofile.io). This clone has
 * no access to those servers, so nothing here changes the real account: the
 * record for LOCAL_OVERRIDE_EMAIL is rewritten in this browser only, after
 * every API sync and every load from localStorage, so the UI shows it as
 * Premium (internal subscription, no fixed expiry) with staff flags.
 * Endpoints that require real staff or Premium rights are still enforced and
 * answered by the Gofile servers.
 */
export const LOCAL_OVERRIDE_EMAIL = 'dperaixd@gmail.com';

// Same sentinel as checkout/planManagement.js ("no fixed expiry").
const NO_FIXED_EXPIRY = 9_999_999_999;

// formatBytes() in core/dom.js uses decimal units; plan figures come from
// PRICING.subscription in checkout/checkout.js (3 TB storage, 5 TB traffic).
const TB = 1_000_000_000_000;
const OVERRIDE = Object.freeze({
  tier: 'premium',
  premiumType: 'subscription',
  subscriptionProvider: 'internal',
  subscriptionEndDate: NO_FIXED_EXPIRY,
  downgradeWarning: 0,
  subscriptionLimitStorage: 3 * TB,
  subscriptionLimitDirectTraffic: 5 * TB,
  isAdmin: true,
  isModerator: true,
});

export function isLocalOverrideAccount(account) {
  const email = typeof account?.email === 'string' ? account.email.trim().toLowerCase() : '';
  return email === LOCAL_OVERRIDE_EMAIL;
}

/** Returns a copy with the owner fields forced, or the input unchanged. */
export function applyLocalOverride(account) {
  if (!isLocalOverrideAccount(account)) return account;
  return { ...account, ...OVERRIDE };
}
