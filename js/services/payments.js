/**
 * Payment / checkout endpoints for the /premium funnel. All anonymous (no
 * token): an invoice is identified by its uuid and paying for an email
 * upgrades that email's account, so the invoice email must be the account
 * email. Provider sessions are keyed by invoice id — PayPal creates the
 * order client-side (custom_id = invoice id), Stripe and BTCPay return a
 * hosted checkout URL.
 */
import { ApiError, apiFetch } from './api.js';

/**
 * GET /getCountries — static list, memoized at module level so every
 * checkout popup in a session shares one fetch; a failed fetch is not
 * memoized (the next call retries).
 */
let countriesPromise = null;
export function getCountries() {
  countriesPromise ??= apiFetch('/getCountries').catch((error) => {
    countriesPromise = null;
    throw error;
  });
  return countriesPromise;
}

/** POST /createinvoicePending — creates a pending invoice; the server computes VAT and returns the final amounts. */
export function createInvoicePending(payload) {
  return apiFetch('/createinvoicePending', { method: 'POST', body: payload });
}

/**
 * POST /createPaymentStripe — Stripe-hosted checkout URL. Quirk: `paymentUrl`
 * sits at the top level of the response body, next to `status` — not inside
 * `data` (hence envelope: true).
 */
export async function createStripePaymentUrl(invoiceId) {
  const result = await apiFetch('/createPaymentStripe', {
    method: 'POST',
    body: { invoiceId },
    timeout: 30_000, // provider session creation can take a few seconds
    envelope: true,
  });
  if (!result?.paymentUrl) {
    throw new ApiError('Missing paymentUrl in response', { kind: 'transient', apiStatus: 'error-createOrder' });
  }
  return result.paymentUrl;
}

/**
 * POST /createPaymentStripeMor — Stripe Managed Payments (merchant of record)
 * checkout URL: Stripe becomes the seller of record and handles tax
 * calculation/collection/remittance, invoicing and transaction-level support.
 * NOT activated yet: the card flow still uses createStripePaymentUrl — the
 * switch lives in STRIPE_MOR_ENABLED (checkout/checkout.js) and is flipped
 * only once the endpoint is validated.
 * Same response quirk as /createPaymentStripe: `paymentUrl` sits at the top
 * level of the response body, next to `status` — not inside `data` (hence
 * envelope: true).
 */
export async function createStripeMorPaymentUrl(invoiceId) {
  const result = await apiFetch('/createPaymentStripeMor', {
    method: 'POST',
    body: { invoiceId },
    timeout: 30_000, // provider session creation can take a few seconds
    envelope: true,
  });
  if (!result?.paymentUrl) {
    throw new ApiError('Missing paymentUrl in response', { kind: 'transient', apiStatus: 'error-createOrder' });
  }
  return result.paymentUrl;
}

/**
 * POST /createPaymentBtcpay — BTCPay checkout URL; the invoice object comes
 * back inside `data` and its `checkoutLink` is the hosted payment page.
 */
export async function createBtcpayCheckoutLink(invoiceId) {
  const data = await apiFetch('/createPaymentBtcpay', {
    method: 'POST',
    body: { invoiceId },
    timeout: 30_000, // provider session creation can take a few seconds
  });
  if (!data?.checkoutLink) {
    throw new ApiError('Missing checkoutLink in response', { kind: 'transient', apiStatus: 'error-createOrder' });
  }
  return data.checkoutLink;
}
