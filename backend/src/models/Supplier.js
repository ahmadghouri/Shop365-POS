const { Schema, model } = require('mongoose');

const supplierSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 40, default: '' },
    address: { type: String, trim: true, maxlength: 300, default: '' },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    isActive: { type: Boolean, default: true },
    openingBalance: { type: Number, required: true, min: 0, default: 0 },
    // What we owe the supplier (paisa). Changed only with $inc inside a transaction.
    balance: { type: Number, required: true, default: 0 },
  },
  { timestamps: true },
);

supplierSchema.index({ name: 1 });

function toPublicSupplier(supplier) {
  return {
    id: String(supplier._id),
    name: supplier.name,
    phone: supplier.phone,
    address: supplier.address,
    notes: supplier.notes,
    isActive: supplier.isActive,
    openingBalance: supplier.openingBalance,
    balance: supplier.balance,
    createdAt: supplier.createdAt,
  };
}

const Supplier = model('Supplier', supplierSchema);

module.exports = { Supplier, toPublicSupplier };
