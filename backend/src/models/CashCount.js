const { Schema, model } = require('mongoose');
const { PAYMENT_METHODS } = require('./Sale');

/** Notes a cashier counts, in rupees. Coins are entered as one amount. */
const NOTE_VALUES = Object.freeze([5000, 1000, 500, 100, 50, 20, 10]);

/** A count waits for a manager; only an approved one closes its period and sends money. */
const CASH_COUNT_STATUSES = Object.freeze(['pending', 'approved', 'rejected']);

/**
 * A cashier's count of their drawer, closing one counting period. Money is in paisa.
 * The period holds the drawer entries (sales, refunds, khata) the count claimed, so it runs
 * from the cashier's last approved count (`previous`) to this count, across midnight if need be.
 * `expected` = opening float (cash the previous count kept in the drawer) + cash sales
 * - cash refunds + khata cash. Of the `counted` cash, `retained` stays in the drawer as the
 * next period's float and `handedOver` (the rest) goes to the cash account on approval.
 */
const cashCountSchema = new Schema(
  {
    cashier: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    cashierName: { type: String, required: true },
    previous: { type: Schema.Types.ObjectId, ref: 'CashCount', default: null },
    periodStart: { type: Date, default: null },
    notes: [
      {
        _id: false,
        value: { type: Number, enum: NOTE_VALUES, required: true },
        count: { type: Number, min: 0, required: true },
      },
    ],
    coins: { type: Number, min: 0, default: 0 },
    counted: { type: Number, required: true },
    expectedOpening: { type: Number, default: 0 },
    expectedSales: { type: Number, required: true },
    expectedRefunds: { type: Number, default: 0 },
    expectedKhata: { type: Number, required: true },
    expected: { type: Number, required: true },
    difference: { type: Number, required: true },
    shortage: { type: Number, min: 0, default: 0 },
    excess: { type: Number, min: 0, default: 0 },
    retained: { type: Number, min: 0, default: 0 },
    handedOver: { type: Number, min: 0, default: 0 },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    // The period's net takings per payment method; cash leaves out the opening float.
    takings: Object.fromEntries(PAYMENT_METHODS.map((method) => [method, { type: Number, default: 0 }])),
    status: { type: String, enum: CASH_COUNT_STATUSES, default: 'pending' },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedByName: { type: String, default: null },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, trim: true, maxlength: 500, default: '' },
    // What the approval sent to the accounts: the handed-over cash and the other methods' takings.
    postings: [
      {
        _id: false,
        method: { type: String, enum: PAYMENT_METHODS, required: true },
        account: { type: Schema.Types.ObjectId, ref: 'MoneyAccount', required: true },
        accountName: { type: String, required: true },
        amount: { type: Number, required: true },
        entry: { type: Schema.Types.ObjectId, ref: 'AccountEntry', required: true },
      },
    ],
    clientRequestId: { type: String, required: true, unique: true },
  },
  { timestamps: true },
);

cashCountSchema.index({ createdAt: -1 });
cashCountSchema.index({ cashier: 1, createdAt: -1 });
cashCountSchema.index({ status: 1, createdAt: -1 });
// One waiting count per cashier, so counting periods never overlap.
cashCountSchema.index(
  { cashier: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' }, name: 'one_pending_per_cashier' },
);

function toPublicCashCount(count) {
  return {
    id: String(count._id),
    cashier: { id: String(count.cashier), name: count.cashierName },
    period: { since: count.periodStart ?? null, until: count.createdAt },
    notes: count.notes.map(({ value, count: pieces }) => ({ value, count: pieces })),
    coins: count.coins,
    counted: count.counted,
    expected: {
      openingFloat: count.expectedOpening ?? 0,
      cashSales: count.expectedSales,
      cashRefunds: count.expectedRefunds ?? 0,
      khataPayments: count.expectedKhata,
      total: count.expected,
    },
    difference: count.difference,
    shortage: count.shortage ?? Math.max(-count.difference, 0),
    excess: count.excess ?? Math.max(count.difference, 0),
    retained: count.retained ?? 0,
    // Counts saved before periods existed kept nothing back.
    handedOver: count.handedOver ?? count.counted,
    note: count.note,
    // Counts saved before approvals existed were final.
    status: count.status ?? 'approved',
    takings: Object.fromEntries(PAYMENT_METHODS.map((method) => [method, count.takings?.[method] ?? 0])),
    review: count.reviewedAt
      ? {
          by: { id: String(count.reviewedBy), name: count.reviewedByName },
          at: count.reviewedAt,
          note: count.reviewNote,
        }
      : null,
    postings: (count.postings ?? []).map(({ method, account, accountName, amount }) => ({
      method,
      account: { id: String(account), name: accountName },
      amount,
    })),
    createdAt: count.createdAt,
  };
}

const CashCount = model('CashCount', cashCountSchema);

module.exports = { CashCount, CASH_COUNT_STATUSES, NOTE_VALUES, toPublicCashCount };
