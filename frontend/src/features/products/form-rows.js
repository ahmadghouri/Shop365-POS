import { createRequestId } from '@/lib/request-id';
import { lineTotal } from '@/lib/pricing';
import { lineLabel } from './product-labels';

/** A unit editor row; `key` only exists in the form, `id` marks a saved unit. */
export function toUnitDraft(unit = {}) {
  return {
    key: createRequestId(),
    id: unit.id,
    label: unit.label ?? '',
    quantity: unit.quantity ?? null,
    barcode: unit.barcode ?? '',
    extraBarcodes: [...(unit.extraBarcodes ?? [])],
    priceOverride: unit.priceOverride ?? null,
  };
}

/** Product lines are unique per product, and per pack (`unitId`) where lines have packs. */
export const lineKey = (line) => `${line.productId}:${line.unitId ?? ''}`;

/** Sum of the product lines that have both a quantity and a cost. */
export function linesTotal(lines) {
  return lines.reduce(
    (sum, line) =>
      line.quantity > 0 && line.unitCost !== null
        ? sum + lineTotal(line.quantity, line.unitCost, line.unitType)
        : sum,
    0,
  );
}

/** The first problem with product lines as a message, or null when they can be sent. */
export function linesError(lines, { withCost = false } = {}) {
  if (lines.length === 0) {
    return 'Add at least one product.';
  }
  const incomplete = lines.find(
    (line) => !(line.quantity > 0) || (withCost && line.unitCost === null),
  );
  if (incomplete) {
    const fields = withCost ? 'quantity and cost' : 'quantity';
    return `Enter the ${fields} for ${lineLabel(incomplete)}.`;
  }
  return null;
}
