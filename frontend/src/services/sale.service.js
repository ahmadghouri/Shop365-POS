import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

const salePath = (saleId) => `/sales/${encodeURIComponent(saleId)}`;

/** Sales. Every role sells and reads them (cashiers their own); void and returns are manager+. */
export const saleService = {
  list: (
    { page, limit, dateFrom, dateTo, cashierId, status, paymentMethod, channel, search } = {},
    { signal } = {},
  ) =>
    apiRequest(
      `/sales${toQueryString({ page, limit, dateFrom, dateTo, cashierId, status, paymentMethod, channel, search })}`,
      { signal },
    ),

  get: (saleId, { signal } = {}) => apiRequest(salePath(saleId), { signal }),

  /**
   * `items` are `{ productId, unitId, count }` or `{ productId, quantity }`. `customerId` and
   * `creditAmount` (khata) are left out for a walk-in sale. A non-cash sale sends `paymentMethod`
   * (and an optional `paymentReference`) instead of `cashReceived`. `allowShortStock` sells past
   * the shop stock, taking from the warehouse and then below zero when needed.
   */
  create: ({
    clientRequestId,
    items,
    discount,
    paymentMethod,
    paymentReference,
    cashReceived,
    expectedTotal,
    customerId,
    creditAmount,
    allowShortStock,
  }) =>
    apiRequest('/sales', {
      method: 'POST',
      body: {
        clientRequestId,
        items,
        discount,
        paymentMethod,
        paymentReference,
        cashReceived,
        expectedTotal,
        customerId,
        creditAmount,
        allowShortStock,
      },
    }),

  /**
   * A cash sale the till made offline: `{ clientRequestId, offlineNo, soldAt, items, discount,
   * cashReceived, expectedTotal }`, each item with the `unitPrice` the till charged.
   */
  createOffline: (body) => apiRequest('/sales/offline', { method: 'POST', body }),

  /** A return without a receipt made offline: `{ clientRequestId, returnedAt, items, expectedTotal, reason }`. */
  createOfflineReturn: (body) => apiRequest('/sales/returns/offline', { method: 'POST', body }),

  void: (saleId, reason) =>
    apiRequest(`${salePath(saleId)}/void`, { method: 'POST', body: { reason } }),

  /** A return without a receipt: `items` as in `create`, refunded in cash at today's prices. */
  createReturnWithoutReceipt: ({ clientRequestId, items, expectedTotal, reason }) =>
    apiRequest('/sales/returns', {
      method: 'POST',
      body: { clientRequestId, items, expectedTotal, reason },
    }),

  /** `items` are `{ lineId, quantity, restock }`. */
  createReturn: (saleId, { items, reason }) =>
    apiRequest(`${salePath(saleId)}/returns`, { method: 'POST', body: { items, reason } }),
};
