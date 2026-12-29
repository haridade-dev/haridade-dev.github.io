/**
 * PayPal JS SDK loader + order buttons for the checkout funnel. The SDK MUST
 * come from PayPal's own origin (PayPal does not support self-hosting — it
 * enforces its own versioning and eligibility logic), the one sanctioned
 * exception to the project's no-CDN rule. `custom_id` carries the invoice id
 * and `amount.value` the invoice total; the server reconciles them after
 * capture.
 */

// Live merchant client-id.
const PAYPAL_CLIENT_ID = 'AUMhhKZsCLPzu-hHyF3nJWi3lCCmicQuLCxXPNrviw239k1_i1v9F1r1OOQKkrzu1y_JNUNEYx_0y3dv';

/**
 * Loaded at most once per page: the SDK is parameterized by currency at load
 * time and cannot be re-parameterized without a reload.
 */
let sdkPromise = null;

export function loadPayPalSdk(currency = 'USD') {
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    if (window.paypal?.Buttons) return resolve();
    const script = document.createElement('script');
    script.src =
      `https://www.paypal.com/sdk/js?client-id=${PAYPAL_CLIENT_ID}` +
      `&currency=${encodeURIComponent(currency)}&components=buttons&enable-funding=card`;
    script.onload = () => (window.paypal?.Buttons ? resolve() : reject(new Error('PayPal SDK loaded without Buttons')));
    script.onerror = () => reject(new Error('Failed to load the PayPal SDK'));
    document.head.appendChild(script);
  });
  // A failed load (offline, ad-blocker…) must not poison later attempts —
  // reset so the next checkout retries.
  sdkPromise.catch(() => {
    sdkPromise = null;
  });
  return sdkPromise;
}

/**
 * Render one PayPal order button into `container`.
 * funding: 'paypal' | 'card'; order: { invoiceId, amount, currency } where
 * amount is the invoice total (priceFinalVAT). onError fires on SDK load /
 * order / capture failure or the buyer closing the PayPal window mid-flow.
 * Rejects if the SDK cannot be loaded/rendered — the caller shows the inline
 * error state. PayPal renders iframes into the container, so the caller must
 * not swap the container's parent DOM while a payment is in flight.
 */
export async function renderPayPalButton(container, { funding, order, onApprove, onError }) {
  await loadPayPalSdk(order.currency);

  const paypal = window.paypal;
  const buttons = paypal.Buttons({
    fundingSource: funding === 'card' ? paypal.FUNDING.CARD : paypal.FUNDING.PAYPAL,
    style: {
      layout: 'vertical',
      color: funding === 'card' ? 'black' : 'blue',
      shape: 'rect',
      label: 'pay',
    },
    createOrder: (data, actions) =>
      actions.order.create({
        purchase_units: [
          {
            amount: { value: String(order.amount) },
            custom_id: order.invoiceId,
          },
        ],
        application_context: { shipping_preference: 'NO_SHIPPING' },
      }),
    onApprove: (data, actions) =>
      // .then(onApprove, onError): a capture rejection must surface as a
      // payment failure, not an unhandled rejection inside the SDK.
      actions.order.capture().then(onApprove, onError),
    onError: () => onError(),
  });

  await buttons.render(container);
}
