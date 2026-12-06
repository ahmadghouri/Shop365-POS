const { z } = require('zod');
const { objectId } = require('./common.validators');
const { dateRange, dateOrder } = require('./sale.validators');

const salesSummaryQuery = z
  .object({ ...dateRange, cashierId: objectId('cashier id').optional() })
  .strict()
  .refine(...dateOrder);

const topProductsQuery = z
  .object({
    ...dateRange,
    limit: z.coerce.number().int().min(1).max(50).default(10),
    sort: z.enum(['revenue', 'quantity']).default('revenue'),
  })
  .strict()
  .refine(...dateOrder);

const kaatQuery = z.object(dateRange).strict().refine(...dateOrder);

const profitQuery = kaatQuery;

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

module.exports = {
  salesSummaryQuery,
  salesByDayQuery,
  salesByMonthQuery,
  topProductsQuery,
  kaatQuery,
  profitQuery,
  deadStockQuery,
  reorderQuery,
  marginsQuery,
};
