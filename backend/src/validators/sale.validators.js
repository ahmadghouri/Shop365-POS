const { z } = require('zod');
const { SALE_STATUSES, PAYMENT_METHODS } = require('../models/Sale');
const { objectId, paginationQuery } = require('./common.validators');

const MAX_ITEMS = 200;
const MAX_QUANTITY = 1_000_000;
const MAX_REFERENCE_LENGTH = 40;

const clientRequestId = z.uuid('Invalid request id');
const amount = z.int('Enter a whole number of paisa').min(0, 'Amount cannot be negative');
const quantity = z.int('Quantity must be a whole number').min(1).max(MAX_QUANTITY);
const reason = z
  .string({ error: 'Reason is required' })
  .trim()
  .min(1, 'Reason is required')
  .max(200, 'Reason is too long');
const date = z.iso.date('Use the YYYY-MM-DD format');
// Lowercase, because the service matches these ids against stored ids as strings.
const lineRef = (label) => objectId(label).toLowerCase();

/** `?dateFrom&dateTo` in the shop timezone; both optional. */
const dateRange = {
  dateFrom: date.optional(),
  dateTo: date.optional(),
};

const dateOrder = [
  (value) => !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo,
  { message: 'dateFrom must be on or before dateTo', path: ['dateTo'] },
];

const unitLine = z
  .object({
    productId: lineRef('product id'),
    unitId: lineRef('unit id'),
    count: z.int('Count must be a whole number').min(1).max(MAX_QUANTITY),
  })
  .strict();

const quantityLine = z.object({ productId: lineRef('product id'), quantity }).strict();

const createSaleBody = z
  .object({
    clientRequestId,
    items: z
      .array(z.union([unitLine, quantityLine]))
      .min(1, 'Add at least one item')
      .max(MAX_ITEMS, `At most ${MAX_ITEMS} items per sale`),
    discount: amount.default(0),
    paymentMethod: z.enum(PAYMENT_METHODS, { error: 'Choose a valid payment method' }).default('cash'),
    // For example a JazzCash transaction id; an empty reference counts as none.
    paymentReference: z
      .string({ error: 'Reference must be text' })
      .trim()
      .max(MAX_REFERENCE_LENGTH, `At most ${MAX_REFERENCE_LENGTH} characters`)
      .transform((value) => value || null)
      .optional(),
    // Required for cash; a non-cash bill may omit it (the service checks it equals the amount due).
    cashReceived: amount.optional(),
    expectedTotal: amount,
    // Khata: the part of the total the customer will owe.
    customerId: objectId('customer id').optional(),
    creditAmount: amount.default(0),
  })
  .strict()
  .refine((value) => value.creditAmount === 0 || value.customerId, {
    message: 'Choose a customer for a khata sale',
    path: ['customerId'],
  })
  .refine((value) => value.paymentMethod !== 'cash' || value.cashReceived !== undefined, {
    message: 'Enter the cash received',
    path: ['cashReceived'],
  })
  .refine((value) => value.paymentMethod !== 'cash' || !value.paymentReference, {
    message: 'A reference is only for non-cash payments',
    path: ['paymentReference'],
  });

const listSalesQuery = paginationQuery
  .extend({
    ...dateRange,
    cashierId: objectId('cashier id').optional(),
    status: z.enum(SALE_STATUSES).optional(),
    paymentMethod: z.enum(PAYMENT_METHODS).optional(),
    search: z.string().trim().max(40).optional(),
  })
  .strict()
  .refine(...dateOrder);

const saleIdParams = z.object({ saleId: objectId('sale id') });

const voidSaleBody = z.object({ reason }).strict();

const createReturnBody = z
  .object({
    items: z
      .array(
        z
          .object({
            lineId: lineRef('line id'),
            quantity,
            restock: z.boolean({ error: 'restock must be true or false' }),
          })
          .strict(),
      )
      .min(1, 'Add at least one item')
      .max(MAX_ITEMS, `At most ${MAX_ITEMS} items per return`)
      .refine((items) => new Set(items.map((item) => item.lineId)).size === items.length, {
        message: 'Each line can appear only once',
      }),
    reason,
  })
  .strict();

module.exports = {
  dateRange,
  dateOrder,
  createSaleBody,
  listSalesQuery,
  saleIdParams,
  voidSaleBody,
  createReturnBody,
};
