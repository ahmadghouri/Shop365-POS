import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

/** Reports. Dates are `YYYY-MM-DD` in the shop timezone; the backend defaults to today. */
export const reportService = {
  salesSummary: ({ dateFrom, dateTo, cashierId } = {}, { signal } = {}) =>
    apiRequest(`/reports/sales-summary${toQueryString({ dateFrom, dateTo, cashierId })}`, {
      signal,
    }),

  /** The till's X-Report: departments, totals, payments, khata, drawer cash and void items. */
  xReport: ({ dateFrom, dateTo } = {}, { signal } = {}) =>
    apiRequest(`/reports/x-report${toQueryString({ dateFrom, dateTo })}`, { signal }),

  /** Every day of the range (this month by default): `{ dateFrom, dateTo, days, hours, totals }`. */
  salesByDay: ({ dateFrom, dateTo } = {}, { signal } = {}) =>
    apiRequest(`/reports/sales-by-day${toQueryString({ dateFrom, dateTo })}`, { signal }),

  /** Every month of `year` (the last 12 months by default): `{ dateFrom, dateTo, months, totals }`. */
  salesByMonth: ({ year } = {}, { signal } = {}) =>
    apiRequest(`/reports/sales-by-month${toQueryString({ year })}`, { signal }),

  /** Best sellers; `sort` is `revenue` (default) or `quantity`. */
  topProducts: ({ dateFrom, dateTo, limit, sort, channel } = {}, { signal } = {}) =>
    apiRequest(`/reports/top-products${toQueryString({ dateFrom, dateTo, limit, sort, channel })}`, {
      signal,
    }),

  /** Delivery charged on sales: `{ totals, charges, pagination }`. */
  deliveryCharges: ({ page, dateFrom, dateTo, source } = {}, { signal } = {}) =>
    apiRequest(`/reports/delivery-charges${toQueryString({ page, dateFrom, dateTo, source })}`, {
      signal,
    }),

  /** Receiving shortage (kaat) per product and supplier: `{ total, products, suppliers }`. */
  kaat: ({ dateFrom, dateTo } = {}, { signal } = {}) =>
    apiRequest(`/reports/kaat${toQueryString({ dateFrom, dateTo })}`, { signal }),

  /** Approved write-offs at cost: `{ total, count, reasons, products, people }`. */
  stockLoss: ({ dateFrom, dateTo } = {}, { signal } = {}) =>
    apiRequest(`/reports/stock-loss${toQueryString({ dateFrom, dateTo })}`, { signal }),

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

  /** Stock value and sales per product: `{ summary, totals, products, pagination }`. */
  stockOverview: (
    { search, categoryId, location, stock, dateFrom, dateTo, sort, page, limit } = {},
    { signal } = {},
  ) =>
    apiRequest(
      `/reports/stock-overview${toQueryString({ search, categoryId, location, stock, dateFrom, dateTo, sort, page, limit })}`,
      { signal },
    ),

  /** One product's stock, the range's sales and purchases, and 12 months: `{ product, period, months }`. */
  productReport: (productId, { dateFrom, dateTo } = {}, { signal } = {}) =>
    apiRequest(
      `/reports/products/${encodeURIComponent(productId)}${toQueryString({ dateFrom, dateTo })}`,
      { signal },
    ),

  /** One product's sold lines, newest first: `{ sales, pagination }`. */
  productSales: (productId, { page } = {}, { signal } = {}) =>
    apiRequest(`/reports/products/${encodeURIComponent(productId)}/sales${toQueryString({ page })}`, {
      signal,
    }),

  /** One product's price and cost edits, newest first: `{ changes, pagination }`. */
  productPriceChanges: (productId, { page } = {}, { signal } = {}) =>
    apiRequest(
      `/reports/products/${encodeURIComponent(productId)}/price-changes${toQueryString({ page })}`,
      { signal },
    ),
};
