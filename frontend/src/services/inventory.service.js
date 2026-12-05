import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

/** Stock ledger, adjustments, transfers and expiry batches (manager+). */
export const inventoryService = {
  listMovements: (
    { page, limit, productId, location, type, dateFrom, dateTo } = {},
    { signal } = {},
  ) =>
    apiRequest(
      `/inventory/movements${toQueryString({ page, limit, productId, location, type, dateFrom, dateTo })}`,
      { signal },
    ),

  adjust: (adjustment) =>
    apiRequest('/inventory/adjustments', { method: 'POST', body: adjustment }),

  listBatches: ({ page, limit, status, days, location } = {}, { signal } = {}) =>
    apiRequest(`/inventory/batches${toQueryString({ page, limit, status, days, location })}`, {
      signal,
    }),

  listTransfers: ({ page, limit, from, dateFrom, dateTo } = {}, { signal } = {}) =>
    apiRequest(`/inventory/transfers${toQueryString({ page, limit, from, dateFrom, dateTo })}`, {
      signal,
    }),

  createTransfer: (transfer) =>
    apiRequest('/inventory/transfers', { method: 'POST', body: transfer }),
};
