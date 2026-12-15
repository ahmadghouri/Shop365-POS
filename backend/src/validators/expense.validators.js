const { z } = require('zod');
const { EXPENSE_STATUSES } = require('../models/Expense');
const { LOCATIONS } = require('../models/Stock');
const { attachmentIds } = require('./attachment.validators');
const { objectId, paginationQuery } = require('./common.validators');
const { dateRange, dateOrder } = require('./sale.validators');
const { amount, voidPaymentBody } = require('./supplier.validators');

const MAX_ITEMS = 50;
const MAX_QUANTITY = 1_000_000;

const text = (label, max) =>
  z
    .string({ error: `${label} must be text` })
    .trim()
    .max(max, `${label} is too long`);

const item = z
  .object({
    productId: objectId('product id'),
    location: z.enum(LOCATIONS, { error: 'Choose the shop or the warehouse' }),
    quantity: z
      .int('Quantity must be a whole number')
      .min(1, 'Quantity must be at least 1')
      .max(MAX_QUANTITY, 'Quantity is too large'),
  })
  .strict();

const listExpensesQuery = paginationQuery
  .extend({
    ...dateRange,
    category: text('Category', 40).optional(),
    accountId: objectId('account id').optional(),
    status: z.enum(EXPENSE_STATUSES).optional(),
    search: text('Search', 120).optional(),
  })
  .strict()
  .refine(...dateOrder);

const expenseIdParams = z.object({ expenseId: objectId('expense id') });

const createExpenseBody = z
  .object({
    clientRequestId: z.uuid('Invalid request id'),
    category: text('Category', 40).min(1, 'Choose a category'),
    paidTo: text('Paid to', 120).min(1, 'Say who or where it was paid to'),
    amount: amount.default(0),
    accountId: objectId('account id').optional(),
    paidAt: z.iso
      .datetime({ offset: true, error: 'Use an ISO date and time' })
      .transform((value) => new Date(value))
      .refine((value) => value <= new Date(), { message: 'The time cannot be in the future' })
      .optional(),
    reference: text('Reference', 100).optional(),
    note: text('Note', 500).optional(),
    items: z
      .array(item, { error: 'Items must be a list' })
      .max(MAX_ITEMS, `At most ${MAX_ITEMS} items per expense`)
      .default([]),
    attachmentIds,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.amount === 0 && value.items.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['amount'],
        message: 'Enter an amount or add items from stock',
      });
    }
    if (value.amount > 0 && !value.accountId) {
      ctx.addIssue({
        code: 'custom',
        path: ['accountId'],
        message: 'Choose the account the money came from',
      });
    }
  });

module.exports = {
  listExpensesQuery,
  expenseIdParams,
  createExpenseBody,
  voidExpenseBody: voidPaymentBody,
};
