const { Schema, model } = require('mongoose');
const { toAttachmentRefs } = require('./Attachment');
const { ACCOUNT_TYPES } = require('./MoneyAccount');

const PAYMENT_STATUSES = Object.freeze(['completed', 'voided']);

const supplierPaymentSchema = new Schema(
  {
    paymentNumber: { type: String, required: true, unique: true },
    supplier: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    amount: { type: Number, required: true, min: 1 },
    // Where the money came from. Payments made before money accounts have none and stay cash.
    account: { type: Schema.Types.ObjectId, ref: 'MoneyAccount', default: null },
    // The account's type when the payment was made.
    method: { type: String, enum: ACCOUNT_TYPES, default: 'cash' },
    paidAt: { type: Date, required: true },
    // The supplier's account the money went to, or who took the cash.
    paidTo: { type: String, trim: true, maxlength: 200, default: '' },
    // Transaction id or cheque number.
    reference: { type: String, trim: true, maxlength: 100, default: '' },
    // The supplier's order the payment is for.
    purchaseOrder: { type: Schema.Types.ObjectId, ref: 'PurchaseOrder', default: null },
    attachments: [{ type: Schema.Types.ObjectId, ref: 'Attachment' }],
    note: { type: String, trim: true, maxlength: 500, default: '' },
    status: { type: String, enum: PAYMENT_STATUSES, default: 'completed' },
    voidedAt: { type: Date, default: null },
    voidedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    voidReason: { type: String, trim: true, maxlength: 500, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    // Absent on payments made while receiving a purchase order.
    clientRequestId: { type: String },
  },
  { timestamps: true },
);

supplierPaymentSchema.index({ supplier: 1, paidAt: -1 });
supplierPaymentSchema.index({ supplier: 1, voidedAt: 1 });
supplierPaymentSchema.index({ paidAt: -1 });
supplierPaymentSchema.index({ account: 1, paidAt: -1 });
supplierPaymentSchema.index(
  { clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } } },
);

/** What `toPublicPayment` needs populated. */
const PAYMENT_REFS = Object.freeze([
  { path: 'createdBy', select: 'name' },
  { path: 'account', select: 'name type' },
  { path: 'purchaseOrder', select: 'poNumber' },
  { path: 'attachments', select: 'contentType' },
]);

const toUserRef = (user) => (user ? { id: String(user._id), name: user.name } : null);

/** Expects the `PAYMENT_REFS` populated. `supplier` may be populated too. */
function toPublicPayment(payment) {
  const { account, purchaseOrder } = payment;
  return {
    id: String(payment._id),
    paymentNumber: payment.paymentNumber,
    supplierId: String(payment.supplier._id),
    amount: payment.amount,
    account: account ? { id: String(account._id), name: account.name, type: account.type } : null,
    method: payment.method,
    paidAt: payment.paidAt,
    paidTo: payment.paidTo ?? '',
    reference: payment.reference ?? '',
    purchaseOrder: purchaseOrder
      ? { id: String(purchaseOrder._id), poNumber: purchaseOrder.poNumber }
      : null,
    attachments: toAttachmentRefs(payment.attachments),
    note: payment.note,
    status: payment.status,
    voidedAt: payment.voidedAt,
    voidReason: payment.voidReason,
    createdBy: toUserRef(payment.createdBy),
    createdAt: payment.createdAt,
  };
}

const SupplierPayment = model('SupplierPayment', supplierPaymentSchema);

module.exports = { SupplierPayment, PAYMENT_REFS, toPublicPayment };
