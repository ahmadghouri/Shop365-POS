import { formatMoney } from '@/lib/format';

/** 'unpaid' while we owe the supplier, 'advance' while they hold our money, else 'paid_up'. */
export function balanceStatus(balance) {
  if (balance > 0) {
    return 'unpaid';
  }
  return balance < 0 ? 'advance' : 'paid_up';
}

const BALANCE_WORDS = Object.freeze({ unpaid: 'Unpaid', advance: 'Advance' });

/** "Unpaid Rs 9,000", "Advance Rs 500" or "Paid up". */
export function balanceText(balance, currencyLabel) {
  const status = balanceStatus(balance);
  return status === 'paid_up'
    ? 'Paid up'
    : `${BALANCE_WORDS[status]} ${formatMoney(Math.abs(balance), currencyLabel)}`;
}
