import { formatMoney } from '@/lib/format';
import {
  landedUnitCost,
  lineTotal,
  purchaseDiscountAmount,
  purchaseTaxAmounts,
  splitByWeight,
} from '@/lib/pricing';
import { createRequestId } from '@/lib/request-id';

export const MAX_TAXES = 10;
// Percent taxes are basis points, so 100% is 10000.
const MAX_PERCENT = 10_000;

/** "17.5%" for a percent tax (stored in basis points), "Rs 500" for a fixed one. */
export const formatTaxRate = (tax, currencyLabel) =>
  tax.type === 'percent' ? `${tax.value / 100}%` : formatMoney(tax.value, currencyLabel);

/** A tax editor row; `key` only exists in the form. */
export const toTaxRow = (tax = {}) => ({
  key: createRequestId(),
  name: tax.name ?? '',
  type: tax.type ?? 'percent',
  value: tax.value ?? null,
});

/** Tax rows as the API takes them; an empty value counts as 0 until it is typed. */
export const taxesFromRows = (rows) =>
  rows.map((row) => ({ name: row.name.trim(), type: row.type, value: row.value ?? 0 }));

/** Why the entered taxes cannot be sent, or null when they are fine. */
export function taxesError(taxes) {
  const names = taxes.map((tax) => tax.name.trim().toLowerCase());
  if (names.some((name) => !name)) return 'Enter a name for each tax.';
  if (new Set(names).size < names.length) return 'Each tax name can appear only once.';
  const unset = taxes.find((tax) => tax.value === null);
  if (unset) return `Enter the ${unset.name.trim()} value.`;
  if (taxes.some((tax) => tax.type === 'percent' && tax.value > MAX_PERCENT)) {
    return 'A percent tax can be at most 100%.';
  }
  return null;
}

/** The discount editor row: `{ type, value }`, where an empty value means no discount. */
export const toDiscountRow = (discount) => ({
  type: discount?.type ?? 'percent',
  value: discount?.value ?? null,
});

/** The discount row as the API takes it: null when nothing (or 0) is entered. */
export const discountFromRow = (row) => (row.value > 0 ? { type: row.type, value: row.value } : null);

/** Why the entered discount cannot be sent, or null when it is fine. */
export function discountError(row, subtotal) {
  if (!(row.value > 0)) return null;
  if (row.type === 'percent' && row.value > MAX_PERCENT) return 'A percent discount can be at most 100%.';
  if (row.type === 'fixed' && row.value > subtotal) {
    return 'The discount cannot be more than the goods total.';
  }
  return null;
}

/**
 * The bill on `subtotal`, as the server does it: the discount comes off first, the taxes apply to
 * what is left, and the total includes them. `discount` is null or has its amount.
 */
export function applyTaxes(taxes, subtotal, discount = null) {
  const discountAmount = purchaseDiscountAmount(subtotal, discount);
  const net = subtotal - discountAmount;
  const amounts = purchaseTaxAmounts(net, taxes);
  return {
    discount: discount ? { ...discount, amount: discountAmount } : null,
    taxes: taxes.map((tax, index) => ({ ...tax, amount: amounts[index] })),
    total: amounts.reduce((sum, amount) => sum + amount, net),
  };
}

/**
 * Cost per price unit of each line with its share of `taxTotal`, less its share of
 * `discountTotal`, spread over the stocked quantity (net of kaat), as receiving stores it.
 * Null for lines that stock nothing.
 */
export function costsWithTax(lines, taxTotal, discountTotal = 0) {
  const delivered = lines.filter((line) => line.quantity > 0 && line.unitCost !== null);
  const weights = delivered.map((line) => lineTotal(line.quantity, line.unitCost, line.unitType));
  const taxShares = splitByWeight(taxTotal, weights);
  const discountShares = splitByWeight(discountTotal, weights);
  return lines.map((line) => {
    const index = delivered.indexOf(line);
    const stockedQuantity = line.quantity - (line.kaatQuantity ?? 0);
    if (index === -1 || stockedQuantity <= 0) return null;
    return landedUnitCost({
      ...line,
      taxAmount: taxShares[index],
      discountAmount: discountShares[index],
      stockedQuantity,
    });
  });
}

/**
 * Amount of each line with its share of `taxTotal`, less its share of `discountTotal` (split as
 * receiving splits them). Null for lines that were not delivered.
 */
export function totalsWithTax(lines, taxTotal, discountTotal = 0) {
  const delivered = lines.filter((line) => line.quantity > 0 && line.unitCost !== null);
  const amounts = delivered.map((line) => lineTotal(line.quantity, line.unitCost, line.unitType));
  const taxShares = splitByWeight(taxTotal, amounts);
  const discountShares = splitByWeight(discountTotal, amounts);
  return lines.map((line) => {
    const index = delivered.indexOf(line);
    return index === -1 ? null : amounts[index] + taxShares[index] - discountShares[index];
  });
}

/** Heading for the per-line landed cost: "with tax", "after discount" or both. */
export function landedCostLabel(hasTaxes, hasDiscount) {
  if (hasTaxes && hasDiscount) return 'with tax and discount';
  return hasDiscount ? 'after discount' : 'with tax';
}
