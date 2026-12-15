const { z } = require('zod');
const { LOCATIONS } = require('../models/Stock');
const { objectId, paginationQuery } = require('./common.validators');

const MAX_QUANTITY = 1_000_000;

const side = z
  .object({
    productId: objectId('product id').toLowerCase(),
    quantity: z
      .int('Quantity must be a whole number')
      .min(1, 'Quantity must be at least 1')
      .max(MAX_QUANTITY, 'Quantity is too large'),
  })
  .strict();

const listConversionsQuery = paginationQuery
  .extend({ productId: objectId('product id').optional() })
  .strict();

const createConversionBody = z
  .object({
    clientRequestId: z.uuid('Invalid request id'),
    location: z.enum(LOCATIONS, { error: `Location must be one of: ${LOCATIONS.join(', ')}` }),
    from: side,
    to: side,
    note: z.string().trim().max(500, 'Note is too long').optional(),
  })
  .strict()
  .refine((value) => value.from.productId !== value.to.productId, {
    message: 'Choose a different product to convert into',
    path: ['to', 'productId'],
  });

module.exports = { listConversionsQuery, createConversionBody };
