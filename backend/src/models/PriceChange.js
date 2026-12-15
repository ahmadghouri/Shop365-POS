const { Schema, model } = require('mongoose');
const { UNIT_TYPES } = require('./Product');

/** One changed price in paisa: the product's sale price (no unit) or one unit's fixed price. */
const priceChangeItemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    unitType: { type: String, enum: UNIT_TYPES, required: true },
    unitId: { type: Schema.Types.ObjectId, default: null },
    unitLabel: { type: String, default: null },
    from: { type: Number, required: true, min: 0 },
    to: { type: Number, required: true, min: 1 },
  },
  { _id: false },
);

/** Prices of several products changed together from the Price change page. */
const priceChangeSchema = new Schema(
  {
    number: { type: String, required: true, unique: true },
    items: { type: [priceChangeItemSchema] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdByName: { type: String, required: true },
    clientRequestId: { type: String, required: true, unique: true },
  },
  { timestamps: true },
);

function toPublicPriceChange(change) {
  return {
    id: String(change._id),
    number: change.number,
    items: change.items.map((item) => ({
      productId: String(item.product),
      productName: item.productName,
      unitType: item.unitType,
      unitId: item.unitId ? String(item.unitId) : null,
      unitLabel: item.unitLabel ?? null,
      from: item.from,
      to: item.to,
    })),
    createdBy: { id: String(change.createdBy), name: change.createdByName },
    createdAt: change.createdAt,
  };
}

const PriceChange = model('PriceChange', priceChangeSchema);

module.exports = { PriceChange, toPublicPriceChange };
