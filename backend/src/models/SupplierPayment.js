const { Schema, model } = require('mongoose');

const PAYMENT_METHODS = Object.freeze(['cash']);
const PAYMENT_STATUSES = Object.freeze(['completed', 'voided']);

const supplierPaymentSchema = new Schema(
  {
    paymentNumber: { type: String, required: true, unique: true },
    supplier: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    amount: { type: Number, required: true, min: 1 },
    method: { type: String, enum: PAYMENT_METHODS, default: 'cash' },
    paidAt: { type: Date, required: true },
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
supplierPaymentSchema.index(
  { clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } } },
);

const toUserRef = (user) => (user ? { id: String(user._id), name: user.name } : null);

/** Expects `createdBy` populated with `name`. */
function toPublicPayment(payment) {
  return {
    id: String(payment._id),
    paymentNumber: payment.paymentNumber,
    supplierId: String(payment.supplier),
    amount: payment.amount,
    method: payment.method,
    paidAt: payment.paidAt,
    note: payment.note,
    status: payment.status,
    voidedAt: payment.voidedAt,
    voidReason: payment.voidReason,
    createdBy: toUserRef(payment.createdBy),
    createdAt: payment.createdAt,
  };
}

const SupplierPayment = model('SupplierPayment', supplierPaymentSchema);

module.exports = { SupplierPayment, toPublicPayment };
