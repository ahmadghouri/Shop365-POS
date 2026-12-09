const { Schema, model } = require('mongoose');
const { toAttachmentRefs } = require('./Attachment');
const { UNIT_TYPES } = require('./Product');
const { LOCATIONS } = require('./Stock');

const EXPENSE_STATUSES = Object.freeze(['completed', 'voided']);

// A product given from stock, valued at its average cost (per kg, L or piece) at that time.
const expenseItemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    unitType: { type: String, enum: UNIT_TYPES, required: true },
    location: { type: String, enum: LOCATIONS, required: true },
    quantity: { type: Number, required: true, min: 1 },
    unitCost: { type: Number, required: true, min: 0 },
    cost: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

/** Money paid out of an account and/or products given from stock, e.g. to the office or staff. */
const expenseSchema = new Schema(
  {
    expenseNumber: { type: String, required: true, unique: true },
    // The settings category at the time, kept as text.
    category: { type: String, required: true, trim: true, maxlength: 40 },
    paidTo: { type: String, required: true, trim: true, maxlength: 120 },
    amount: { type: Number, required: true, min: 0 },
    // Set when `amount` > 0, with the ledger entry that took the money out.
    account: { type: Schema.Types.ObjectId, ref: 'MoneyAccount', default: null },
    accountEntry: { type: Schema.Types.ObjectId, ref: 'AccountEntry', default: null },
    paidAt: { type: Date, required: true },
    reference: { type: String, trim: true, maxlength: 100, default: '' },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    items: { type: [expenseItemSchema], default: [] },
    itemsCost: { type: Number, required: true, min: 0, default: 0 },
    attachments: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    status: { type: String, enum: EXPENSE_STATUSES, default: 'completed' },
    voidedAt: { type: Date, default: null },
    voidedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    voidReason: { type: String, trim: true, maxlength: 500, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    clientRequestId: { type: String, required: true, unique: true },
  },
  { timestamps: true },
);

expenseSchema.index({ paidAt: -1, _id: -1 });

const toUserRef = (user) => (user ? { id: String(user._id), name: user.name } : null);

function toPublicItem(item, includeCost) {
  return {
    productId: String(item.product),
    productName: item.productName,
    unitType: item.unitType,
    location: item.location,
    quantity: item.quantity,
    ...(includeCost ? { unitCost: item.unitCost, cost: item.cost } : {}),
  };
}

/**
 * Expects `account` populated with `name type`, `createdBy` with `name` and `attachments` with
 * `contentType`. Costs only with `includeCost`.
 */
function toPublicExpense(expense, { includeCost = false } = {}) {
  const { account } = expense;
  return {
    id: String(expense._id),
    expenseNumber: expense.expenseNumber,
    category: expense.category,
    paidTo: expense.paidTo,
    amount: expense.amount,
    account: account && { id: String(account._id), name: account.name, type: account.type },
    paidAt: expense.paidAt,
    reference: expense.reference,
    note: expense.note,
    items: expense.items.map((item) => toPublicItem(item, includeCost)),
    ...(includeCost ? { itemsCost: expense.itemsCost } : {}),
    attachments: toAttachmentRefs(expense.attachments),
    status: expense.status,
    voidedAt: expense.voidedAt,
    voidReason: expense.voidReason,
    createdBy: toUserRef(expense.createdBy),
    createdAt: expense.createdAt,
  };
}

const Expense = model('Expense', expenseSchema);

module.exports = { Expense, EXPENSE_STATUSES, toPublicExpense };
