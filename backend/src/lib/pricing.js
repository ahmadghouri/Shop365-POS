// Integer money maths. frontend/src/lib/pricing.js must behave exactly the same
// (weightedAverageCost is backend-only: the frontend never computes costs).
// Money is in paisa; quantities are in base units (g, ml, pcs).

/** Base units per price unit: prices are per kg, per L or per piece. */
const PRICE_UNIT_SIZE = Object.freeze({ weight: 1000, volume: 1000, piece: 1 });
const CASH_ROUNDING = 100;

/** `a * b / c` rounded half up, exact for any integers (BigInt). Needs a, b >= 0 and c > 0. */
function mulDivRound(a, b, c) {
  if (a < 0 || b < 0 || c <= 0) {
    throw new RangeError('mulDivRound needs a >= 0, b >= 0 and c > 0');
  }
  const divisor = BigInt(c);
  return Number((2n * BigInt(a) * BigInt(b) + divisor) / (2n * divisor));
}

/** Price of `quantity` base units at `price` per price unit, rounded half up. */
function lineTotal(quantity, price, unitType) {
  if (!Object.hasOwn(PRICE_UNIT_SIZE, unitType)) {
    throw new RangeError(`Unknown unit type: ${unitType}`);
  }
  return mulDivRound(quantity, price, PRICE_UNIT_SIZE[unitType]);
}

/** Price of one product unit: its override, otherwise derived from the product's sale price. */
function unitPrice(unit, product) {
  return unit.priceOverride ?? lineTotal(unit.quantity, product.salePrice, product.unitType);
}

/** Rounds a bill to the nearest rupee (half up). `roundOff` is `total - net`. */
function roundToCash(net) {
  const total = mulDivRound(net, 1, CASH_ROUNDING) * CASH_ROUNDING;
  return { total, roundOff: total - net };
}

/** Weighted average cost of the stock on hand and the added stock, rounded half up. */
function weightedAverageCost({ onHand, avgCost, quantity, unitCost }) {
  const total = onHand + quantity;
  return unitCost >= avgCost
    ? avgCost + mulDivRound(quantity, unitCost - avgCost, total)
    : unitCost + mulDivRound(onHand, avgCost - unitCost, total);
}

module.exports = {
  PRICE_UNIT_SIZE,
  lineTotal,
  unitPrice,
  roundToCash,
  mulDivRound,
  weightedAverageCost,
};
