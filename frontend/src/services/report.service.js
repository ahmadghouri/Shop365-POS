import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

/** Reports. Dates are `YYYY-MM-DD` in the shop timezone; the backend defaults to today. */
export const reportService = {
  salesSummary: ({ dateFrom, dateTo, cashierId } = {}, { signal } = {}) =>
    apiRequest(`/reports/sales-summary${toQueryString({ dateFrom, dateTo, cashierId })}`, {
      signal,
    }),

  topProducts: ({ dateFrom, dateTo, limit } = {}, { signal } = {}) =>
    apiRequest(`/reports/top-products${toQueryString({ dateFrom, dateTo, limit })}`, { signal }),

  stockValue: ({ signal } = {}) => apiRequest('/reports/stock-value', { signal }),

  supplierPayables: ({ signal } = {}) => apiRequest('/reports/supplier-payables', { signal }),
};
