// Integer money maths. backend/src/lib/pricing.js must behave exactly the same.
// Money is in paisa; quantities are in base units (g, ml, pcs).
// Unit costs may carry 2 decimals of a paisa (4 decimals of a rupee); maths runs on them as
// whole hundredths of a paisa, and amounts round to whole paisa.

/** Base units per price unit: prices are per kg, per L or per piece. */
export const PRICE_UNIT_SIZE = Object.freeze({ weight: 1000, volume: 1000, piece: 1 });
const CASH_ROUNDING = 100;
// Percent purchase taxes are stored in basis points: 1750 is 17.5%.
const BASIS_POINTS = 10_000;
// Hundredths of a paisa per paisa: the precision of a unit cost.
const COST_SCALE = 100;
const toCostUnits = (cost) => Math.round(cost * COST_SCALE);
const fromCostUnits = (units) => units / COST_SCALE;

/** `a * b / c` rounded half up, exact for any integers (BigInt). Needs a, b >= 0 and c > 0. */
export function mulDivRound(a, b, c) {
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
export function lineTotal(quantity, price, unitType) {
  if (!Object.hasOwn(PRICE_UNIT_SIZE, unitType)) {
    throw new RangeError(`Unknown unit type: ${unitType}`);
  }
  return mulDivRound(quantity, toCostUnits(price), PRICE_UNIT_SIZE[unitType] * COST_SCALE);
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

/** Amount of each purchase tax on `subtotal`: a percent (basis points) of it, or a fixed amount. */
export function purchaseTaxAmounts(subtotal, taxes) {
  return taxes.map((tax) =>
    tax.type === 'percent' ? mulDivRound(subtotal, tax.value, BASIS_POINTS) : tax.value,
  );
}

/** Discount on a purchase `subtotal`: a percent (basis points) of it or a fixed amount, at most the subtotal. */
export function purchaseDiscountAmount(subtotal, discount) {
  if (!discount) {
    return 0;
  }
  const amount =
    discount.type === 'percent' ? mulDivRound(subtotal, discount.value, BASIS_POINTS) : discount.value;
  return Math.min(amount, subtotal);
}

/** Splits `total` in proportion to `weights` (equally when all are 0); the shares add up to `total`. */
export function splitByWeight(total, weights) {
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
export function landedUnitCost({ quantity, unitCost, taxAmount, discountAmount = 0, unitType, stockedQuantity }) {
  const total =
    quantity * toCostUnits(unitCost) +
    (taxAmount - discountAmount) * PRICE_UNIT_SIZE[unitType] * COST_SCALE;
  return fromCostUnits(mulDivRound(Math.max(total, 0), 1, stockedQuantity));
}
