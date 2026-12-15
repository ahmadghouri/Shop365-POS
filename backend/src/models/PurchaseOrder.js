const { Schema, model } = require('mongoose');
const { UNIT_TYPES } = require('./Product');
const { LOCATIONS } = require('./Stock');

const PO_STATUSES = Object.freeze(['draft', 'ordered', 'received', 'cancelled']);
const PURCHASE_TAX_TYPES = Object.freeze(['percent', 'fixed']);
// `auto`: drafted by the system when stock ran low.
const PO_SOURCES = Object.freeze(['manual', 'auto']);

/** One ordered product. Quantities are base units; costs are paisa per price unit. */
const purchaseOrderItemSchema = new Schema({
  product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  productName: { type: String, required: true },
  // Set only for a pack line (a unit such as an offer pack), so purchases count per pack.
  unitId: { type: Schema.Types.ObjectId, default: null },
  unitLabel: { type: String, default: null },
  unitType: { type: String, enum: UNIT_TYPES, required: true },
  quantity: { type: Number, required: true, min: 1 },
  unitCost: { type: Number, required: true, min: 0 },
  // Destination: the shop for shopOnly products, otherwise the warehouse.
  location: { type: String, enum: LOCATIONS, required: true },
  receivedQuantity: { type: Number, default: null },
  receivedUnitCost: { type: Number, default: null },
  // Received but lost in transit ("kaat"): billed by the supplier, never stocked.
  kaatQuantity: { type: Number, default: 0 },
  // This line's share of the received taxes, in paisa; part of its landed cost.
  taxAmount: { type: Number, default: 0 },
  // This line's share of the received discount, in paisa; taken off its landed cost.
  discountAmount: { type: Number, default: 0 },
  expiryDate: { type: Date, default: null },
});

/** A tax on the supplier bill: percent in basis points (1750 = 17.5%) or fixed paisa, with its amount. */
const purchaseOrderTaxSchema = new Schema(
  {
    name: { type: String, required: true },
    type: { type: String, enum: PURCHASE_TAX_TYPES, required: true },
    value: { type: Number, required: true, min: 0 },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

/** A discount on the supplier bill, like a tax: percent in basis points or fixed paisa, with its amount. */
const purchaseOrderDiscountSchema = new Schema(
  {
    type: { type: String, enum: PURCHASE_TAX_TYPES, required: true },
    value: { type: Number, required: true, min: 0 },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

/** A purchase order. The receipt is embedded: receiving fills the `received*` fields. */
const purchaseOrderSchema = new Schema(
  {
    poNumber: { type: String, required: true, unique: true },
    supplier: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    supplierName: { type: String, required: true },
    status: { type: String, enum: PO_STATUSES, default: 'draft' },
    source: { type: String, enum: PO_SOURCES, default: 'manual' },
    items: { type: [purchaseOrderItemSchema], required: true },
    // Amounts are on the order subtotal until receiving, then on the received subtotal.
    taxes: { type: [purchaseOrderTaxSchema], default: [] },
    // Off the subtotal before the taxes, which apply to what is left. Same amount rule as taxes.
    discount: { type: purchaseOrderDiscountSchema, default: null },
    // Totals are after the discount and include the taxes.
    orderTotal: { type: Number, required: true },
    receivedTotal: { type: Number, default: null },
    supplierInvoiceNo: { type: String, trim: true, maxlength: 60, default: '' },
    expectedDate: { type: Date, default: null },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    // Empty on automatic drafts.
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      required() {
        return this.source !== 'auto';
      },
    },
    orderedAt: { type: Date, default: null },
    receivedAt: { type: Date, default: null },
    receivedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
  },
  { timestamps: true },
);

purchaseOrderSchema.index({ status: 1, createdAt: -1 });
purchaseOrderSchema.index({ supplier: 1, createdAt: -1 });
// Open orders of a product, so a low product is not drafted twice.
purchaseOrderSchema.index({ 'items.product': 1, status: 1 });
// Supplier statements read received orders by date.
purchaseOrderSchema.index(
  { supplier: 1, receivedAt: 1 },
  { partialFilterExpression: { status: 'received' } },
);

// Purchase history of a product, newest first.
purchaseOrderSchema.index(
  { 'items.product': 1, receivedAt: -1 },
  { partialFilterExpression: { status: 'received' } },
);

const toUserRef = (user) => (user ? { id: String(user._id), name: user.name } : null);

function toPublicPurchaseOrderItem(item) {
  return {
    id: String(item._id),
    productId: String(item.product),
    productName: item.productName,
    unitId: item.unitId ? String(item.unitId) : null,
    unitLabel: item.unitLabel ?? null,
    unitType: item.unitType,
    quantity: item.quantity,
    unitCost: item.unitCost,
    receivedQuantity: item.receivedQuantity,
    receivedUnitCost: item.receivedUnitCost,
    kaatQuantity: item.kaatQuantity ?? 0,
    taxAmount: item.taxAmount ?? 0,
    discountAmount: item.discountAmount ?? 0,
    location: item.location,
    expiryDate: item.expiryDate,
  };
}

/** Expects `createdBy` and `receivedBy` populated with `name`. */
function toPublicPurchaseOrder(order) {
  return {
    id: String(order._id),
    poNumber: order.poNumber,
    supplier: { id: String(order.supplier), name: order.supplierName },
    status: order.status,
    source: order.source ?? 'manual',
    items: order.items.map(toPublicPurchaseOrderItem),
    taxes: (order.taxes ?? []).map((tax) => ({
      name: tax.name,
      type: tax.type,
      value: tax.value,
      amount: tax.amount,
    })),
    discount: order.discount
      ? { type: order.discount.type, value: order.discount.value, amount: order.discount.amount }
      : null,
    orderTotal: order.orderTotal,
    receivedTotal: order.receivedTotal,
    supplierInvoiceNo: order.supplierInvoiceNo,
    expectedDate: order.expectedDate,
    notes: order.notes,
    createdBy: toUserRef(order.createdBy),
    orderedAt: order.orderedAt,
    receivedAt: order.receivedAt,
    receivedBy: toUserRef(order.receivedBy),
    cancelledAt: order.cancelledAt,
    createdAt: order.createdAt,
  };
}

const PurchaseOrder = model('PurchaseOrder', purchaseOrderSchema);

module.exports = { PurchaseOrder, PO_STATUSES, PURCHASE_TAX_TYPES, toPublicPurchaseOrder };
