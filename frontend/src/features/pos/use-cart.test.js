import { act, renderHook } from '@testing-library/react';
import { lineTotal } from '@/lib/pricing';
import {
  MAX_CART_LINES,
  itemDiscountError,
  priceCart,
  toSaleItems,
  useCart,
} from './use-cart';

const daal = {
  id: 'daal',
  name: 'Daal',
  unitType: 'weight',
  salePrice: 33_333,
  units: [{ id: 'daal-500', label: '500 g', quantity: 500, barcode: '2000000000015', price: 16_667 }],
};
const eggs = { id: 'eggs', name: 'Eggs', unitType: 'piece', salePrice: 2_500, units: [] };

describe('useCart', () => {
  it('merges the same unit and extra pieces, but keeps weighed lines apart', () => {
    const { result } = renderHook(() => useCart());

    act(() => result.current.addUnit(daal, daal.units[0]));
    act(() => result.current.addUnit(daal, daal.units[0]));
    act(() => result.current.addQuantity(daal, 1_500));
    act(() => result.current.addQuantity(daal, 750));
    act(() => result.current.addQuantity(eggs, 1));
    act(() => result.current.addQuantity(eggs, 1));

    expect(toSaleItems(result.current.lines)).toEqual([
      { productId: 'daal', unitId: 'daal-500', count: 2 },
      { productId: 'daal', quantity: 1_500 },
      { productId: 'daal', quantity: 750 },
      { productId: 'eggs', quantity: 2 },
    ]);
  });

  it('changes counts, removes lines and renews the request id only on clear', () => {
    const { result } = renderHook(() => useCart());
    const firstRequestId = result.current.requestId;

    act(() => result.current.addUnit(daal, daal.units[0]));
    act(() => result.current.addQuantity(eggs, 1));
    const [unitLine, eggLine] = result.current.lines;
    act(() => result.current.setCount(unitLine.id, 3));
    act(() => result.current.setCount(eggLine.id, 12));
    expect(toSaleItems(result.current.lines)).toEqual([
      { productId: 'daal', unitId: 'daal-500', count: 3 },
      { productId: 'eggs', quantity: 12 },
    ]);

    act(() => result.current.remove(unitLine.id));
    expect(result.current.lines).toHaveLength(1);
    expect(result.current.requestId).toBe(firstRequestId);

    act(() => result.current.clear());
    expect(result.current.lines).toEqual([]);
    expect(result.current.requestId).not.toBe(firstRequestId);
  });

  it('loads a held bill with its own request id and keeps line ids unique', () => {
    const { result } = renderHook(() => useCart());
    const held = { lines: [{ id: 4, productId: 'eggs', unitType: 'piece', quantity: 6 }], requestId: 'held' };

    act(() => result.current.load(held));
    act(() => result.current.addUnit(daal, daal.units[0]));

    expect(result.current.requestId).toBe('held');
    expect(result.current.lines.map((line) => line.id)).toEqual([4, 5]);
  });

  it('refuses a new line when the cart is full, but still merges', () => {
    const { result } = renderHook(() => useCart());
    act(() => {
      result.current.addQuantity(eggs, 1);
      for (let index = 1; index < MAX_CART_LINES; index += 1) {
        result.current.addQuantity(daal, 100);
      }
    });

    const added = {};
    act(() => {
      added.unit = result.current.addUnit(daal, daal.units[0]);
      added.eggs = result.current.addQuantity(eggs, 1);
    });

    expect(added).toEqual({ unit: false, eggs: true });
    expect(result.current.lines).toHaveLength(MAX_CART_LINES);
    expect(result.current.lines[0].quantity).toBe(2);
  });
});

describe('priceCart', () => {
  it('prices unit lines from the unit price and quantity lines from the rate', () => {
    const lines = [
      { id: 1, productId: 'daal', unitType: 'weight', unitId: 'daal-500', count: 2 },
      { id: 2, productId: 'daal', unitType: 'weight', quantity: 755 },
      { id: 3, productId: 'gone', unitType: 'piece', quantity: 1, name: 'Old soap' },
    ];

    const { lines: priced, subtotal } = priceCart(lines, new Map([['daal', daal]]));

    expect(priced.map((line) => line.lineTotal)).toEqual([33_334, lineTotal(755, 33_333, 'weight'), 0]);
    expect(priced[2].available).toBe(false);
    expect(subtotal).toBe(33_334 + 25_166);
  });
});

describe('item discount', () => {
  it('takes the discount off its line, keeps the gross total and sends it with the line', () => {
    const { result } = renderHook(() => useCart());
    act(() => result.current.addQuantity(eggs, 12));
    act(() => result.current.addQuantity(daal, 1_000));
    act(() => result.current.setDiscount(result.current.lines[0].id, 1_000));

    const { lines, subtotal } = priceCart(result.current.lines, new Map([[eggs.id, eggs], [daal.id, daal]]));

    expect(lines[0]).toMatchObject({ grossTotal: 30_000, discount: 1_000, lineTotal: 29_000 });
    expect(lines[1]).toMatchObject({ discount: 0, lineTotal: 33_333 });
    expect(subtotal).toBe(62_333);
    expect(toSaleItems(result.current.lines)).toEqual([
      { productId: 'eggs', quantity: 12, discount: 1_000 },
      { productId: 'daal', quantity: 1_000 },
    ]);

    act(() => result.current.setDiscount(result.current.lines[0].id, 0));
    expect(toSaleItems(result.current.lines)[0]).toEqual({ productId: 'eggs', quantity: 12 });
  });

  it.each([
    [{ discount: 0, grossTotal: 100, isCashier: true, maxPercent: 0 }, null],
    [{ discount: 5, grossTotal: 100, isCashier: true, maxPercent: 5 }, null],
    [{ discount: 6, grossTotal: 100, isCashier: true, maxPercent: 5 }, /at most 5%/],
    [{ discount: 1, grossTotal: 100, isCashier: true, maxPercent: 0 }, /Cashiers cannot give a discount/],
    [{ discount: 100, grossTotal: 100, isCashier: false, maxPercent: 0 }, null],
    [{ discount: 101, grossTotal: 100, isCashier: false, maxPercent: 0 }, /more than the price/],
    [{ discount: 21, grossTotal: 100, cost: 80, isCashier: false, maxPercent: 0 }, /below its cost/],
    [{ discount: 20, grossTotal: 100, cost: 80, isCashier: false, maxPercent: 0 }, null],
    [{ discount: 50, grossTotal: 100, cost: 0, isCashier: false, maxPercent: 0 }, null],
  ])('checks %o', (input, expected) => {
    const error = itemDiscountError({ ...input, currencyLabel: 'Rs' });
    if (expected === null) {
      expect(error).toBeNull();
    } else {
      expect(error).toMatch(expected);
    }
  });
});
