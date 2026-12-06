const { z } = require('zod');
const { LOCATIONS } = require('../models/Stock');
const { objectId, paginationQuery } = require('./common.validators');

const MAX_QUANTITY = 1_000_000;
const MAX_COST = 10_000_000;
const MAX_RETURN_ITEMS = 100;

const returnItem = z
  .object({
    productId: objectId('product id').toLowerCase(),
    quantity: z
      .int('Quantity must be a whole number')
      .min(1, 'Quantity must be at least 1')
      .max(MAX_QUANTITY, 'Quantity is too large'),
    // Paisa per kg, per L or per piece. Left out: the last received cost from this supplier.
    unitCost: z
      .int('Cost must be in whole paisa')
      .min(0, 'Cost cannot be negative')
      .max(MAX_COST, 'Cost is too large')
      .optional(),
  })
  .strict();

const listReturnsQuery = paginationQuery.strict();

const returnIdParams = z.object({
  supplierId: objectId('supplier id'),
  returnId: objectId('return id'),
});

const createReturnBody = z
  .object({
    clientRequestId: z.uuid('Invalid request id'),
    location: z.enum(LOCATIONS, { error: `Location must be one of: ${LOCATIONS.join(', ')}` }),
    items: z
      .array(returnItem, { error: 'Items are required' })
      .min(1, 'Add at least one item')
      .max(MAX_RETURN_ITEMS, `At most ${MAX_RETURN_ITEMS} items per return`),
    reason: z.string().trim().max(500, 'Reason is too long').optional(),
  })
  .strict();

module.exports = { listReturnsQuery, returnIdParams, createReturnBody };
