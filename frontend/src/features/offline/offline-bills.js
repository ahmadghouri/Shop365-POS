import { toSaleItems } from '@/features/pos/use-cart';
import { roundToCash } from '@/lib/pricing';

/** Priced cart lines as offline `items`: each keeps the price the till charged (of one unit, or the rate). */
function toOfflineItems(lines) {
  return toSaleItems(lines).map((item, index) => ({ ...item, unitPrice: lines[index].unitPrice }));
}

/** Shop stock moved by priced cart lines: product id → base units, times `sign`. */
export function shopStockChanges(lines, sign) {
  const changes = new Map();
  for (const line of lines) {
    changes.set(line.productId, (changes.get(line.productId) ?? 0) + sign * line.quantity);
  }
  return changes;
}

const queueItem = ({ id, kind, body, user, createdAt }) => ({
  id,
  kind,
  body,
  user: { id: user.id, name: user.name },
  createdAt,
  status: 'pending',
  error: null,
});

/**
 * A cash sale made offline, for `POST /api/sales/offline`. `lines` and `subtotal` come from
 * `priceCart` on the till's catalog. `receipt` is the sale as the Receipt shows it, numbered `offlineNo`.
 */
export function createOfflineSale({ requestId, offlineNo, lines, subtotal, discount, cashReceived, user }) {
  const soldAt = new Date().toISOString();
  const { total, roundOff } = roundToCash(subtotal - discount);
  const body = {
    clientRequestId: requestId,
    offlineNo,
    soldAt,
    items: toOfflineItems(lines),
    discount,
    cashReceived,
    expectedTotal: total,
  };
  return {
    ...queueItem({ id: requestId, kind: 'sale', body, user, createdAt: soldAt }),
    receipt: {
      invoiceNo: null,
      offlineNo,
      createdAt: soldAt,
      cashier: { id: user.id, name: user.name },
      customer: null,
      status: 'completed',
      items: lines.map((line) => ({
        id: line.id,
        name: line.product.name,
        unitType: line.product.unitType,
        unitId: line.unitId ?? null,
        unitLabel: line.unit?.label ?? null,
        count: line.count ?? null,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        regularPrice: line.regularPrice ?? null,
        discount: line.discount ?? 0,
        lineTotal: line.lineTotal,
      })),
      subtotal,
      discount,
      roundOff,
      total,
      creditAmount: 0,
      paymentMethod: 'cash',
      cashReceived,
      change: cashReceived - total,
    },
  };
}

/** A refund without a receipt made offline, for `POST /api/sales/returns/offline`. */
export function createOfflineReturn({ requestId, lines, subtotal, reason, user }) {
  const returnedAt = new Date().toISOString();
  return queueItem({
    id: requestId,
    kind: 'return',
    user,
    createdAt: returnedAt,
    body: {
      clientRequestId: requestId,
      returnedAt,
      items: toOfflineItems(lines),
      expectedTotal: roundToCash(subtotal).total,
      reason: reason || undefined,
    },
  });
}
