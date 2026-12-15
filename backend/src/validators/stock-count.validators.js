const { z } = require('zod');
const { LOCATIONS } = require('../models/Stock');
const { COUNT_STATUSES } = require('../models/StockCount');
const { objectId, paginationQuery } = require('./common.validators');

const MAX_QUANTITY = 1_000_000;
const MAX_LINES_PER_SAVE = 500;

const location = z.enum(LOCATIONS, { error: `Location must be one of: ${LOCATIONS.join(', ')}` });

const listCountsQuery = paginationQuery
  .extend({ status: z.enum(COUNT_STATUSES).optional(), location: location.optional() })
  .strict();

const countIdParams = z.object({ countId: objectId('count id') });

const createCountBody = z
  .object({
    clientRequestId: z.uuid('Invalid request id'),
    location,
    categoryId: objectId('category id').optional(),
    note: z.string().trim().max(500, 'Note is too long').optional(),
  })
  .strict();

// `countedQuantity: null` clears a line back to "not counted".
const countLine = z
  .object({
    productId: objectId('product id').toLowerCase(),
    countedQuantity: z
      .int('Quantity must be a whole number')
      .min(0, 'Counted quantity cannot be negative')
      .max(MAX_QUANTITY, 'Quantity is too large')
      .nullable(),
  })
  .strict();

const updateCountLinesBody = z
  .object({
    items: z
      .array(countLine, { error: 'Items are required' })
      .min(1, 'Send at least one line')
      .max(MAX_LINES_PER_SAVE, `At most ${MAX_LINES_PER_SAVE} lines per save`),
  })
  .strict();

module.exports = { listCountsQuery, countIdParams, createCountBody, updateCountLinesBody };
