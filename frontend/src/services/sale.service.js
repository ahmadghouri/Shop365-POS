import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

const salePath = (saleId) => `/sales/${encodeURIComponent(saleId)}`;

/** Sales. Every role sells and reads them (cashiers their own); void and returns are manager+. */
export const saleService = {
  list: (
    { page, limit, dateFrom, dateTo, cashierId, status, paymentMethod, search } = {},
    { signal } = {},
  ) =>
    apiRequest(
      `/sales${toQueryString({ page, limit, dateFrom, dateTo, cashierId, status, paymentMethod, search })}`,
      { signal },
    ),

  get: (saleId, { signal } = {}) => apiRequest(salePath(saleId), { signal }),

  /**
   * `items` are `{ productId, unitId, count }` or `{ productId, quantity }`. `customerId` and
   * `creditAmount` (khata) are left out for a walk-in sale. A non-cash sale sends `paymentMethod`
   * (and an optional `paymentReference`) instead of `cashReceived`.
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
      },
    }),

  void: (saleId, reason) =>
    apiRequest(`${salePath(saleId)}/void`, { method: 'POST', body: { reason } }),

  /** `items` are `{ lineId, quantity, restock }`. */
  createReturn: (saleId, { items, reason }) =>
    apiRequest(`${salePath(saleId)}/returns`, { method: 'POST', body: { items, reason } }),
};
