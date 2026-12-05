import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

const salePath = (saleId) => `/sales/${encodeURIComponent(saleId)}`;

/** Sales. Every role sells and reads them (cashiers their own); void and returns are manager+. */
export const saleService = {
  list: ({ page, limit, dateFrom, dateTo, cashierId, status, search } = {}, { signal } = {}) =>
    apiRequest(
      `/sales${toQueryString({ page, limit, dateFrom, dateTo, cashierId, status, search })}`,
      { signal },
    ),

  get: (saleId, { signal } = {}) => apiRequest(salePath(saleId), { signal }),

  /** `items` are `{ productId, unitId, count }` or `{ productId, quantity }`. */
  create: ({ clientRequestId, items, discount, cashReceived, expectedTotal }) =>
    apiRequest('/sales', {
      method: 'POST',
      body: { clientRequestId, items, discount, cashReceived, expectedTotal },
    }),

  void: (saleId, reason) =>
    apiRequest(`${salePath(saleId)}/void`, { method: 'POST', body: { reason } }),

  /** `items` are `{ lineId, quantity, restock }`. */
  createReturn: (saleId, { items, reason }) =>
    apiRequest(`${salePath(saleId)}/returns`, { method: 'POST', body: { items, reason } }),
};
