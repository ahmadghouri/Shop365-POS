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

/** "JazzCash (Ref TX-91)", or just the method without a reference. */
export function formatPaidBy({ paymentMethod, paymentReference }) {
  const label = PAYMENT_METHOD_LABELS[paymentMethod];
  return paymentReference ? `${label} (Ref ${paymentReference})` : label;
}
