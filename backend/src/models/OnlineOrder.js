const { Schema, model } = require('mongoose');

// Shop365 statuses (docs/ONLINE-STORE-FLOW.md section 5).
const ONLINE_ORDER_STATUSES = Object.freeze([
  'pending',
  'confirmed',
  'preparing',
  'picked_up',
  'out_for_delivery',
  'delivered',
  'cancelled',
]);
// Still being handled by the shop or a rider.
const OPEN_STATUSES = Object.freeze(['pending', 'confirmed', 'preparing', 'picked_up', 'out_for_delivery']);
// Shop365 payment methods (guide 5.4). Each has an online money account (4.6); others use the default.
const ONLINE_PAYMENT_METHODS = Object.freeze(['cash_on_delivery', 'jazzcash', 'meezan_bank']);

const itemSchema = new Schema(
  {
    shop365ItemId: { type: String, required: true },
    shop365ProductId: { type: String, required: true },
    shop365SizeId: { type: String, default: null },
    title: { type: String, default: '' },
    sizeName: { type: String, default: null },
    posRef: { type: String, default: null },
    quantity: { type: Number, required: true },
    unitPrice: { type: Number, required: true },
    lineTotal: { type: Number, required: true },
    extras: { type: [{ name: String, price: Number, _id: false }], default: [] },
    // The POS product and size from `posRef`; null when the item is not linked.
    product: { type: Schema.Types.ObjectId, ref: 'Product', default: null },
    unit: { type: Schema.Types.ObjectId, default: null },
    // Base units (pieces, grams or ml) this line takes from the shop stock.
    baseQuantity: { type: Number, default: 0 },
  },
  { _id: false },
);

/**
 * A Shop365 order of this shop, as the POS last pulled it (docs/ONLINE-STORE-FLOW.md 4.4).
 * Money in paisa. Shop365 owns the order; the POS keeps a copy and asks Shop365 to change it.
 */
const onlineOrderSchema = new Schema(
  {
    shop365Id: { type: String, required: true, unique: true },
    number: { type: String, required: true },
    status: { type: String, enum: ONLINE_ORDER_STATUSES, required: true },
    placedAt: { type: Date, required: true },
    // Shop365's `updated_at`: an older copy never overwrites a newer one.
    remoteUpdatedAt: { type: Date, required: true },
    customer: {
      type: new Schema({ name: String, phone: String, address: String }, { _id: false }),
      default: () => ({}),
    },
    deliveryMode: { type: String, default: null },
    deliveryFee: { type: Number, default: 0 },
    voucherDiscount: { type: Number, default: 0 },
    total: { type: Number, required: true },
    paymentMethod: { type: String, default: 'cash_on_delivery' },
    items: { type: [itemSchema], default: [] },
    statusHistory: { type: [{ status: String, at: Date, _id: false }], default: [] },
    cancelReason: { type: String, default: null },
    // The rider Shop365 has on the order (the shop's own or a platform rider); null when none.
    rider: {
      type: new Schema(
        { shop365Id: String, name: String, phone: String, stage: String },
        { _id: false },
      ),
      default: null,
    },
    // Phase 4: the POS sale made when the order was delivered. Until then its items are held.
    sale: { type: Schema.Types.ObjectId, ref: 'Sale', default: null },
    saleInvoiceNo: { type: String, default: null },
    // Why the last try to make the sale failed (for example an inactive money account); retried
    // on every sync cycle until it works.
    saleError: {
      type: new Schema({ code: String, message: String, at: Date }, { _id: false }),
      default: null,
    },
  },
  { timestamps: true },
);

onlineOrderSchema.index({ status: 1, placedAt: -1 });
onlineOrderSchema.index({ placedAt: -1 });
onlineOrderSchema.index({ 'items.product': 1, status: 1 });
onlineOrderSchema.index({ status: 1, sale: 1 });

const OnlineOrder = model('OnlineOrder', onlineOrderSchema);

module.exports = { OnlineOrder, ONLINE_ORDER_STATUSES, OPEN_STATUSES, ONLINE_PAYMENT_METHODS };
