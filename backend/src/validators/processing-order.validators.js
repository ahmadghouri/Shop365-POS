const { z } = require('zod');
const { PROCESSING_KINDS, PROCESSING_STATUSES } = require('../models/ProcessingOrder');
const { LOCATIONS } = require('../models/Stock');
const { objectId, paginationQuery } = require('./common.validators');
const { amount } = require('./supplier.validators');

const MAX_INPUTS = 50;
const MAX_QUANTITY = 1_000_000;
const MAX_PRICE = 10_000_000;

const quantity = z
  .int('Quantity must be a whole number')
  .min(1, 'Quantity must be at least 1')
  .max(MAX_QUANTITY, 'Quantity is too large');
const location = z.enum(LOCATIONS, { error: `Location must be one of: ${LOCATIONS.join(', ')}` });
const clientRequestId = z.uuid('Invalid request id');
const text = (label, max) =>
  z
    .string({ error: `${label} must be text` })
    .trim()
    .max(max, `${label} is too long`);

const input = z.object({ productId: objectId('product id'), quantity }).strict();

const listProcessingQuery = paginationQuery
  .extend({
    status: z.enum(PROCESSING_STATUSES).optional(),
    productId: objectId('product id').optional(),
  })
  .strict();

const processingIdParams = z.object({ processingId: objectId('processing id') });

const createProcessingBody = z
  .object({
    clientRequestId,
    fromLocation: location,
    inputs: z
      .array(input, { error: 'Inputs are required' })
      .min(1, 'Add at least one product to send')
      .max(MAX_INPUTS, `At most ${MAX_INPUTS} products per processing`)
      .refine((items) => new Set(items.map((item) => item.productId)).size === items.length, {
        message: 'Each product can appear only once',
      }),
    outputProductId: objectId('product id'),
    // Without a kind (older tills), one input is a single processing and more are a mix.
    kind: z.enum(PROCESSING_KINDS).optional(),
    // Base units of the output to make.
    plannedQuantity: quantity.optional(),
    processor: text('Processor', 120).optional(),
    note: text('Note', 500).optional(),
  })
  .strict()
  .refine((value) => value.inputs.every((item) => item.productId !== value.outputProductId), {
    message: 'Choose a product that is not being sent',
    path: ['outputProductId'],
  })
  .refine((value) => value.kind !== 'single' || value.inputs.length === 1, {
    message: 'One item sends one product. Choose Mix to send more.',
    path: ['inputs'],
  })
  .refine((value) => value.kind !== 'mix' || value.inputs.length >= 2, {
    message: 'A mix needs at least 2 products',
    path: ['inputs'],
  })
  .refine((value) => value.kind !== 'mix' || value.plannedQuantity !== undefined, {
    message: 'Enter the quantity to make',
    path: ['plannedQuantity'],
  });

const receiveProcessingBody = z
  .object({
    clientRequestId,
    receivedQuantity: quantity,
    toLocation: location,
    processingCost: amount.default(0),
    accountId: objectId('account id').optional(),
    expiryDate: z.iso.date('Use the format YYYY-MM-DD').optional(),
    salePrice: z
      .int('Sale price must be in whole paisa')
      .min(1, 'Sale price must be at least 1 paisa')
      .max(MAX_PRICE, 'Sale price is too large')
      .optional(),
    note: text('Note', 500).optional(),
  })
  .strict()
  .refine((value) => value.accountId === undefined || value.processingCost > 0, {
    message: 'Choose an account only when there is a processing charge',
    path: ['accountId'],
  });

const cancelProcessingBody = z.object({ reason: text('Reason', 500).optional() }).strict();

module.exports = {
  listProcessingQuery,
  processingIdParams,
  createProcessingBody,
  receiveProcessingBody,
  cancelProcessingBody,
};
