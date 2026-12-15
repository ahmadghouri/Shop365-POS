const { z } = require('zod');
const { BASIS_POINTS } = require('../lib/pricing');
const { PO_STATUSES, PURCHASE_TAX_TYPES } = require('../models/PurchaseOrder');
const { objectId, paginationQuery } = require('./common.validators');
const { amount, paymentDetails } = require('./supplier.validators');

const MAX_ITEMS = 200;
const MAX_QUANTITY = 1_000_000;
const MAX_COST = 10_000_000;
const MAX_TAXES = 10;
// A fixed purchase tax is at most Rs 10 lakh.
const MAX_FIXED_TAX = 100_000_000;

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

/** Array refinement: `keyOf(item)` must be unique across items. */
const uniqueBy = (keyOf, message) => [
  (items) => new Set(items.map(keyOf)).size === items.length,
  { message },
];

// `unitId` makes a pack line (one of the product's units, such as an offer pack).
const orderItem = z
  .object({
    productId: objectId('product id'),
    unitId: objectId('unit id').optional(),
    quantity,
    unitCost,
  })
  .strict();

const orderItems = z
  .array(orderItem, { error: 'Items are required' })
  .min(1, 'Add at least one item')
  .max(MAX_ITEMS, `At most ${MAX_ITEMS} items per purchase order`)
  .refine(
    ...uniqueBy(
      (item) => `${item.productId}:${item.unitId ?? ''}`,
      'Each product or pack can appear only once',
    ),
  );

/** Percent taxes are basis points up to 100%; fixed taxes are paisa. */
const tax = z
  .object({
    name: z
      .string({ error: 'Tax name must be text' })
      .trim()
      .min(1, 'Tax name is required')
      .max(40, 'Tax name must be at most 40 characters'),
    type: z.enum(PURCHASE_TAX_TYPES, { error: 'Tax type must be percent or fixed' }),
    value: z.int('Enter a whole number').min(0, 'Tax cannot be negative'),
  })
  .strict()
  .refine((value) => value.value <= (value.type === 'percent' ? BASIS_POINTS : MAX_FIXED_TAX), {
    message: 'Tax is too large (percent at most 100)',
    path: ['value'],
  });

/** A bill discount: percent in basis points up to 100%, or fixed paisa. */
const discount = z
  .object({
    type: z.enum(PURCHASE_TAX_TYPES, { error: 'Discount type must be percent or fixed' }),
    value: z.int('Enter a whole number').min(0, 'Discount cannot be negative'),
  })
  .strict()
  .refine((value) => value.value <= (value.type === 'percent' ? BASIS_POINTS : MAX_FIXED_TAX), {
    message: 'Discount is too large (percent at most 100)',
    path: ['value'],
  });

const taxes = z
  .array(tax, { error: 'Taxes must be a list' })
  .max(MAX_TAXES, `At most ${MAX_TAXES} taxes per purchase order`)
  .refine((list) => new Set(list.map((item) => item.name.toLowerCase())).size === list.length, {
    message: 'Each tax name can appear only once',
  });

const listPurchaseOrdersQuery = paginationQuery
  .extend({
    status: z.enum(PO_STATUSES).optional(),
    supplierId: objectId('supplier id').optional(),
    search: z.string().trim().max(40).optional(),
  })
  .strict();

const purchaseOrderIdParams = z.object({ purchaseOrderId: objectId('purchase order id') });

const purchaseHistoryQuery = paginationQuery.extend({ productId: objectId('product id') }).strict();

/** `?productIds=a,b,c`: the products on one order form, at most one per line. */
const lastPurchasesQuery = z
  .object({
    productIds: z
      .string()
      .transform((value) => value.split(','))
      .pipe(
        z
          .array(objectId('product id'))
          .min(1, 'Give at least one product id')
          .max(MAX_ITEMS, `At most ${MAX_ITEMS} products`),
      ),
  })
  .strict();

const createPurchaseOrderBody = z
  .object({
    supplierId: objectId('supplier id'),
    items: orderItems,
    taxes: taxes.optional(),
    discount: discount.nullable().optional(),
    expectedDate: dateOnly.optional(),
    notes: notes.optional(),
  })
  .strict();

const updatePurchaseOrderBody = z
  .object({
    supplierId: objectId('supplier id').optional(),
    items: orderItems.optional(),
    taxes: taxes.optional(),
    // null removes the discount.
    discount: discount.nullable().optional(),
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
    kaatQuantity: z
      .int('Kaat must be a whole number')
      .min(0, 'Kaat cannot be negative')
      .max(MAX_QUANTITY, 'Kaat is too large')
      .default(0),
    expiryDate: dateOnly.optional(),
  })
  .strict()
  .refine((item) => item.kaatQuantity <= item.quantity, {
    message: 'Kaat cannot be more than the received quantity',
    path: ['kaatQuantity'],
  })
  .refine(
    (item) =>
      item.kaatQuantity >= item.quantity ||
      item.quantity * item.unitCost <= MAX_COST * (item.quantity - item.kaatQuantity),
    { message: 'Kaat makes the cost per unit too large', path: ['kaatQuantity'] },
  );

const receivePurchaseOrderBody = z
  .object({
    items: z
      .array(receiveItem)
      .max(MAX_ITEMS, `At most ${MAX_ITEMS} items per purchase order`)
      .refine(...uniqueBy((item) => item.lineId, 'Each line can appear only once'))
      .optional(),
    supplierInvoiceNo: z.string().trim().max(60, 'Invoice number is too long').optional(),
    paidAmount: amount.optional(),
    // The account a payment made now comes from, and its details.
    accountId: objectId('account id').optional(),
    ...paymentDetails,
    // Left out, the order's own taxes and discount apply; a null discount means none.
    taxes: taxes.optional(),
    discount: discount.nullable().optional(),
  })
  .strict()
  .refine((value) => !value.paidAmount || value.accountId, {
    message: 'Choose the account the payment comes from',
    path: ['accountId'],
  });

const autoExtraPercentBody = z
  .object({
    extraPercent: z
      .int('Extra percent must be a whole number')
      .min(0, 'Extra percent cannot be negative')
      .max(200, 'Extra percent cannot be more than 200'),
  })
  .strict();

module.exports = {
  autoExtraPercentBody,
  listPurchaseOrdersQuery,
  purchaseOrderIdParams,
  purchaseHistoryQuery,
  lastPurchasesQuery,
  createPurchaseOrderBody,
  updatePurchaseOrderBody,
  receivePurchaseOrderBody,
};
