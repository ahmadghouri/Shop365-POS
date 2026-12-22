const { z } = require('zod');
const { SALE_CHANNELS } = require('../models/Sale');
const { LOCATIONS } = require('../models/Stock');
const { objectId, paginationQuery } = require('./common.validators');
const { dateRange, dateOrder } = require('./sale.validators');

// A CSV export asks for every row of the stock overview at once.
const MAX_OVERVIEW_ROWS = 5000;
// Where a delivery charge came from: the shop counter, or a Shop365 order by whose rider took it.
const DELIVERY_SOURCES = Object.freeze(['till', 'shopRider', 'shop365Rider']);

const salesSummaryQuery = z
  .object({
    ...dateRange,
    cashierId: objectId('cashier id').optional(),
    channel: z.enum(SALE_CHANNELS).optional(),
  })
  .strict()
  .refine(...dateOrder);

const topProductsQuery = z
  .object({
    ...dateRange,
    limit: z.coerce.number().int().min(1).max(50).default(10),
    sort: z.enum(['revenue', 'quantity']).default('revenue'),
    channel: z.enum(SALE_CHANNELS).optional(),
  })
  .strict()
  .refine(...dateOrder);

const kaatQuery = z.object(dateRange).strict().refine(...dateOrder);

const profitQuery = kaatQuery;

const xReportQuery = kaatQuery;

const stockLossQuery = kaatQuery;

const salesByDayQuery = kaatQuery;

const salesByMonthQuery = z
  .object({ year: z.coerce.number().int().min(2000).max(2100).optional() })
  .strict();

const days = (fallback, max) => z.coerce.number().int().min(1).max(max).default(fallback);

const deadStockQuery = z.object({ days: days(30, 365) }).strict();

const reorderQuery = z.object({ days: days(14, 90) }).strict();

const marginsQuery = z
  .object({
    search: z.string().trim().max(80).optional(),
    categoryId: objectId('category id').optional(),
  })
  .strict();

const stockOverviewQuery = paginationQuery
  .extend({
    ...dateRange,
    search: z.string().trim().max(80).optional(),
    categoryId: objectId('category id').optional(),
    location: z.enum(LOCATIONS).optional(),
    stock: z.enum(['in', 'low', 'out', 'minus', 'unsold', 'noCost', 'belowCost']).optional(),
    sort: z
      .enum([
        'value',
        'retail',
        'expectedProfit',
        'marginHigh',
        'marginLow',
        'revenue',
        'earned',
        'loss',
        'name',
      ])
      .default('value'),
    limit: z.coerce.number().int().min(1).max(MAX_OVERVIEW_ROWS).default(50),
  })
  .strict()
  .refine(...dateOrder);

const productReportQuery = kaatQuery;

const deliveryChargesQuery = paginationQuery
  .extend({ ...dateRange, source: z.enum(DELIVERY_SOURCES).optional() })
  .strict()
  .refine(...dateOrder);

const productHistoryQuery = paginationQuery.strict();

module.exports = {
  DELIVERY_SOURCES,
  deliveryChargesQuery,
  xReportQuery,
  salesSummaryQuery,
  salesByDayQuery,
  salesByMonthQuery,
  topProductsQuery,
  kaatQuery,
  stockLossQuery,
  profitQuery,
  deadStockQuery,
  reorderQuery,
  marginsQuery,
  stockOverviewQuery,
  productReportQuery,
  productHistoryQuery,
};
