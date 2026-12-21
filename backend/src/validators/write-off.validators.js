const { z } = require('zod');
const { LOCATIONS } = require('../models/Stock');
const { WRITE_OFF_REASONS, WRITE_OFF_STATUSES } = require('../models/WriteOff');
const { objectId, paginationQuery } = require('./common.validators');

const MAX_QUANTITY = 1_000_000;
const MAX_WRITE_OFF_ITEMS = 100;

const writeOffItem = z
  .object({
    productId: objectId('product id'),
    location: z.enum(LOCATIONS, { error: `Location must be one of: ${LOCATIONS.join(', ')}` }),
    quantity: z
      .int('Quantity must be a whole number')
      .min(1, 'Quantity must be more than 0')
      .max(MAX_QUANTITY, 'Quantity is too large'),
    reason: z.enum(WRITE_OFF_REASONS, {
      error: `Reason must be one of: ${WRITE_OFF_REASONS.join(', ')}`,
    }),
    batchId: objectId('batch id').optional(),
  })
  .strict()
  .refine((item) => item.batchId === undefined || item.reason === 'expiry', {
    message: 'A batch can only be written off as expiry',
    path: ['batchId'],
  });

/** Stock to take out as wastage, damage or expiry, waiting for approval. */
const createWriteOffBody = z
  .object({
    clientRequestId: z.uuid('Invalid request id'),
    items: z
      .array(writeOffItem, { error: 'Items are required' })
      .min(1, 'Add at least one item')
      .max(MAX_WRITE_OFF_ITEMS, `At most ${MAX_WRITE_OFF_ITEMS} items at once`),
    note: z.string().trim().max(500, 'Note is too long').optional(),
  })
  .strict();

const listWriteOffsQuery = paginationQuery
  .extend({
    status: z.enum(WRITE_OFF_STATUSES).optional(),
    toReview: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
  })
  .strict();

const writeOffIdParams = z.object({ writeOffId: objectId('write-off id') });

const emptyBody = z.object({}).strict();

const rejectWriteOffBody = z
  .object({
    note: z.string().trim().min(1, 'Give a reason').max(500, 'Reason is too long'),
  })
  .strict();

const reverseWriteOffBody = z
  .object({
    note: z.string().trim().min(1, 'Say why it is reversed').max(500, 'Reason is too long'),
  })
  .strict();

module.exports = {
  reverseWriteOffBody,
  createWriteOffBody,
  listWriteOffsQuery,
  writeOffIdParams,
  emptyBody,
  rejectWriteOffBody,
};
