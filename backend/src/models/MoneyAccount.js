const { Schema, model } = require('mongoose');
const { CASE_INSENSITIVE } = require('./Category');

const ACCOUNT_TYPES = Object.freeze(['cash', 'bank', 'wallet']);

/** Where the shop keeps money: the till, a bank or a mobile wallet. Deactivated, never deleted. */
const moneyAccountSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    type: { type: String, enum: ACCOUNT_TYPES, required: true },
    bankName: { type: String, trim: true, maxlength: 80, default: '' },
    accountTitle: { type: String, trim: true, maxlength: 120, default: '' },
    accountNumber: { type: String, trim: true, maxlength: 40, default: '' },
    openingBalance: { type: Number, required: true, min: 0, default: 0 },
    // Paisa, changed only by ledger entries ($inc in a transaction). May go below zero.
    balance: { type: Number, required: true, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collation: CASE_INSENSITIVE },
);

moneyAccountSchema.index({ name: 1 }, { unique: true, collation: CASE_INSENSITIVE });

function toPublicAccount(account) {
  return {
    id: String(account._id),
    name: account.name,
    type: account.type,
    bankName: account.bankName,
    accountTitle: account.accountTitle,
    accountNumber: account.accountNumber,
    openingBalance: account.openingBalance,
    balance: account.balance,
    isActive: account.isActive,
    createdAt: account.createdAt,
  };
}

const MoneyAccount = model('MoneyAccount', moneyAccountSchema);

module.exports = { MoneyAccount, ACCOUNT_TYPES, toPublicAccount };
