import { useReducer } from 'react';
import { lineTotal } from '@/lib/pricing';
import { createRequestId } from '@/lib/request-id';

/** The backend accepts at most this many lines per sale. */
export const MAX_CART_LINES = 200;

const createCart = () => ({ lines: [], nextLineId: 1, requestId: createRequestId() });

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
        };
      }
      return {
        ...state,
        lines: [...state.lines, { id: state.nextLineId, ...action.item }],
        nextLineId: state.nextLineId + 1,
      };
    }
    case 'setCount':
      return {
        ...state,
        lines: state.lines.map((line) =>
          line.id === action.lineId ? { ...line, [amountKey(line)]: action.count } : line,
        ),
      };
    case 'remove':
      return { ...state, lines: state.lines.filter((line) => line.id !== action.lineId) };
    case 'clear':
      return { lines: [], nextLineId: 1, requestId: action.requestId };
    case 'load':
      return {
        lines: action.lines,
        nextLineId: Math.max(0, ...action.lines.map((line) => line.id)) + 1,
        requestId: action.requestId,
      };
    default:
      throw new Error(`Unknown cart action: ${action.type}`);
  }
}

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
    requestId: cart.requestId,
    addUnit: (product, unit) =>
      add({ productId: product.id, unitType: product.unitType, unitId: unit.id, count: 1 }),
    addQuantity: (product, quantity) =>
      add({ productId: product.id, unitType: product.unitType, quantity }),
    setCount: (lineId, count) => dispatch({ type: 'setCount', lineId, count }),
    remove: (lineId) => dispatch({ type: 'remove', lineId }),
    clear: () => dispatch({ type: 'clear', requestId: createRequestId() }),
    // A held bill comes back with its own request id, so a sale it already made cannot repeat.
    load: ({ lines, requestId }) => dispatch({ type: 'load', lines, requestId }),
  };
}

/**
 * Prices cart lines from the cached catalog with the same maths as the backend.
 * A line whose product or unit left the catalog has `available: false` and no price.
 * A unit priced below its regular (automatic) price is on offer and keeps that `regularPrice`.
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
      return {
        ...line,
        product,
        unit,
        available: true,
        quantity: unit.quantity * line.count,
        unitPrice: unit.price,
        ...(unit.price < regularPrice && { regularPrice }),
        lineTotal: unit.price * line.count,
      };
    }
    return {
      ...line,
      product,
      unit: null,
      available: true,
      unitPrice: product.salePrice,
      lineTotal: lineTotal(line.quantity, product.salePrice, product.unitType),
    };
  });
  const subtotal = priced.reduce((sum, line) => sum + line.lineTotal, 0);
  return { lines: priced, subtotal };
}

/** The `items` of `POST /api/sales`. */
export function toSaleItems(lines) {
  return lines.map((line) =>
    line.unitId
      ? { productId: line.productId, unitId: line.unitId, count: line.count }
      : { productId: line.productId, quantity: line.quantity },
  );
}
