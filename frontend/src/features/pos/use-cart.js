import { useReducer } from 'react';
import { formatMoney } from '@/lib/format';
import { lineTotal } from '@/lib/pricing';
import { createRequestId } from '@/lib/request-id';

/** The backend accepts at most this many lines per sale. */
export const MAX_CART_LINES = 200;

// `lastLineId` is the line the last scan or pick went to, for F10.
const createCart = () => ({
  lines: [],
  nextLineId: 1,
  lastLineId: null,
  requestId: createRequestId(),
});

/** Unit lines merge per unit, extra pieces join the piece line, weighed lines stay separate. */
function isSameLine(line, item) {
  if (line.productId !== item.productId) {
    return false;
  }
  if (item.unitId) {
    return line.unitId === item.unitId;
  }
  return !line.unitId && item.unitType === 'piece';
}

/** Unit lines count units; quantity lines count base units (g, ml, pcs). */
const amountKey = (line) => (line.unitId ? 'count' : 'quantity');

function cartReducer(state, action) {
  switch (action.type) {
    case 'add': {
      const existing = state.lines.find((line) => isSameLine(line, action.item));
      if (existing) {
        const key = amountKey(existing);
        return {
          ...state,
          lines: state.lines.map((line) =>
            line === existing ? { ...line, [key]: line[key] + action.item[key] } : line,
          ),
          lastLineId: existing.id,
        };
      }
      return {
        ...state,
        lines: [...state.lines, { id: state.nextLineId, ...action.item }],
        nextLineId: state.nextLineId + 1,
        lastLineId: state.nextLineId,
      };
    }
    case 'setCount':
      return {
        ...state,
        lines: state.lines.map((line) =>
          line.id === action.lineId ? { ...line, [amountKey(line)]: action.count } : line,
        ),
      };
    case 'setDiscount':
      return {
        ...state,
        lines: state.lines.map((line) =>
          line.id === action.lineId ? { ...line, discount: action.discount } : line,
        ),
      };
    case 'remove':
      return { ...state, lines: state.lines.filter((line) => line.id !== action.lineId) };
    case 'clear':
      return { lines: [], nextLineId: 1, lastLineId: null, requestId: action.requestId };
    case 'load':
      return {
        lines: action.lines,
        nextLineId: Math.max(0, ...action.lines.map((line) => line.id)) + 1,
        lastLineId: action.lines.at(-1)?.id ?? null,
        requestId: action.requestId,
      };
    default:
      throw new Error(`Unknown cart action: ${action.type}`);
  }
}

/** A line counted in packs or pieces has a count box; a loose weight or volume does not. */
export const hasCount = (line) =>
  line.available && (Boolean(line.unitId) || line.unitType === 'piece');

/**
 * Till cart. `requestId` is the sale's idempotency key: it survives failed attempts
 * (so a retry cannot sell twice) and is renewed only by `clear`.
 */
export function useCart() {
  const [cart, dispatch] = useReducer(cartReducer, undefined, createCart);

  /** Returns false when the item needs a new line and the cart is full. */
  function add(item) {
    const fits =
      cart.lines.length < MAX_CART_LINES || cart.lines.some((line) => isSameLine(line, item));
    if (fits) {
      dispatch({ type: 'add', item });
    }
    return fits;
  }

  return {
    lines: cart.lines,
    lastLineId: cart.lastLineId,
    requestId: cart.requestId,
    addUnit: (product, unit) =>
      add({ productId: product.id, unitType: product.unitType, unitId: unit.id, count: 1 }),
    addQuantity: (product, quantity) =>
      add({ productId: product.id, unitType: product.unitType, quantity }),
    setCount: (lineId, count) => dispatch({ type: 'setCount', lineId, count }),
    /** Rs off one line, in paisa; 0 takes it away. */
    setDiscount: (lineId, discount) => dispatch({ type: 'setDiscount', lineId, discount }),
    remove: (lineId) => dispatch({ type: 'remove', lineId }),
    clear: () => dispatch({ type: 'clear', requestId: createRequestId() }),
    // A held bill comes back with its own request id, so a sale it already made cannot repeat.
    load: ({ lines, requestId }) => dispatch({ type: 'load', lines, requestId }),
  };
}

