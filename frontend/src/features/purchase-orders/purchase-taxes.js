import { formatMoney } from '@/lib/format';
import { landedUnitCost, lineTotal, purchaseTaxAmounts, splitByWeight } from '@/lib/pricing';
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

/** `taxes` with their amounts on `subtotal`, and the total including them (as the server does). */
export function applyTaxes(taxes, subtotal) {
  const amounts = purchaseTaxAmounts(subtotal, taxes);
  return {
    taxes: taxes.map((tax, index) => ({ ...tax, amount: amounts[index] })),
    total: amounts.reduce((sum, amount) => sum + amount, subtotal),
  };
}

/**
 * Cost per price unit of each line with its share of `taxTotal`, spread over the stocked
 * quantity (net of kaat), as receiving stores it. Null for lines that stock nothing.
 */
export function costsWithTax(lines, taxTotal) {
  const delivered = lines.filter((line) => line.quantity > 0 && line.unitCost !== null);
  const shares = splitByWeight(
    taxTotal,
    delivered.map((line) => lineTotal(line.quantity, line.unitCost, line.unitType)),
  );
  return lines.map((line) => {
    const index = delivered.indexOf(line);
    const stockedQuantity = line.quantity - (line.kaatQuantity ?? 0);
    if (index === -1 || stockedQuantity <= 0) return null;
    return landedUnitCost({ ...line, taxAmount: shares[index], stockedQuantity });
  });
}
