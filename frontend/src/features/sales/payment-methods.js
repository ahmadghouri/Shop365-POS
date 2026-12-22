import { paymentLabel } from '@/features/online-orders/payment-labels';

/** How a bill is paid; the backend's PAYMENT_METHODS in the same order. Cash is the default. */
export const PAYMENT_METHOD_LABELS = Object.freeze({
  cash: 'Cash',
  jazzcash: 'JazzCash',
  easypaisa: 'Easypaisa',
  bank: 'Bank transfer',
  card: 'Card',
});

/** The methods behind the till's Other button. */
export const OTHER_PAYMENT_METHODS = Object.keys(PAYMENT_METHOD_LABELS).filter(
  (method) => method !== 'cash',
);

/** A sale's payment method; an online sale (`online`) was paid on Shop365. */
export const salePaymentLabel = (method) =>
  method === 'online' ? 'Shop365' : PAYMENT_METHOD_LABELS[method];

/**
 * "JazzCash (Ref TX-91)", or just the method without a reference. An online sale:
 * "Shop365, Cash on delivery".
 */
export function formatPaidBy({ paymentMethod, paymentReference, online }) {
  if (paymentMethod === 'online') {
    return online ? `Shop365, ${paymentLabel(online.paymentMethod)}` : 'Shop365';
  }
  const label = PAYMENT_METHOD_LABELS[paymentMethod];
  return paymentReference ? `${label} (Ref ${paymentReference})` : label;
}
