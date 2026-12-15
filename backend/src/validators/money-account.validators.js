const { z } = require('zod');
const { ACCOUNT_TYPES } = require('../models/MoneyAccount');
const { objectId, paginationQuery } = require('./common.validators');
const { dateRange, dateOrder } = require('./sale.validators');
const { amount, voidPaymentBody } = require('./supplier.validators');

const MAX_ATTACHMENTS = 5;

const name = z
  .string({ error: 'Name is required' })
  .trim()
  .min(1, 'Name is required')
  .max(60, 'Name is too long');
const text = (max, label) => z.string().trim().max(max, `${label} is too long`);
const positiveAmount = amount.min(1, 'Amount must be more than zero');
const note = z.string({ error: 'Note is required' }).trim().max(500, 'Note is too long');
const occurredAt = z.iso
  .datetime({ offset: true, error: 'Use an ISO date and time' })
  .transform((value) => new Date(value))
  .refine((value) => value <= new Date(), { message: 'The time cannot be in the future' });

const bankDetails = {
  bankName: text(80, 'Bank name').optional(),
  accountTitle: text(120, 'Account title').optional(),
  accountNumber: text(40, 'Account number').optional(),
};

const listAccountsQuery = z
  .object({ status: z.enum(['active', 'all']).default('active') })
  .strict();

const accountIdParams = z.object({ accountId: objectId('account id') });

const entryIdParams = z.object({ entryId: objectId('entry id') });

const createAccountBody = z
  .object({
    name,
    type: z.enum(ACCOUNT_TYPES, { error: 'Choose cash, bank or wallet' }),
    ...bankDetails,
    openingBalance: amount.optional(),
  })
  .strict();

const updateAccountBody = z
  .object({
    name: name.optional(),
    ...bankDetails,
    isActive: z.boolean({ error: 'isActive must be true or false' }).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field' });

const ledgerQuery = paginationQuery
  .extend({ ...dateRange })
  .strict()
  .refine(...dateOrder);

const moneyInBody = z
  .object({
    clientRequestId: z.uuid('Invalid request id'),
    amount: positiveAmount,
    occurredAt: occurredAt.optional(),
    note: note.min(1, 'Note is required'),
    attachmentIds: z
      .array(objectId('attachment id'))
      .max(MAX_ATTACHMENTS, `At most ${MAX_ATTACHMENTS} photos`)
      .optional(),
  })
  .strict();

const transferBody = z
  .object({
    clientRequestId: z.uuid('Invalid request id'),
    fromAccountId: objectId('account id'),
    toAccountId: objectId('account id'),
    amount: positiveAmount,
    occurredAt: occurredAt.optional(),
    note: note.optional(),
  })
  .strict()
  .refine((value) => value.fromAccountId !== value.toAccountId, {
    message: 'Choose two different accounts',
    path: ['toAccountId'],
  });

module.exports = {
  listAccountsQuery,
  accountIdParams,
  entryIdParams,
  createAccountBody,
  updateAccountBody,
  ledgerQuery,
  moneyInBody,
  transferBody,
  voidEntryBody: voidPaymentBody,
};
