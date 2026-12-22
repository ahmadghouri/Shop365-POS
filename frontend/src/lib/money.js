const MONEY_PATTERN = /^\d+(\.\d{1,2})?$/;

/**
 * Units a quantity can be typed in, per product `unitType`. `factor` converts to base units
 * (g, ml, pcs); the first unit is the default.
 */
export const QUANTITY_UNITS = Object.freeze({
  weight: Object.freeze([
    { value: 'kg', factor: 1000 },
    { value: 'g', factor: 1 },
  ]),
  volume: Object.freeze([
    { value: 'L', factor: 1000 },
    { value: 'ml', factor: 1 },
  ]),
  piece: Object.freeze([{ value: 'pcs', factor: 1 }]),
});

const FACTORS = Object.freeze(
  Object.fromEntries(
    Object.values(QUANTITY_UNITS)
      .flat()
      .map((unit) => [unit.value, unit.factor]),
  ),
);

// "12.5" with scale 100 -> 1250. Integer maths only, so there is no float rounding.
function parseScaled(text, scale) {
  const [whole, fraction = ''] = text.split('.');
  const digits = String(scale).length - 1;
  const result = Number(whole) * scale + Number(fraction.padEnd(digits, '0') || 0);
  return Number.isSafeInteger(result) ? result : null;
}

/** Typed amount to integer paisa: "12.5" -> 1250. Returns null when the text is not a valid amount. */
export function parseMoney(text) {
  const value = String(text ?? '').trim();
  return MONEY_PATTERN.test(value) ? parseScaled(value, 100) : null;
}

const COST_PATTERN = /^\d+(\.\d{1,4})?$/;

/**
 * Typed unit cost to paisa, keeping up to 2 decimals of a paisa: "44.443" -> 4444.3.
 * Returns null when the text is not a valid cost (more than 4 decimals, letters).
 */
export function parseCost(text) {
  const value = String(text ?? '').trim();
  if (!COST_PATTERN.test(value)) return null;
  const units = parseScaled(value, 10_000);
  return units === null ? null : units / 100;
}

/**
 * Typed quantity in `unit` (kg, g, L, ml, pcs) to integer base units: ("1.25", "kg") -> 1250.
 * kg and L allow up to 3 decimals; g, ml and pcs must be whole. Returns null when invalid.
 */
export function parseQuantity(text, unit) {
  const factor = FACTORS[unit];
  if (!factor) return null;

  const value = String(text ?? '').trim();
  const decimals = String(factor).length - 1;
  const pattern = decimals > 0 ? new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`) : /^\d+$/;
  return pattern.test(value) ? parseScaled(value, factor) : null;
}
