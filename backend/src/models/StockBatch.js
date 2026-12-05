const { Schema, model } = require('mongoose');
const { LOCATIONS } = require('./Stock');

/** Stock that came in with an expiry date. `quantity` is what remains; it is consumed FEFO. */
const stockBatchSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    location: { type: String, enum: LOCATIONS, required: true },
    expiryDate: { type: Date, required: true },
    quantity: { type: Number, required: true, min: 0 },
    receivedAt: { type: Date, required: true, default: Date.now },
    ref: {
      kind: { type: String },
      id: { type: Schema.Types.ObjectId },
    },
  },
  { timestamps: true },
);

stockBatchSchema.index({ product: 1, location: 1, expiryDate: 1 });
stockBatchSchema.index({ expiryDate: 1 });

/** Public shape. Populate `product` with its name. */
function toPublicBatch(batch) {
  return {
    id: String(batch._id),
    product: {
      id: String(batch.product._id),
      name: batch.product.name ?? null,
      unitType: batch.product.unitType,
    },
    location: batch.location,
    expiryDate: batch.expiryDate,
    quantity: batch.quantity,
    receivedAt: batch.receivedAt,
  };
}

const StockBatch = model('StockBatch', stockBatchSchema);

module.exports = { StockBatch, toPublicBatch };
