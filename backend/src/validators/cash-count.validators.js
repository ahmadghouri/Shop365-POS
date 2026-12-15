const { z } = require('zod');
const { CASH_COUNT_STATUSES, NOTE_VALUES } = require('../models/CashCount');
const { objectId, paginationQuery } = require('./common.validators');
const { dateRange, dateOrder } = require('./sale.validators');
const { amount } = require('./supplier.validators');

const noteCount = z
  .int('Enter a whole number of notes')
  .min(0, 'Count cannot be negative')
  .max(100_000, 'Count is too large');

/** `notes` maps a note value in rupees ("5000") to how many there are; missing notes are 0. */
const createCashCountBody = z
  .object({
    clientRequestId: z.uuid('Invalid request id'),
    notes: z
      .object(Object.fromEntries(NOTE_VALUES.map((value) => [String(value), noteCount.optional()])))
      .strict(),
    coins: amount.optional(),
    // Cash left in the drawer as the next period's float; the rest is handed over.
    retained: amount.optional(),
    note: z.string().trim().max(500, 'Note is too long').optional(),
  })
  .strict();

const listCashCountsQuery = paginationQuery
  .extend({ ...dateRange, status: z.enum(CASH_COUNT_STATUSES).optional() })
  .strict()
  .refine(...dateOrder);

const cashCountIdParams = z.object({ cashCountId: objectId('cash count id') });

const approveCashCountBody = z.object({}).strict();

const rejectCashCountBody = z
  .object({ note: z.string().trim().max(500, 'Reason is too long').optional() })
  .strict();

module.exports = {
  createCashCountBody,
  listCashCountsQuery,
  cashCountIdParams,
  approveCashCountBody,
  rejectCashCountBody,
};
