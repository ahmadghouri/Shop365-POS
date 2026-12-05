const { Schema, model } = require('mongoose');
const { LOCATIONS } = require('./Stock');
const { UNIT_TYPES } = require('./Product');

// Product name and unit type are snapshots, so old transfers read the same after edits.
const transferItemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    unitType: { type: String, enum: UNIT_TYPES, required: true },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false },
);

/** A completed warehouse <-> shop stock move. Created in the same transaction as its movements. */
const stockTransferSchema = new Schema(
  {
    transferNumber: { type: String, required: true, unique: true },
    from: { type: String, enum: LOCATIONS, required: true },
    to: { type: String, enum: LOCATIONS, required: true },
    items: { type: [transferItemSchema], required: true },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    clientRequestId: { type: String, required: true, unique: true },
  },
  { timestamps: true },
);

stockTransferSchema.index({ createdAt: -1 });

/** Public representation. `createdBy` must be populated with the user's name. */
function toPublicTransfer(transfer) {
  return {
    id: String(transfer._id),
    transferNumber: transfer.transferNumber,
    from: transfer.from,
    to: transfer.to,
    items: transfer.items.map((item) => ({
      productId: String(item.product),
      productName: item.productName,
      unitType: item.unitType,
      quantity: item.quantity,
    })),
    note: transfer.note,
    createdBy: { id: String(transfer.createdBy._id), name: transfer.createdBy.name },
    createdAt: transfer.createdAt,
  };
}

const StockTransfer = model('StockTransfer', stockTransferSchema);

module.exports = { StockTransfer, toPublicTransfer };
