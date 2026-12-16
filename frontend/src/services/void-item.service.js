import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

/** Items taken off bills at the till before payment. */
export const voidItemService = {
  /** Records up to 200 voids; a resent `clientId` is not recorded twice. `{ recorded }`. */
  record: (items) => apiRequest('/void-items', { method: 'POST', body: { items } }),

  /** `{ voidItems, byCashier, pagination }` for the chosen days (today by default). */
  list: ({ page, limit, dateFrom, dateTo, cashierId } = {}, { signal } = {}) =>
    apiRequest(`/void-items${toQueryString({ page, limit, dateFrom, dateTo, cashierId })}`, {
      signal,
    }),
};
