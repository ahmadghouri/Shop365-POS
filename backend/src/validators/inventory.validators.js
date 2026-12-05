const { z } = require('zod');
const { LOCATIONS } = require('../models/Stock');
const { MOVEMENT_TYPES, ADJUSTMENT_REASONS } = require('../models/StockMovement');
const { objectId, paginationQuery } = require('./common.validators');

const MAX_QUANTITY = 1_000_000;
const MAX_COST = 10_000_000;
const MAX_TRANSFER_ITEMS = 200;

// Reasons that bring stock in: they need a positive change and may carry a cost and an expiry date.
const STOCK_IN_REASONS = Object.freeze(['opening_stock', 'stock_in']);
// Reasons that take stock out: they need a negative change and may target one batch.
const REMOVAL_REASONS = Object.freeze(['wastage', 'damage', 'expiry']);

const location = z.enum(LOCATIONS, { error: `Location must be one of: ${LOCATIONS.join(', ')}` });
const clientRequestId = z.uuid('Invalid request id');
const dateOnly = z.iso.date('Use the format YYYY-MM-DD');
const note = z.string().trim().max(500, 'Note is too long');

/** `?dateFrom&dateTo` in the shop timezone; both optional. */
const dateRange = {
  dateFrom: dateOnly.optional(),
  dateTo: dateOnly.optional(),
};

const dateOrder = [
  (value) => !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo,
  { message: 'dateFrom must be on or before dateTo', path: ['dateTo'] },
];

const listMovementsQuery = paginationQuery
  .extend({
    productId: objectId('product id').optional(),
    location: location.optional(),
    type: z.enum(MOVEMENT_TYPES).optional(),
    ...dateRange,
  })
  .strict()
  .refine(...dateOrder);

const createAdjustmentBody = z
  .object({
    clientRequestId,
    productId: objectId('product id'),
    location,
    mode: z.enum(['delta', 'count'], { error: 'Mode must be delta or count' }),
    // delta: the signed change. count: the counted quantity on hand.
    quantity: z
      .int('Quantity must be a whole number')
      .min(-MAX_QUANTITY, 'Quantity is too small')
      .max(MAX_QUANTITY, 'Quantity is too large'),
    reason: z.enum(ADJUSTMENT_REASONS, {
      error: `Reason must be one of: ${ADJUSTMENT_REASONS.join(', ')}`,
    }),
    unitCost: z
      .int('Cost must be in whole paisa')
      .min(0, 'Cost cannot be negative')
      .max(MAX_COST, 'Cost is too large')
      .optional(),
    expiryDate: dateOnly.optional(),
    batchId: objectId('batch id').optional(),
    note: note.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const issue = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });

    if (value.mode === 'delta' && value.quantity === 0) {
      issue('quantity', 'Quantity cannot be zero');
    }
    if (value.mode === 'count' && value.quantity < 0) {
      issue('quantity', 'Counted quantity cannot be negative');
    }
    if (!STOCK_IN_REASONS.includes(value.reason)) {
      if (value.unitCost !== undefined) {
        issue('unitCost', 'Unit cost is only allowed for opening stock or stock in');
      }
      if (value.expiryDate !== undefined) {
        issue('expiryDate', 'Expiry date is only allowed for opening stock or stock in');
      }
    }
    if (value.batchId !== undefined && !REMOVAL_REASONS.includes(value.reason)) {
      issue('batchId', 'A batch can only be removed as wastage, damage or expiry');
    }
  });

const listBatchesQuery = paginationQuery
  .extend({
    status: z.enum(['expired', 'expiring']).optional(),
    days: z.coerce.number().int().min(1).max(365).default(30),
    location: location.optional(),
  })
  .strict();

const listTransfersQuery = paginationQuery
  .extend({ from: location.optional(), ...dateRange })
  .strict()
  .refine(...dateOrder);

const transferIdParams = z.object({ transferId: objectId('transfer id') });

const transferItem = z
  .object({
    // Lowercase, so duplicate lines and lookups compare the same id the same way.
    productId: objectId('product id').toLowerCase(),
    quantity: z
      .int('Quantity must be a whole number')
      .min(1, 'Quantity must be at least 1')
      .max(MAX_QUANTITY, 'Quantity is too large'),
  })
  .strict();

const createTransferBody = z
  .object({
    clientRequestId,
    from: location,
    to: location,
    items: z
      .array(transferItem, { error: 'Items are required' })
      .min(1, 'Add at least one item')
      .max(MAX_TRANSFER_ITEMS, `At most ${MAX_TRANSFER_ITEMS} items per transfer`),
    note: note.optional(),
  })
  .strict();

module.exports = {
  STOCK_IN_REASONS,
  REMOVAL_REASONS,
  listMovementsQuery,
  createAdjustmentBody,
  listBatchesQuery,
  listTransfersQuery,
  transferIdParams,
  createTransferBody,
};
