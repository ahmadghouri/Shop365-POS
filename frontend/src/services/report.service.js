import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

/** Reports. Dates are `YYYY-MM-DD` in the shop timezone; the backend defaults to today. */
export const reportService = {
  salesSummary: ({ dateFrom, dateTo, cashierId } = {}, { signal } = {}) =>
    apiRequest(`/reports/sales-summary${toQueryString({ dateFrom, dateTo, cashierId })}`, {
      signal,
    }),

  /** Every day of the range (this month by default): `{ dateFrom, dateTo, days, hours, totals }`. */
  salesByDay: ({ dateFrom, dateTo } = {}, { signal } = {}) =>
    apiRequest(`/reports/sales-by-day${toQueryString({ dateFrom, dateTo })}`, { signal }),

  /** Every month of `year` (the last 12 months by default): `{ dateFrom, dateTo, months, totals }`. */
  salesByMonth: ({ year } = {}, { signal } = {}) =>
    apiRequest(`/reports/sales-by-month${toQueryString({ year })}`, { signal }),

  /** Best sellers; `sort` is `revenue` (default) or `quantity`. */
  topProducts: ({ dateFrom, dateTo, limit, sort } = {}, { signal } = {}) =>
    apiRequest(`/reports/top-products${toQueryString({ dateFrom, dateTo, limit, sort })}`, {
      signal,
    }),

  /** Receiving shortage (kaat) per product and supplier: `{ total, products, suppliers }`. */
  kaat: ({ dateFrom, dateTo } = {}, { signal } = {}) =>
    apiRequest(`/reports/kaat${toQueryString({ dateFrom, dateTo })}`, { signal }),

  stockValue: ({ signal } = {}) => apiRequest('/reports/stock-value', { signal }),

  supplierPayables: ({ signal } = {}) => apiRequest('/reports/supplier-payables', { signal }),

  /** Revenue, cost, gross profit and margin: `{ totals, products, categories }`. */
  profit: ({ dateFrom, dateTo } = {}, { signal } = {}) =>
    apiRequest(`/reports/profit${toQueryString({ dateFrom, dateTo })}`, { signal }),

  /** Products with stock and no sales in the last `days` days: `{ days, total, products }`. */
  deadStock: ({ days } = {}, { signal } = {}) =>
    apiRequest(`/reports/dead-stock${toQueryString({ days })}`, { signal }),

  /** Suggested order quantities for `days` days of sales: `{ days, salesDays, products }`. */
  reorder: ({ days } = {}, { signal } = {}) =>
    apiRequest(`/reports/reorder${toQueryString({ days })}`, { signal }),

  /** Cost, price and margin per active product: `{ lowMarginPercent, products }`. */
  margins: ({ search, categoryId } = {}, { signal } = {}) =>
    apiRequest(`/reports/margins${toQueryString({ search, categoryId })}`, { signal }),
};
