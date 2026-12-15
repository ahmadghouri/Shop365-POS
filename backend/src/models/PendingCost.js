const { Schema, model } = require('mongoose');
const { UNIT_TYPES } = require('./Product');

// `open` waits for stock; the others say how the last of it was resolved (see SaleCostAdjustment).
const PENDING_COST_STATUSES = Object.freeze(['open', 'settled', 'closed', 'cancelled']);

/**
 * The part of a sale line sold beyond the product's total stock (base units). Its `lineCost`
 * used `provisionalUnitCost` (the avgCost then, per price unit); stock coming in later resolves
 * it, oldest sale first. Per product, the open `remaining` adds up to the stock below zero.
 */
const pendingCostSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    unitType: { type: String, enum: UNIT_TYPES, required: true },
    sale: { type: Schema.Types.ObjectId, ref: 'Sale', required: true },
    invoiceNo: { type: String, required: true },
    lineId: { type: Schema.Types.ObjectId, required: true },
    // The sale's `createdAt`: the date its cost counts on, and the FIFO order.
    soldAt: { type: Date, required: true },
    quantity: { type: Number, required: true, min: 1 },
    remaining: { type: Number, required: true, min: 0 },
    provisionalUnitCost: { type: Number, required: true, min: 0 },
    status: { type: String, enum: PENDING_COST_STATUSES, default: 'open' },
  },
  { timestamps: true },
);

// One per sale line.
pendingCostSchema.index({ sale: 1, lineId: 1 }, { unique: true });
// A product's open rows, oldest sale first.
pendingCostSchema.index({ product: 1, status: 1, soldAt: 1, _id: 1 });

const PendingCost = model('PendingCost', pendingCostSchema);

module.exports = { PendingCost };
