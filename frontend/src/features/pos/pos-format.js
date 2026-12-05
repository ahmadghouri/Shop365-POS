import { formatMoney, formatQuantity } from '@/lib/format';

const RATE_SUFFIXES = Object.freeze({ weight: '/kg', volume: '/L', piece: '' });

/** A sale price per price unit: "Rs 500/kg", "Rs 120/L", "Rs 50" (per piece). */
export function formatRate(paisa, unitType, currencyLabel) {
  return `${formatMoney(paisa, currencyLabel)}${RATE_SUFFIXES[unitType] ?? ''}`;
}

/** A sold line's amount and price: "2 × Rs 250" for units, "1.5 kg × Rs 500/kg" otherwise. */
export function formatSoldAmount(item, currencyLabel) {
  return item.unitId
    ? `${item.count} × ${formatMoney(item.unitPrice, currencyLabel)}`
    : `${formatQuantity(item.quantity, item.unitType)} × ${formatRate(item.unitPrice, item.unitType, currencyLabel)}`;
}
