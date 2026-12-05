const { z } = require('zod');
const { objectId } = require('./common.validators');
const { dateRange, dateOrder } = require('./sale.validators');

const salesSummaryQuery = z
  .object({ ...dateRange, cashierId: objectId('cashier id').optional() })
  .strict()
  .refine(...dateOrder);

const topProductsQuery = z
  .object({ ...dateRange, limit: z.coerce.number().int().min(1).max(50).default(10) })
  .strict()
  .refine(...dateOrder);

module.exports = { salesSummaryQuery, topProductsQuery };
