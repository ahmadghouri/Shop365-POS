const { z } = require('zod');
const { PO_STATUSES } = require('../models/PurchaseOrder');
const { objectId, paginationQuery } = require('./common.validators');
const { amount } = require('./supplier.validators');

const MAX_ITEMS = 200;
const MAX_QUANTITY = 1_000_000;
const MAX_COST = 10_000_000;

const quantity = z
  .int('Quantity must be a whole number')
  .min(1, 'Quantity must be at least 1')
  .max(MAX_QUANTITY, 'Quantity is too large');
const unitCost = z
  .int('Cost must be in whole paisa')
  .min(0, 'Cost cannot be negative')
  .max(MAX_COST, 'Cost is too large');
const dateOnly = z.iso.date('Use the format YYYY-MM-DD');
const notes = z.string().trim().max(1000, 'Notes are too long');

/** Array refinement: `key` must be unique across items. */
const uniqueBy = (key, message) => [
  (items) => new Set(items.map((item) => item[key])).size === items.length,
  { message },
];

const orderItems = z
  .array(z.object({ productId: objectId('product id'), quantity, unitCost }).strict(), {
    error: 'Items are required',
  })
  .min(1, 'Add at least one item')
  .max(MAX_ITEMS, `At most ${MAX_ITEMS} items per purchase order`)
  .refine(...uniqueBy('productId', 'Each product can appear only once'));

const listPurchaseOrdersQuery = paginationQuery
  .extend({
    status: z.enum(PO_STATUSES).optional(),
    supplierId: objectId('supplier id').optional(),
    search: z.string().trim().max(40).optional(),
  })
  .strict();

const purchaseOrderIdParams = z.object({ purchaseOrderId: objectId('purchase order id') });

const createPurchaseOrderBody = z
  .object({
    supplierId: objectId('supplier id'),
    items: orderItems,
    expectedDate: dateOnly.optional(),
    notes: notes.optional(),
  })
  .strict();

const updatePurchaseOrderBody = z
  .object({
    supplierId: objectId('supplier id').optional(),
    items: orderItems.optional(),
    expectedDate: dateOnly.nullable().optional(),
    notes: notes.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field' });

const receiveItem = z
  .object({
    lineId: objectId('line id'),
    // 0 means the line was not delivered.
    quantity: z
      .int('Quantity must be a whole number')
      .min(0, 'Quantity cannot be negative')
      .max(MAX_QUANTITY, 'Quantity is too large'),
    unitCost,
    expiryDate: dateOnly.optional(),
  })
  .strict();

const receivePurchaseOrderBody = z
  .object({
    items: z
      .array(receiveItem)
      .max(MAX_ITEMS, `At most ${MAX_ITEMS} items per purchase order`)
      .refine(...uniqueBy('lineId', 'Each line can appear only once'))
      .optional(),
    supplierInvoiceNo: z.string().trim().max(60, 'Invoice number is too long').optional(),
    paidAmount: amount.optional(),
  })
  .strict();

module.exports = {
  listPurchaseOrdersQuery,
  purchaseOrderIdParams,
  createPurchaseOrderBody,
  updatePurchaseOrderBody,
  receivePurchaseOrderBody,
};
