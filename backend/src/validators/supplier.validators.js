const { z } = require('zod');
const { attachmentIds } = require('./attachment.validators');
const { objectId, paginationQuery } = require('./common.validators');
const { dateRange, dateOrder } = require('./sale.validators');

// Payables add up far beyond one price, so amounts get a wider cap (Rs 1 billion).
const MAX_AMOUNT = 100_000_000_000;
const MAX_BANK_ACCOUNTS = 5;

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
// What we owed (above zero) or had paid ahead (below zero) before using the system.
const openingBalance = z
  .int('Enter a whole number of paisa')
  .min(-MAX_AMOUNT, 'Amount is too large')
  .max(MAX_AMOUNT, 'Amount is too large');

const bankAccount = z
  .object({
    bankName: z.string().trim().max(80, 'Bank name is too long').default(''),
    accountTitle: z.string().trim().max(120, 'Account title is too long').default(''),
    accountNumber: z.string().trim().max(40, 'Account number is too long').default(''),
  })
  .strict()
  .refine((value) => value.accountTitle || value.accountNumber, {
    message: 'Enter the account number or title',
    path: ['accountNumber'],
  });

const bankAccounts = z
  .array(bankAccount, { error: 'Bank accounts must be a list' })
  .max(MAX_BANK_ACCOUNTS, `Add up to ${MAX_BANK_ACCOUNTS} bank accounts`);

/** How a supplier was paid: the account or person paid, a transaction or cheque number, photos. */
const paymentDetails = {
  paidTo: z.string().trim().max(200, 'Paid to is too long').optional(),
  reference: z.string().trim().max(100, 'Reference is too long').optional(),
  attachmentIds,
};

const listSuppliersQuery = paginationQuery
  .extend({
    search: z.string().trim().max(100).optional(),
    status: z.enum(['active', 'inactive', 'all']).default('active'),
    balance: z.enum(['unpaid', 'advance', 'paid_up']).optional(),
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
    bankAccounts: bankAccounts.optional(),
    openingBalance: openingBalance.optional(),
  })
  .strict();

const updateSupplierBody = z
  .object({
    name: name.optional(),
    phone: phone.optional(),
    address: address.optional(),
    notes: notes.optional(),
    bankAccounts: bankAccounts.optional(),
    isActive: z.boolean({ error: 'isActive must be true or false' }).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field' });

const statementQuery = z
  .object({ ...dateRange })
  .strict()
  .refine(...dateOrder);

const listPaymentsQuery = paginationQuery.strict();

/** Every supplier's payments, filtered by supplier, account and shop-timezone days. */
const listAllPaymentsQuery = paginationQuery
  .extend({
    supplierId: objectId('supplier id').optional(),
    accountId: objectId('account id').optional(),
    ...dateRange,
  })
  .strict()
  .refine(...dateOrder);

const createPaymentBody = z
  .object({
    clientRequestId: z.uuid('Invalid request id'),
    accountId: objectId('account id'),
    amount: amount.min(1, 'Amount must be more than zero'),
    paidAt: z.iso
      .datetime({ offset: true, error: 'Use an ISO date and time' })
      .transform((value) => new Date(value))
      .refine((value) => value <= new Date(), { message: 'Payment date cannot be in the future' })
      .optional(),
    ...paymentDetails,
    purchaseOrderId: objectId('purchase order id').optional(),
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
  paymentDetails,
  listSuppliersQuery,
  supplierIdParams,
  paymentIdParams,
  createSupplierBody,
  updateSupplierBody,
  statementQuery,
  listPaymentsQuery,
  listAllPaymentsQuery,
  createPaymentBody,
  voidPaymentBody,
};
