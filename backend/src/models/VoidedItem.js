const { Schema, model } = require('mongoose');
const { UNIT_TYPES } = require('./Product');

/**
 * How an item left a bill before payment: taken off the cart (`removed`), its quantity lowered
 * (`reduced`), the whole bill cleared (`cleared`) or a held bill deleted (`heldDeleted`).
 */
const VOID_KINDS = ['removed', 'reduced', 'cleared', 'heldDeleted'];

/**
 * An item taken off a bill at the till before payment, for spotting a cashier who scans an item,
 * takes the money and then removes it. Recorded by the till, also when it was offline.
 */
const voidedItemSchema = new Schema(
  {
    // The till's id for this void, so a resend is not recorded twice.
    clientId: { type: String, required: true, unique: true },
    kind: { type: String, enum: VOID_KINDS, required: true },
    // The bill's own request id: the sale it became, if any, has the same `clientRequestId`.
    billRequestId: { type: String, required: true, index: true },
    cashier: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    cashierName: { type: String, required: true },
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    unitType: { type: String, enum: UNIT_TYPES, required: true },
    unitId: { type: Schema.Types.ObjectId, default: null },
    unitLabel: { type: String, default: null },
    // Base units (g, ml, pcs) taken off; for a unit line also how many units.
    quantity: { type: Number, required: true, min: 1 },
    count: { type: Number, default: null },
    // What it was worth on the bill, in paisa, at the till's price.
    amount: { type: Number, required: true, min: 0 },
    voidedAt: { type: Date, required: true },
  },
  { timestamps: true },
);

voidedItemSchema.index({ voidedAt: -1, _id: -1 });
voidedItemSchema.index({ cashier: 1, voidedAt: -1 });

function toPublicVoidedItem(item, invoiceNo = null) {
  return {
    id: String(item._id),
    kind: item.kind,
    cashier: { id: String(item.cashier), name: item.cashierName },
    productId: String(item.product),
    productName: item.productName,
    unitType: item.unitType,
    unitId: item.unitId ? String(item.unitId) : null,
    unitLabel: item.unitLabel ?? null,
    quantity: item.quantity,
    count: item.count ?? null,
    amount: item.amount,
    voidedAt: item.voidedAt,
    // The receipt of the sale the bill became; null when it was never sold.
    invoiceNo,
  };
}

const VoidedItem = model('VoidedItem', voidedItemSchema);

module.exports = { VoidedItem, VOID_KINDS, toPublicVoidedItem };
