// Integer money maths. backend/src/lib/pricing.js must behave exactly the same.
// Money is in paisa; quantities are in base units (g, ml, pcs).

/** Base units per price unit: prices are per kg, per L or per piece. */
export const PRICE_UNIT_SIZE = Object.freeze({ weight: 1000, volume: 1000, piece: 1 });
const CASH_ROUNDING = 100;

/** `a * b / c` rounded half up, exact for any integers (BigInt). Needs a, b >= 0 and c > 0. */
export function mulDivRound(a, b, c) {
  if (a < 0 || b < 0 || c <= 0) {
    throw new RangeError('mulDivRound needs a >= 0, b >= 0 and c > 0');
  }
  const divisor = BigInt(c);
  return Number((2n * BigInt(a) * BigInt(b) + divisor) / (2n * divisor));
}

/** Price of `quantity` base units at `price` per price unit, rounded half up. */
export function lineTotal(quantity, price, unitType) {
  if (!Object.hasOwn(PRICE_UNIT_SIZE, unitType)) {
    throw new RangeError(`Unknown unit type: ${unitType}`);
  }
  return mulDivRound(quantity, price, PRICE_UNIT_SIZE[unitType]);
}

/** Price of one product unit: its override, otherwise derived from the product's sale price. */
export function unitPrice(unit, product) {
  return unit.priceOverride ?? lineTotal(unit.quantity, product.salePrice, product.unitType);
}

/** Rounds a bill to the nearest rupee (half up). `roundOff` is `total - net`. */
export function roundToCash(net) {
  const total = mulDivRound(net, 1, CASH_ROUNDING) * CASH_ROUNDING;
  return { total, roundOff: total - net };
}
