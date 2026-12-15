const { z } = require('zod');
const { objectId, paginationQuery } = require('./common.validators');
const { dateRange, dateOrder } = require('./sale.validators');
const { amount } = require('./supplier.validators');

const name = z
  .string({ error: 'Name is required' })
  .trim()
  .min(1, 'Name is required')
  .max(120, 'Name is too long');
const phone = z.string().trim().max(40, 'Phone is too long');
const address = z.string().trim().max(300, 'Address is too long');
const notes = z.string().trim().max(1000, 'Notes are too long');

const listCustomersQuery = paginationQuery
  .extend({
    search: z.string().trim().max(100).optional(),
    status: z.enum(['active', 'inactive', 'all']).default('active'),
    hasBalance: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
  })
  .strict();

const customerIdParams = z.object({ customerId: objectId('customer id') });

const paymentIdParams = customerIdParams.extend({ paymentId: objectId('payment id') });

const createCustomerBody = z
  .object({
    name,
    phone: phone.optional(),
    address: address.optional(),
    notes: notes.optional(),
    creditLimit: amount.optional(),
  })
  .strict();

const updateCustomerBody = z
  .object({
    name: name.optional(),
    phone: phone.optional(),
    address: address.optional(),
    notes: notes.optional(),
    creditLimit: amount.optional(),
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
  listCustomersQuery,
  customerIdParams,
  paymentIdParams,
  createCustomerBody,
  updateCustomerBody,
  statementQuery,
  listPaymentsQuery,
  createPaymentBody,
  voidPaymentBody,
};