/**
 * Takes the line's item `discount` off its total. `grossTotal` is the total before it; the
 * total never shows below 0 (a discount above the line is an error, see `itemDiscountError`).
 * `cost` is the line's cost at the average cost: undefined when the catalog has no cost
 * (no `tillCost` permission), 0 when it is not known yet.
 */
function withDiscount(line) {
  const discount = line.discount ?? 0;
  const { avgCost } = line.product;
  return {
    ...line,
    discount,
    grossTotal: line.lineTotal,
    lineTotal: Math.max(line.lineTotal - discount, 0),
    cost: avgCost === undefined ? undefined : lineTotal(line.quantity, avgCost, line.product.unitType),
  };
}

/**
 * Mirrors the backend check of an item discount; the backend still decides
 * (DISCOUNT_NOT_ALLOWED, DISCOUNT_BELOW_COST). Cashiers give at most `maxPercent` off each item;
 * managers up to its price. Nobody takes it below its `cost` (checked only when the till has it).
 */
export function itemDiscountError({ discount, grossTotal, cost, isCashier, maxPercent, currencyLabel }) {
  if (!discount) {
    return null;
  }
  if (discount > grossTotal) {
    return 'The discount is more than the price of this item.';
  }
  if (cost > 0 && grossTotal - discount < cost) {
    return 'This takes the item below its cost. Give less.';
  }
  if (isCashier && discount * 100 > grossTotal * maxPercent) {
    if (maxPercent === 0) {
      return 'Cashiers cannot give a discount. Ask a manager.';
    }
    const cap = formatMoney(Math.floor((grossTotal * maxPercent) / 100), currencyLabel);
    return `Cashiers can give at most ${maxPercent}% (${cap}) off this item. Ask a manager for more.`;
  }
  return null;
}

/**
 * Prices cart lines from the cached catalog with the same maths as the backend.
 * A line whose product or unit left the catalog has `available: false` and no price.
 * A unit priced below its regular (automatic) price is on offer and keeps that `regularPrice`.
 * Item discounts come off each line (`lineTotal`), so the subtotal is after them.
 */
export function priceCart(lines, productsById) {
  const priced = lines.map((line) => {
    const product = productsById.get(line.productId) ?? null;
    const unit = line.unitId ? product?.units.find((item) => item.id === line.unitId) : null;
    if (!product || (line.unitId && !unit)) {
      return { ...line, product, unit, available: false, lineTotal: 0 };
    }
    if (unit) {
      const regularPrice = lineTotal(unit.quantity, product.salePrice, product.unitType);
      return withDiscount({
        ...line,
        product,
        unit,
        available: true,
        quantity: unit.quantity * line.count,
        unitPrice: unit.price,
        ...(unit.price < regularPrice && { regularPrice }),
        lineTotal: unit.price * line.count,
      });
    }
    return withDiscount({
      ...line,
      product,
      unit: null,
      available: true,
      unitPrice: product.salePrice,
      lineTotal: lineTotal(line.quantity, product.salePrice, product.unitType),
    });
  });
  const subtotal = priced.reduce((sum, line) => sum + line.lineTotal, 0);
  return { lines: priced, subtotal };
}

/** The cost of priced lines: undefined when the till has no cost for any of them. */
export function cartCost(lines) {
  const costs = lines.filter((line) => line.available).map((line) => line.cost);
  if (costs.length === 0 || costs.includes(undefined)) {
    return undefined;
  }
  return costs.reduce((sum, cost) => sum + cost, 0);
}

/** The `items` of `POST /api/sales`, with each line's item discount when it has one. */
export function toSaleItems(lines) {
  return lines.map((line) => ({
    ...(line.unitId
      ? { productId: line.productId, unitId: line.unitId, count: line.count }
      : { productId: line.productId, quantity: line.quantity }),
    ...(line.discount > 0 && { discount: line.discount }),
  }));
}
