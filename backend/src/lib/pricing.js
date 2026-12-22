// Integer money maths. frontend/src/lib/pricing.js must behave exactly the same
// (weightedAverageCost is backend-only: the frontend never computes costs).
// Money is in paisa; quantities are in base units (g, ml, pcs).
// Unit costs (avgCost, lastCost, unitCost) may carry 2 decimals of a paisa (4 decimals of a
// rupee); maths runs on them as whole hundredths of a paisa, and amounts round to whole paisa.

/** Base units per price unit: prices are per kg, per L or per piece. */
const PRICE_UNIT_SIZE = Object.freeze({ weight: 1000, volume: 1000, piece: 1 });
const CASH_ROUNDING = 100;
// Percent purchase taxes are stored in basis points: 1750 is 17.5%.
const BASIS_POINTS = 10_000;
// Hundredths of a paisa per paisa: the precision of a unit cost.
const COST_SCALE = 100;

/** A unit cost in paisa (up to 2 decimals) as whole hundredths of a paisa: 4444.3 -> 444430. */
function toCostUnits(cost) {
  return Math.round(cost * COST_SCALE);
}

/** Whole hundredths of a paisa back to paisa: 444430 -> 4444.3. */
function fromCostUnits(units) {
  return units / COST_SCALE;
}

/** `a * b / c` rounded half up, exact for any integers (BigInt). Needs a, b >= 0 and c > 0. */
function mulDivRound(a, b, c) {
  if (a < 0 || b < 0 || c <= 0) {
    throw new RangeError('mulDivRound needs a >= 0, b >= 0 and c > 0');
  }
  const divisor = BigInt(c);
  return Number((2n * BigInt(a) * BigInt(b) + divisor) / (2n * divisor));
}

/**
 * Amount of `quantity` base units at `price` per price unit, rounded half up to whole paisa.
 * `price` may be a unit cost with decimals of a paisa.
 */
function lineTotal(quantity, price, unitType) {
  if (!Object.hasOwn(PRICE_UNIT_SIZE, unitType)) {
    throw new RangeError(`Unknown unit type: ${unitType}`);
  }
  return mulDivRound(quantity, toCostUnits(price), PRICE_UNIT_SIZE[unitType] * COST_SCALE);
}

/** Cost per price unit of `quantity` base units worth `total` paisa, kept to a hundredth of a paisa. */
function costPerPriceUnit(total, quantity, unitType) {
  return fromCostUnits(mulDivRound(total * COST_SCALE, PRICE_UNIT_SIZE[unitType], quantity));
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

/** Amount of each purchase tax on `subtotal`: a percent (basis points) of it, or a fixed amount. */
function purchaseTaxAmounts(subtotal, taxes) {
  return taxes.map((tax) =>
    tax.type === 'percent' ? mulDivRound(subtotal, tax.value, BASIS_POINTS) : tax.value,
  );
}

/** Discount on a purchase `subtotal`: a percent (basis points) of it or a fixed amount, at most the subtotal. */
function purchaseDiscountAmount(subtotal, discount) {
  if (!discount) {
    return 0;
  }
  const amount =
    discount.type === 'percent' ? mulDivRound(subtotal, discount.value, BASIS_POINTS) : discount.value;
  return Math.min(amount, subtotal);
}

/** Splits `total` in proportion to `weights` (equally when all are 0); the shares add up to `total`. */
function splitByWeight(total, weights) {
  const used = weights.some((weight) => weight > 0) ? weights : weights.map(() => 1);
  const sum = used.reduce((a, b) => a + b, 0);
  let cumulative = 0;
  let allocated = 0;
  return used.map((weight) => {
    cumulative += weight;
    const upTo = mulDivRound(cumulative, total, sum);
    const share = upTo - allocated;
    allocated = upTo;
    return share;
  });
}

/**
 * Cost per price unit when `quantity` bought at `unitCost`, plus `taxAmount` and less
 * `discountAmount`, becomes `stockedQuantity`. Never below 0.
 */
function landedUnitCost({ quantity, unitCost, taxAmount, discountAmount = 0, unitType, stockedQuantity }) {
  const total =
    quantity * toCostUnits(unitCost) +
    (taxAmount - discountAmount) * PRICE_UNIT_SIZE[unitType] * COST_SCALE;
  return fromCostUnits(mulDivRound(Math.max(total, 0), 1, stockedQuantity));
}

/** Weighted average cost of the stock on hand and the added stock, rounded half up. */
function weightedAverageCost({ onHand, avgCost, quantity, unitCost }) {
  // Stock below zero was already sold at the old cost, so only stock on hand is averaged.
  const held = Math.max(onHand, 0);
  const total = held + quantity;
  const average = toCostUnits(avgCost);
  const incoming = toCostUnits(unitCost);
  return fromCostUnits(
    incoming >= average
      ? average + mulDivRound(quantity, incoming - average, total)
      : incoming + mulDivRound(held, average - incoming, total),
  );
}

module.exports = {
  PRICE_UNIT_SIZE,
  lineTotal,
  unitPrice,
  roundToCash,
  mulDivRound,
  weightedAverageCost,
  COST_SCALE,
  toCostUnits,
  fromCostUnits,
  costPerPriceUnit,
  BASIS_POINTS,
  purchaseTaxAmounts,
  purchaseDiscountAmount,
  splitByWeight,
  landedUnitCost,
};
