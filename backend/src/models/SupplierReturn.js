const { Schema, model } = require('mongoose');
const { UNIT_TYPES } = require('./Product');
const { LOCATIONS } = require('./Stock');

/** One returned product. Quantity in base units; cost in paisa per price unit. */
const returnItemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    unitType: { type: String, enum: UNIT_TYPES, required: true },
    quantity: { type: Number, required: true, min: 1 },
    unitCost: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

/** Goods sent back to a supplier (a debit note). Its total lowers what we owe them. */
const supplierReturnSchema = new Schema(
  {
    returnNumber: { type: String, required: true, unique: true },
    supplier: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    supplierName: { type: String, required: true },
    location: { type: String, enum: LOCATIONS, required: true },
    items: { type: [returnItemSchema], required: true },
    total: { type: Number, required: true, min: 0 },
    reason: { type: String, trim: true, maxlength: 500, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    clientRequestId: { type: String, required: true, unique: true },
  },
  { timestamps: true },
);

// Supplier statements and return lists read a supplier's returns by date.
supplierReturnSchema.index({ supplier: 1, createdAt: -1 });

/** Expects `createdBy` populated with `name`. */
function toPublicSupplierReturn(supplierReturn) {
  return {
    id: String(supplierReturn._id),
    returnNumber: supplierReturn.returnNumber,
    supplier: { id: String(supplierReturn.supplier), name: supplierReturn.supplierName },
    location: supplierReturn.location,
    items: supplierReturn.items.map((item) => ({
      productId: String(item.product),
      productName: item.productName,
      unitType: item.unitType,
      quantity: item.quantity,
      unitCost: item.unitCost,
    })),
    total: supplierReturn.total,
    reason: supplierReturn.reason,
    createdBy: { id: String(supplierReturn.createdBy._id), name: supplierReturn.createdBy.name },
    createdAt: supplierReturn.createdAt,
  };
}

const SupplierReturn = model('SupplierReturn', supplierReturnSchema);

module.exports = { SupplierReturn, toPublicSupplierReturn };
