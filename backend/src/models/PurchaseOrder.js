const { Schema, model } = require('mongoose');
const { UNIT_TYPES } = require('./Product');
const { LOCATIONS } = require('./Stock');

const PO_STATUSES = Object.freeze(['draft', 'ordered', 'received', 'cancelled']);

/** One ordered product. Quantities are base units; costs are paisa per price unit. */
const purchaseOrderItemSchema = new Schema({
  product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  productName: { type: String, required: true },
  unitType: { type: String, enum: UNIT_TYPES, required: true },
  quantity: { type: Number, required: true, min: 1 },
  unitCost: { type: Number, required: true, min: 0 },
  // Destination: the shop for shopOnly products, otherwise the warehouse.
  location: { type: String, enum: LOCATIONS, required: true },
  receivedQuantity: { type: Number, default: null },
  receivedUnitCost: { type: Number, default: null },
  expiryDate: { type: Date, default: null },
});

/** A purchase order. The receipt is embedded: receiving fills the `received*` fields. */
const purchaseOrderSchema = new Schema(
  {
    poNumber: { type: String, required: true, unique: true },
    supplier: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    supplierName: { type: String, required: true },
    status: { type: String, enum: PO_STATUSES, default: 'draft' },
    items: { type: [purchaseOrderItemSchema], required: true },
    orderTotal: { type: Number, required: true },
    receivedTotal: { type: Number, default: null },
    supplierInvoiceNo: { type: String, trim: true, maxlength: 60, default: '' },
    expectedDate: { type: Date, default: null },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    orderedAt: { type: Date, default: null },
    receivedAt: { type: Date, default: null },
    receivedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
  },
  { timestamps: true },
);

purchaseOrderSchema.index({ status: 1, createdAt: -1 });
purchaseOrderSchema.index({ supplier: 1, createdAt: -1 });
// Supplier statements read received orders by date.
purchaseOrderSchema.index(
  { supplier: 1, receivedAt: 1 },
  { partialFilterExpression: { status: 'received' } },
);

const toUserRef = (user) => (user ? { id: String(user._id), name: user.name } : null);

function toPublicPurchaseOrderItem(item) {
  return {
    id: String(item._id),
    productId: String(item.product),
    productName: item.productName,
    unitType: item.unitType,
    quantity: item.quantity,
    unitCost: item.unitCost,
    receivedQuantity: item.receivedQuantity,
    receivedUnitCost: item.receivedUnitCost,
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
    items: order.items.map(toPublicPurchaseOrderItem),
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

module.exports = { PurchaseOrder, PO_STATUSES, toPublicPurchaseOrder };
