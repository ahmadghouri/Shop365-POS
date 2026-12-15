const { Schema, model } = require('mongoose');
const { toAttachmentRefs } = require('./Attachment');

const ENTRY_TYPES = Object.freeze([
  'opening',
  'money_in',
  'transfer_out',
  'transfer_in',
  'supplier_payment',
  'expense',
  'reversal',
  'sales',
  'processing',
]);
const ENTRY_STATUSES = Object.freeze(['completed', 'voided']);

// What the entry belongs to, e.g. `{ kind: 'supplier_payment', id, label: 'PAY-000001' }`.
const refSchema = new Schema(
  {
    kind: { type: String, required: true },
    id: { type: Schema.Types.ObjectId, required: true },
    label: { type: String, default: '' },
  },
  { _id: false, id: false },
);

/** Append-only ledger of a money account. `amount` is signed paisa: positive in, negative out. */
const accountEntrySchema = new Schema(
  {
    // Set on money in and moves; both sides of a move share one number.
    entryNumber: { type: String },
    account: { type: Schema.Types.ObjectId, ref: 'MoneyAccount', required: true },
    type: { type: String, enum: ENTRY_TYPES, required: true },
    amount: { type: Number, required: true },
    // The account balance right after this entry was posted.
    balanceAfter: { type: Number, required: true },
    occurredAt: { type: Date, required: true },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    ref: { type: refSchema, default: null },
    attachments: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    status: { type: String, enum: ENTRY_STATUSES, default: 'completed' },
    voidedAt: { type: Date, default: null },
    voidedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    voidReason: { type: String, trim: true, maxlength: 500, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    clientRequestId: { type: String },
  },
  { timestamps: true },
);

accountEntrySchema.index({ account: 1, occurredAt: 1, _id: 1 });
accountEntrySchema.index(
  { entryNumber: 1 },
  { partialFilterExpression: { entryNumber: { $type: 'string' } } },
);
accountEntrySchema.index(
  { clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } } },
);

const toUserRef = (user) => (user ? { id: String(user._id), name: user.name } : null);

/** Expects `createdBy` populated with `name` and `attachments` with `contentType`. */
function toPublicEntry(entry) {
  return {
    id: String(entry._id),
    entryNumber: entry.entryNumber ?? null,
    accountId: String(entry.account),
    type: entry.type,
    amount: entry.amount,
    occurredAt: entry.occurredAt,
    note: entry.note,
    ref: entry.ref && { kind: entry.ref.kind, id: String(entry.ref.id), label: entry.ref.label },
    attachments: toAttachmentRefs(entry.attachments),
    status: entry.status,
    voidedAt: entry.voidedAt,
    voidReason: entry.voidReason,
    createdBy: toUserRef(entry.createdBy),
    createdAt: entry.createdAt,
  };
}

const AccountEntry = model('AccountEntry', accountEntrySchema);

module.exports = { AccountEntry, toPublicEntry };
