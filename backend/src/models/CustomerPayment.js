const { Schema, model } = require('mongoose');

const PAYMENT_METHODS = Object.freeze(['cash']);
const PAYMENT_STATUSES = Object.freeze(['completed', 'voided']);

/** Cash a customer paid against their khata balance. */
const customerPaymentSchema = new Schema(
  {
    paymentNumber: { type: String, required: true, unique: true },
    customer: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    amount: { type: Number, required: true, min: 1 },
    method: { type: String, enum: PAYMENT_METHODS, default: 'cash' },
    paidAt: { type: Date, required: true },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    status: { type: String, enum: PAYMENT_STATUSES, default: 'completed' },
    voidedAt: { type: Date, default: null },
    voidedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    voidReason: { type: String, trim: true, maxlength: 500, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    clientRequestId: { type: String, required: true, unique: true },
  },
  { timestamps: true },
);

customerPaymentSchema.index({ customer: 1, paidAt: -1 });
customerPaymentSchema.index({ customer: 1, voidedAt: 1 });

const toUserRef = (user) => (user ? { id: String(user._id), name: user.name } : null);

/** Expects `createdBy` populated with `name`. */
function toPublicCustomerPayment(payment) {
  return {
    id: String(payment._id),
    paymentNumber: payment.paymentNumber,
    customerId: String(payment.customer),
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

const CustomerPayment = model('CustomerPayment', customerPaymentSchema);

module.exports = { CustomerPayment, toPublicCustomerPayment };
