const { z } = require('zod');
const { VOID_KINDS } = require('../models/VoidedItem');
const { objectId, paginationQuery } = require('./common.validators');
const { dateRange, dateOrder } = require('./sale.validators');

const MAX_VOID_ITEMS = 200;
const MAX_QUANTITY = 1_000_000;

const voidItem = z
  .object({
    clientId: z.uuid('Invalid void id'),
    kind: z.enum(VOID_KINDS),
    billRequestId: z.uuid('Invalid bill id'),
    productId: objectId('product id'),
    unitId: objectId('unit id').nullable().default(null),
    quantity: z.int('Quantity must be a whole number').min(1).max(MAX_QUANTITY),
    count: z.int('Count must be a whole number').min(1).max(MAX_QUANTITY).nullable().default(null),
    amount: z.int('Enter a whole number of paisa').min(0, 'Amount cannot be negative'),
    // The till's clock; the service keeps it from running ahead of the server.
    voidedAt: z.iso
      .datetime({ offset: true, error: 'Use an ISO date and time' })
      .transform((value) => new Date(value)),
  })
  .strict();

/** Items the till took off bills before payment, sent in batches (also after being offline). */
const recordVoidItemsBody = z
  .object({
    items: z
      .array(voidItem, { error: 'Items are required' })
      .min(1, 'Add at least one item')
      .max(MAX_VOID_ITEMS, `At most ${MAX_VOID_ITEMS} items at once`),
  })
  .strict();

const listVoidItemsQuery = paginationQuery
  .extend({ ...dateRange, cashierId: objectId('cashier id').optional() })
  .strict()
  .refine(...dateOrder);

module.exports = { MAX_VOID_ITEMS, recordVoidItemsBody, listVoidItemsQuery };
