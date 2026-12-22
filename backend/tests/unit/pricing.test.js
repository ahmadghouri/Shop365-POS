const {
  PRICE_UNIT_SIZE,
  lineTotal,
  unitPrice,
  roundToCash,
  weightedAverageCost,
  mulDivRound,
  purchaseDiscountAmount,
  purchaseTaxAmounts,
  splitByWeight,
  landedUnitCost,
  costPerPriceUnit,
} = require('../../src/lib/pricing');

// Same fixture table as frontend/src/lib/pricing.test.js.
const LINE_TOTAL_CASES = [
  [250, 50_000, 'weight', 12_500],
  [1_500, 50_000, 'weight', 75_000],
  [500, 1, 'weight', 1],
  [499, 1, 'weight', 0],
  [333, 1_500, 'weight', 500],
  [333, 1_499, 'weight', 499],
  [1, 499, 'weight', 0],
  [1_000_000, 10_000_000, 'weight', 10_000_000_000],
  [750, 32_000, 'volume', 24_000],
  [1, 1_500, 'volume', 2],
  [3, 5_000, 'piece', 15_000],
  [0, 5_000, 'piece', 0],
  // Unit costs keep 2 decimals of a paisa; the amount rounds to whole paisa.
  [3, 4_444.3, 'piece', 13_333],
  [500, 4_444.35, 'weight', 2_222],
  [1_000, 4_444.35, 'weight', 4_444],
];

const UNIT_PRICE_CASES = [
  [{ quantity: 250, priceOverride: null }, { salePrice: 50_000, unitType: 'weight' }, 12_500],
  [{ quantity: 250 }, { salePrice: 50_000, unitType: 'weight' }, 12_500],
  [{ quantity: 250, priceOverride: 10_000 }, { salePrice: 50_000, unitType: 'weight' }, 10_000],
  [{ quantity: 250, priceOverride: 0 }, { salePrice: 50_000, unitType: 'weight' }, 0],
  [{ quantity: 8, priceOverride: null }, { salePrice: 5_000, unitType: 'piece' }, 40_000],
  [{ quantity: 333, priceOverride: null }, { salePrice: 1_500, unitType: 'volume' }, 500],
];

const ROUND_TO_CASH_CASES = [
  [12_350, 12_400, 50],
  [12_349, 12_300, -49],
  [12_300, 12_300, 0],
  [99, 100, 1],
  [50, 100, 50],
  [49, 0, -49],
  [0, 0, 0],
];

const MUL_DIV_ROUND_CASES = [
  [7, 1, 2, 4],
  [5, 1, 2, 3],
  [1, 1, 3, 0],
  [2, 1, 3, 1],
  [12_345, 37, 100, 4_568],
  [10_000_000_000, 1_000_000, 3, 3_333_333_333_333_333],
  [4_503_599_627_370_497, 3, 2, 6_755_399_441_055_746],
  [Number.MAX_SAFE_INTEGER, 1_000, 1_000, Number.MAX_SAFE_INTEGER],
];

const PERCENT_20 = { type: 'percent', value: 2000 };
const FIXED_500 = { type: 'fixed', value: 50_000 };

const PURCHASE_TAX_CASES = [
  [2_000_000, [PERCENT_20], [400_000]],
  [299_999, [PERCENT_20, FIXED_500], [60_000, 50_000]],
  [0, [{ type: 'percent', value: 1750 }, FIXED_500], [0, 50_000]],
  [1_000, [{ type: 'percent', value: 10_000 }], [1_000]],
];

const SPLIT_BY_WEIGHT_CASES = [
  [110_000, [200_000, 99_999], [73_334, 36_666]],
  [100, [0, 0, 0], [33, 34, 33]],
  [0, [5, 5], [0, 0]],
  [7, [], []],
];

const LANDED_UNIT_COST_CASES = [
  [{ quantity: 50_000, unitCost: 40_000, taxAmount: 400_000, unitType: 'weight', stockedQuantity: 50_000 }, 48_000],
  [{ quantity: 5000, unitCost: 40_000, taxAmount: 73_334, unitType: 'weight', stockedQuantity: 4800 }, 56_944.58],
  [{ quantity: 3, unitCost: 33_333, taxAmount: 36_666, unitType: 'piece', stockedQuantity: 3 }, 45_555],
  [{ quantity: 1000, unitCost: 42_000, taxAmount: 0, unitType: 'volume', stockedQuantity: 1000 }, 42_000],
];

