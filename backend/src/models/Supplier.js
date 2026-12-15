const { Schema, model } = require('mongoose');

// A supplier's bank account or wallet, offered as "Paid to" when paying them.
const bankAccountSchema = new Schema(
  {
    bankName: { type: String, trim: true, maxlength: 80, default: '' },
    accountTitle: { type: String, trim: true, maxlength: 120, default: '' },
    accountNumber: { type: String, trim: true, maxlength: 40, default: '' },
  },
  { _id: false },
);

const supplierSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 40, default: '' },
    address: { type: String, trim: true, maxlength: 300, default: '' },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    bankAccounts: { type: [bankAccountSchema], default: [] },
    isActive: { type: Boolean, default: true },
    // Balance before using the system (paisa): below zero is an advance paid to them earlier.
    openingBalance: { type: Number, required: true, default: 0 },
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
    bankAccounts: (supplier.bankAccounts ?? []).map(({ bankName, accountTitle, accountNumber }) => ({
      bankName,
      accountTitle,
      accountNumber,
    })),
    isActive: supplier.isActive,
    openingBalance: supplier.openingBalance,
    balance: supplier.balance,
    createdAt: supplier.createdAt,
  };
}

const Supplier = model('Supplier', supplierSchema);

module.exports = { Supplier, toPublicSupplier };
