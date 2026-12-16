import { formatMoney, formatQuantity } from '@/lib/format';
import { lineTotal } from '@/lib/pricing';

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

/** What `count` units of a line saved against its regular price: 0 unless it sold on offer. */
export function lineSaving(item, count = item.count) {
  return item.regularPrice ? (item.regularPrice - item.unitPrice) * count : 0;
}

/** What the customer saved on a bill: its offer lines and the discount. */
export function billSaving(sale) {
  return sale.items.reduce((sum, item) => sum + lineSaving(item), sale.discount);
}

/**
 * A priced cart line's cost at its product's average cost: undefined when the catalog has no cost
 * (no `tillCost` permission), null when the cost is not known yet.
 */
export function lineCost(line) {
  const avgCost = line.product?.avgCost;
  if (avgCost === undefined) {
    return undefined;
  }
  return avgCost > 0 ? lineTotal(line.quantity, avgCost, line.unitType) : null;
}

/** The cart's cost, like `lineCost`: undefined when hidden, null when any line's is not known. */
export function cartCost(lines) {
  const costs = lines.map(lineCost);
  if (costs.length === 0 || costs.includes(undefined)) {
    return undefined;
  }
  return costs.includes(null) ? null : costs.reduce((sum, cost) => sum + cost, 0);
}