describe('pricing', () => {
  it('prices weight and volume per 1000 base units and pieces per unit', () => {
    expect(PRICE_UNIT_SIZE).toEqual({ weight: 1000, volume: 1000, piece: 1 });
  });

  it.each(LINE_TOTAL_CASES)('lineTotal(%p, %p, %p) is %p', (quantity, price, unitType, expected) => {
    expect(lineTotal(quantity, price, unitType)).toBe(expected);
  });

  it('rejects an unknown unit type', () => {
    expect(() => lineTotal(1, 100, 'box')).toThrow(RangeError);
    expect(() => lineTotal(1, 100, 'toString')).toThrow(RangeError);
  });

  it.each(UNIT_PRICE_CASES)('unitPrice(%p, %p) is %p', (unit, product, expected) => {
    expect(unitPrice(unit, product)).toBe(expected);
  });

  it.each(ROUND_TO_CASH_CASES)('roundToCash(%p) is %p with roundOff %p', (net, total, roundOff) => {
    expect(roundToCash(net)).toEqual({ total, roundOff });
  });

  it.each(MUL_DIV_ROUND_CASES)('mulDivRound(%p, %p, %p) is %p', (a, b, c, expected) => {
    expect(mulDivRound(a, b, c)).toBe(expected);
  });

  it.each([
    [-1, 1, 1],
    [1, -1, 1],
    [1, 1, 0],
    [1.5, 1, 1],
  ])('mulDivRound(%p, %p, %p) rejects invalid input', (a, b, c) => {
    expect(() => mulDivRound(a, b, c)).toThrow(RangeError);
  });

  it.each([
    // Equal costs stay put; a dearer or cheaper delivery moves the average by its share.
    [{ onHand: 1000, avgCost: 40000, quantity: 1000, unitCost: 40000 }, 40000],
    [{ onHand: 1000, avgCost: 40000, quantity: 1000, unitCost: 50000 }, 45000],
    [{ onHand: 3000, avgCost: 50000, quantity: 1000, unitCost: 40000 }, 47500],
    [{ onHand: 0, avgCost: 0, quantity: 500, unitCost: 41000 }, 41000],
    // 2 * 100 + 1 * 101 = 301 over 3 pieces: 100.333 keeps a hundredth of a paisa, 100.33.
    [{ onHand: 2, avgCost: 100, quantity: 1, unitCost: 101 }, 100.33],
    // 1 * 100 + 1 * 101 = 201 over 2 pieces: 100.5 stays 100.5.
    [{ onHand: 1, avgCost: 100, quantity: 1, unitCost: 101 }, 100.5],
    // 1 * 100 + 2 * 101 = 302 over 3 pieces: 100.6667 rounds half up to 100.67.
    [{ onHand: 1, avgCost: 100, quantity: 2, unitCost: 101 }, 100.67],
    // Stock below zero is already sold: only the new stock counts, even when the sum is 0.
    [{ onHand: -3, avgCost: 100, quantity: 50, unitCost: 200 }, 200],
    [{ onHand: -50, avgCost: 100, quantity: 50, unitCost: 80 }, 80],
  ])('weightedAverageCost(%o) is %p', (stock, expected) => {
    expect(weightedAverageCost(stock)).toBe(expected);
  });

  it.each(PURCHASE_TAX_CASES)('purchaseTaxAmounts(%p, %o) is %p', (subtotal, taxes, expected) => {
    expect(purchaseTaxAmounts(subtotal, taxes)).toEqual(expected);
  });

  it.each(SPLIT_BY_WEIGHT_CASES)('splitByWeight(%p, %p) is %p', (total, weights, expected) => {
    expect(splitByWeight(total, weights)).toEqual(expected);
  });

  it.each(LANDED_UNIT_COST_CASES)('landedUnitCost(%o) is %p', (line, expected) => {
    expect(landedUnitCost(line)).toBe(expected);
  });

  it.each([
    [10_000, null, 0],
    [10_000, { type: 'percent', value: 1000 }, 1000],
    [9_999, { type: 'percent', value: 1250 }, 1250],
    [10_000, { type: 'fixed', value: 2500 }, 2500],
    [10_000, { type: 'fixed', value: 20_000 }, 10_000],
  ])('purchaseDiscountAmount(%p, %o) is %p', (subtotal, discount, expected) => {
    expect(purchaseDiscountAmount(subtotal, discount)).toBe(expected);
  });

  it('landedUnitCost takes the discount off and never goes below 0', () => {
    const line = { quantity: 5000, unitCost: 40_000, taxAmount: 0, unitType: 'weight', stockedQuantity: 5000 };
    expect(landedUnitCost({ ...line, discountAmount: 6_667 })).toBe(38_666.6);
    expect(landedUnitCost({ ...line, discountAmount: 300_000 })).toBe(0);
  });

  it('keeps unit costs to a hundredth of a paisa (4 decimals of a rupee)', () => {
    // 9 pcs for Rs 400: Rs 44.4444 each.
    expect(costPerPriceUnit(40_000, 9, 'piece')).toBe(4_444.44);
    expect(costPerPriceUnit(10_000, 750, 'weight')).toBe(13_333.33);
    const line = { quantity: 3, unitCost: 4_444.3, taxAmount: 0, unitType: 'piece', stockedQuantity: 3 };
    expect(landedUnitCost(line)).toBe(4_444.3);
    expect(landedUnitCost({ ...line, taxAmount: 100 })).toBe(4_477.63);
    expect(weightedAverageCost({ onHand: 3, avgCost: 4_444.3, quantity: 1, unitCost: 5_000 })).toBe(
      4_583.23,
    );
    expect(weightedAverageCost({ onHand: 0, avgCost: 0, quantity: 5, unitCost: 4_444.3 })).toBe(4_444.3);
  });
});
