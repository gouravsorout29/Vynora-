// Talks to Razorpay (the payment gateway). Keys come from environment variables:
//   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET
// RAZORPAY_API_BASE exists so tests can point at a local stand-in server.
import crypto from 'crypto';

const env = (k) => process.env[k] || '';
const base = () => env('RAZORPAY_API_BASE') || 'https://api.razorpay.com/v1';

export const configured = () => !!(env('RAZORPAY_KEY_ID') && env('RAZORPAY_KEY_SECRET'));
export const keyId = () => env('RAZORPAY_KEY_ID');

async function call(path, { method = 'GET', body } = {}) {
  const auth = Buffer.from(`${env('RAZORPAY_KEY_ID')}:${env('RAZORPAY_KEY_SECRET')}`).toString('base64');
  const res = await fetch(base() + path, {
    method,
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.description || `Razorpay error ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const createOrder = ({ amount, receipt, notes }) =>
  call('/orders', { method: 'POST', body: { amount, currency: 'INR', receipt, notes } });
export const fetchPayment = (id) => call(`/payments/${encodeURIComponent(id)}`);
export const capturePayment = (id, amount) =>
  call(`/payments/${encodeURIComponent(id)}/capture`, { method: 'POST', body: { amount, currency: 'INR' } });

const safeEqualHex = (a, b) => {
  const x = Buffer.from(String(a), 'utf8');
  const y = Buffer.from(String(b), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');

/** The signature the checkout hands to the app: HMAC-SHA256(order_id|payment_id) with the key secret. */
export const verifyCheckoutSignature = (orderId, paymentId, signature) =>
  !!env('RAZORPAY_KEY_SECRET') && !!signature && safeEqualHex(hmac(env('RAZORPAY_KEY_SECRET'), `${orderId}|${paymentId}`), signature);

/** Webhook signature: HMAC-SHA256 of the raw request body with the webhook secret. */
export const verifyWebhookSignature = (rawBody, signature) =>
  !!env('RAZORPAY_WEBHOOK_SECRET') && !!signature && !!rawBody && safeEqualHex(hmac(env('RAZORPAY_WEBHOOK_SECRET'), rawBody), signature);

export const webhookConfigured = () => !!env('RAZORPAY_WEBHOOK_SECRET');
