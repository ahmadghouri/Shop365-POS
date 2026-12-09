const { z } = require('zod');
const { dateRange, dateOrder } = require('./sale.validators');

const financeSummaryQuery = z
  .object({ ...dateRange })
  .strict()
  .refine(...dateOrder);

module.exports = { financeSummaryQuery };
