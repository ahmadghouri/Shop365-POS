/** How a product is sold, in the order shown in pickers. */
export const UNIT_TYPE_LABELS = Object.freeze({
  weight: 'By weight (kg)',
  volume: 'By volume (L)',
  piece: 'By piece',
});

/** What one sale price (or cost) covers: "per kg", "per L", "per piece". */
export const PRICE_UNIT_LABELS = Object.freeze({
  weight: 'per kg',
  volume: 'per L',
  piece: 'per piece',
});

/** An order line's name with its pack, if it has one: "Surf Excel · Offer". */
export const lineLabel = (line) =>
  line.unitLabel ? `${line.productName} · ${line.unitLabel}` : line.productName;
