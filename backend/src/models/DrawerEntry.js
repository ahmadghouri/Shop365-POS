const { Schema, model } = require('mongoose');
const { PAYMENT_METHODS } = require('./Sale');

const DRAWER_ENTRY_KINDS = Object.freeze([
  'sale',
  'sale_void',
  'refund',
  'khata_payment',
  'khata_payment_void',
]);

/**
 * Money a till user took in, or paid back (below zero), per payment method, in paisa. A cash
 * count claims the user's unclaimed entries, so each entry belongs to exactly one counting
 * period; a rejected count gives its entries back. Entries are never edited otherwise.
 */
const drawerEntrySchema = new Schema(
  {
    cashier: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    method: { type: String, enum: PAYMENT_METHODS, required: true },
    amount: { type: Number, required: true },
    kind: { type: String, enum: DRAWER_ENTRY_KINDS, required: true },
    // What the money belongs to, e.g. `{ kind: 'sale', id, label: 'INV-000001' }`.
    ref: {
      kind: { type: String, required: true },
      id: { type: Schema.Types.ObjectId, required: true },
      label: { type: String, required: true },
    },
    cashCount: { type: Schema.Types.ObjectId, ref: 'CashCount', default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

drawerEntrySchema.index({ cashier: 1, cashCount: 1 });
drawerEntrySchema.index({ cashCount: 1 });

const DrawerEntry = model('DrawerEntry', drawerEntrySchema);

module.exports = { DrawerEntry, DRAWER_ENTRY_KINDS };
