const { Schema, model } = require('mongoose');

/** A shop customer who can buy on khata (credit). */
const customerSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    // Left out (not '') when unknown, so the unique index skips it.
    phone: { type: String, trim: true, maxlength: 40 },
    address: { type: String, trim: true, maxlength: 300, default: '' },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    // Most the customer may owe (paisa); 0 means no credit at all.
    creditLimit: { type: Number, required: true, min: 0, default: 0 },
    // What the customer owes (paisa). Changed only with $inc inside a transaction.
    balance: { type: Number, required: true, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

customerSchema.index({ name: 1 });
customerSchema.index(
  { phone: 1 },
  { unique: true, partialFilterExpression: { phone: { $type: 'string' } } },
);

function toPublicCustomer(customer) {
  return {
    id: String(customer._id),
    name: customer.name,
    phone: customer.phone ?? '',
    address: customer.address,
    notes: customer.notes,
    creditLimit: customer.creditLimit,
    balance: customer.balance,
    isActive: customer.isActive,
    createdAt: customer.createdAt,
  };
}

const Customer = model('Customer', customerSchema);

module.exports = { Customer, toPublicCustomer };
