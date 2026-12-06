const { Schema, model } = require('mongoose');
const { UNIT_TYPES } = require('./Product');

const SALE_STATUSES = Object.freeze(['completed', 'voided']);
// One method per bill. Sales saved before payment methods existed have none and count as cash.
const PAYMENT_METHODS = Object.freeze(['cash', 'jazzcash', 'easypaisa', 'bank', 'card']);

/** One sold line. Money is in paisa and quantities are in base units (g, ml, pcs). */
const saleItemSchema = new Schema({
  product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  name: { type: String, required: true },
  unitType: { type: String, enum: UNIT_TYPES, required: true },
  // Set only for unit lines (a variant, promo barcode or box).
  unitId: { type: Schema.Types.ObjectId, default: null },
  unitLabel: { type: String, default: null },
  barcode: { type: String, default: null },
  count: { type: Number, default: null },
  quantity: { type: Number, required: true },
  unitPrice: { type: Number, required: true },
  lineTotal: { type: Number, required: true },
  lineCost: { type: Number, required: true },
  returnedQuantity: { type: Number, default: 0 },
});

const returnItemSchema = new Schema(
  {
    lineId: { type: Schema.Types.ObjectId, required: true },
    quantity: { type: Number, required: true },
    refund: { type: Number, required: true },
    // Cost of the returned quantity, used by the gross profit report.
    cost: { type: Number, required: true },
    restock: { type: Boolean, required: true },
  },
  { _id: false },
);

const saleReturnSchema = new Schema({
  items: { type: [returnItemSchema], required: true },
  refundTotal: { type: Number, required: true },
  reason: { type: String, required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  createdByName: { type: String, required: true },
  createdAt: { type: Date, required: true },
  // Part of the refund taken off the customer's khata instead of paid in cash.
  creditRefund: { type: Number, default: 0 },
});

const saleVoidSchema = new Schema(
  {
    at: { type: Date, required: true },
    by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    byName: { type: String, required: true },
    reason: { type: String, required: true },
    // Credit taken back off the customer's khata; the rest of the total is refunded in cash.
    creditReversed: { type: Number, default: 0 },
  },
  { _id: false },
);

/** A completed till sale. Returns are embedded because they always belong to one sale. */
const saleSchema = new Schema(
  {
    invoiceNo: { type: String, required: true, unique: true },
    clientRequestId: { type: String, required: true, unique: true },
    cashier: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    cashierName: { type: String, required: true },
    items: { type: [saleItemSchema], required: true },
    subtotal: { type: Number, required: true },
    discount: { type: Number, default: 0 },
    roundOff: { type: Number, default: 0 },
    total: { type: Number, required: true },
    // A non-cash bill records 0 cash received and 0 change; refunds go back by the same method.
    paymentMethod: { type: String, enum: PAYMENT_METHODS, default: 'cash' },
    paymentReference: { type: String, default: null },
    cashReceived: { type: Number, required: true },
    change: { type: Number, required: true },
    status: { type: String, enum: SALE_STATUSES, default: 'completed' },
    void: { type: saleVoidSchema, default: null },
    returns: { type: [saleReturnSchema], default: [] },
    // Khata: the part of the total the customer owes, and their balance right after the sale.
    customer: { type: Schema.Types.ObjectId, ref: 'Customer', default: null },
    customerName: { type: String, default: null },
    creditAmount: { type: Number, default: 0 },
    customerBalance: { type: Number, default: null },
  },
  { timestamps: true },
);

saleSchema.index({ createdAt: -1 });
saleSchema.index({ cashier: 1, createdAt: -1 });
saleSchema.index({ status: 1, createdAt: -1 });
// The refunds report filters by return date; sales without returns stay out of it.
saleSchema.index({ 'returns.createdAt': 1 }, { sparse: true });
// Khata statements.
saleSchema.index({ customer: 1, createdAt: 1 });

const toUserRef = (id, name) => ({ id: String(id), name });

function toPublicSaleItem(item, includeCost) {
  return {
    id: String(item._id),
    productId: String(item.product),
    name: item.name,
    unitType: item.unitType,
    unitId: item.unitId ? String(item.unitId) : null,
    unitLabel: item.unitLabel ?? null,
    barcode: item.barcode ?? null,
    count: item.count ?? null,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    lineTotal: item.lineTotal,
    returnedQuantity: item.returnedQuantity,
    ...(includeCost ? { lineCost: item.lineCost } : {}),
  };
}

function toPublicReturn(saleReturn) {
  return {
    id: String(saleReturn._id),
    items: saleReturn.items.map((item) => ({
      lineId: String(item.lineId),
      quantity: item.quantity,
      refund: item.refund,
      restock: item.restock,
    })),
    refundTotal: saleReturn.refundTotal,
    creditRefund: saleReturn.creditRefund ?? 0,
    reason: saleReturn.reason,
    createdBy: toUserRef(saleReturn.createdBy, saleReturn.createdByName),
    createdAt: saleReturn.createdAt,
  };
}

/** Full sale for the detail view and receipts. `lineCost` only for users who may see cost. */
function toPublicSale(sale, { includeCost = false } = {}) {
  return {
    id: String(sale._id),
    invoiceNo: sale.invoiceNo,
    cashier: toUserRef(sale.cashier, sale.cashierName),
    items: sale.items.map((item) => toPublicSaleItem(item, includeCost)),
    subtotal: sale.subtotal,
    discount: sale.discount,
    roundOff: sale.roundOff,
    total: sale.total,
    paymentMethod: sale.paymentMethod ?? 'cash',
    paymentReference: sale.paymentReference ?? null,
    cashReceived: sale.cashReceived,
    change: sale.change,
    status: sale.status,
    void: sale.void
      ? {
          at: sale.void.at,
          by: toUserRef(sale.void.by, sale.void.byName),
          reason: sale.void.reason,
          creditReversed: sale.void.creditReversed ?? 0,
        }
      : null,
    returns: sale.returns.map(toPublicReturn),
    customer: sale.customer ? toUserRef(sale.customer, sale.customerName) : null,
    creditAmount: sale.creditAmount ?? 0,
    customerBalance: sale.customerBalance ?? null,
    createdAt: sale.createdAt,
  };
}

/** Row of the sales list. */
function toPublicSaleSummary(sale) {
  return {
    id: String(sale._id),
    invoiceNo: sale.invoiceNo,
    cashier: toUserRef(sale.cashier, sale.cashierName),
    itemCount: sale.items.length,
    total: sale.total,
    paymentMethod: sale.paymentMethod ?? 'cash',
    status: sale.status,
    createdAt: sale.createdAt,
  };
}

const Sale = model('Sale', saleSchema);

module.exports = {
  Sale,
  SALE_STATUSES,
  PAYMENT_METHODS,
  toPublicSale,
  toPublicReturn,
  toPublicSaleSummary,
};
