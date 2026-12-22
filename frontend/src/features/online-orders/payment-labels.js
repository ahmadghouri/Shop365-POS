// Shop365 payment methods (docs/SHOP365-AGENT-GUIDE.md 5.4, payment.method).
export const PAYMENT_LABELS = Object.freeze({
  cash_on_delivery: 'Cash on delivery',
  jazzcash: 'JazzCash',
  meezan_bank: 'Meezan Bank',
});

export const paymentLabel = (method) => PAYMENT_LABELS[method] ?? method;
