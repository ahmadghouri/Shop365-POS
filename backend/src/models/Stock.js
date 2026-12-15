const { Schema, model } = require('mongoose');

const LOCATIONS = Object.freeze(['warehouse', 'shop']);

/**
 * On-hand base units of one product at one location. Only stock.service changes it.
 * Below zero only after a sale the cashier allowed past the stock; the next stock in fills it.
 */
const stockSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    location: { type: String, enum: LOCATIONS, required: true },
    quantity: { type: Number, default: 0 },
    lowStockThreshold: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);

stockSchema.index({ product: 1, location: 1 }, { unique: true });

const Stock = model('Stock', stockSchema);

module.exports = { Stock, LOCATIONS };
