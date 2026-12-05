const { z } = require('zod');
const { objectId, paginationQuery } = require('./common.validators');
const { dateRange, dateOrder } = require('./sale.validators');

// Payables add up far beyond one price, so amounts get a wider cap (Rs 1 billion).
const MAX_AMOUNT = 100_000_000_000;

const name = z
  .string({ error: 'Name is required' })
  .trim()
  .min(1, 'Name is required')
  .max(120, 'Name is too long');
const phone = z.string().trim().max(40, 'Phone is too long');
const address = z.string().trim().max(300, 'Address is too long');
const notes = z.string().trim().max(1000, 'Notes are too long');
const amount = z
  .int('Enter a whole number of paisa')
  .min(0, 'Amount cannot be negative')
  .max(MAX_AMOUNT, 'Amount is too large');

const listSuppliersQuery = paginationQuery
  .extend({
    search: z.string().trim().max(100).optional(),
    status: z.enum(['active', 'inactive', 'all']).default('active'),
    hasBalance: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
  })
  .strict();

const supplierIdParams = z.object({ supplierId: objectId('supplier id') });

const paymentIdParams = supplierIdParams.extend({ paymentId: objectId('payment id') });

const createSupplierBody = z
  .object({
    name,
    phone: phone.optional(),
    address: address.optional(),
    notes: notes.optional(),
    openingBalance: amount.optional(),
  })
  .strict();

const updateSupplierBody = z
  .object({
    name: name.optional(),
    phone: phone.optional(),
    address: address.optional(),
    notes: notes.optional(),
    isActive: z.boolean({ error: 'isActive must be true or false' }).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field' });

const statementQuery = z
  .object({ ...dateRange })
  .strict()
  .refine(...dateOrder);

const listPaymentsQuery = paginationQuery.strict();

const createPaymentBody = z
  .object({
    clientRequestId: z.uuid('Invalid request id'),
    amount: amount.min(1, 'Amount must be more than zero'),
    paidAt: z.iso
      .datetime({ offset: true, error: 'Use an ISO date and time' })
      .transform((value) => new Date(value))
      .refine((value) => value <= new Date(), { message: 'Payment date cannot be in the future' })
      .optional(),
    note: z.string().trim().max(500, 'Note is too long').optional(),
  })
  .strict();

const voidPaymentBody = z
  .object({
    reason: z
      .string({ error: 'Reason is required' })
      .trim()
      .min(1, 'Reason is required')
      .max(200, 'Reason is too long'),
  })
  .strict();

module.exports = {
  amount,
  listSuppliersQuery,
  supplierIdParams,
  paymentIdParams,
  createSupplierBody,
  updateSupplierBody,
  statementQuery,
  listPaymentsQuery,
  createPaymentBody,
  voidPaymentBody,
};
