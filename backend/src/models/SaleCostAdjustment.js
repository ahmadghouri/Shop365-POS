const { Schema, model } = require('mongoose');

/**
 * `settled`: at the actual cost of the stock that came in. `closed`: stock came back or was
 * found, so the provisional cost stands. `cancelled`: the sale was voided or the pieces returned.
 */
const SALE_COST_ADJUSTMENT_KINDS = Object.freeze(['settled', 'closed', 'cancelled']);

/**
 * Append-only record of resolving `quantity` of a pending cost; never updated. `amount` (signed
 * paisa) was added to the sale line's `costAdjustment`; unit costs are per price unit.
 */
const saleCostAdjustmentSchema = new Schema(
  {
    pending: { type: Schema.Types.ObjectId, ref: 'PendingCost', required: true },
    sale: { type: Schema.Types.ObjectId, ref: 'Sale', required: true },
    invoiceNo: { type: String, required: true },
    lineId: { type: Schema.Types.ObjectId, required: true },
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    fromUnitCost: { type: Number, required: true, min: 0 },
    toUnitCost: { type: Number, required: true, min: 0 },
    amount: { type: Number, required: true },
    kind: { type: String, enum: SALE_COST_ADJUSTMENT_KINDS, required: true },
    // The stock movement's ref, e.g. `{ kind: 'purchase_order', id, label: 'PO-000001' }`.
    source: {
      kind: { type: String, required: true },
      id: { type: Schema.Types.ObjectId, default: null },
      label: { type: String, default: '' },
    },
    // Null for records the pending-cost backfill script made.
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

saleCostAdjustmentSchema.index({ sale: 1 });
saleCostAdjustmentSchema.index({ product: 1, createdAt: -1 });

function toPublicCostAdjustment(adjustment) {
  return {
    id: String(adjustment._id),
    lineId: String(adjustment.lineId),
    productName: adjustment.productName,
    quantity: adjustment.quantity,
    fromUnitCost: adjustment.fromUnitCost,
    toUnitCost: adjustment.toUnitCost,
    amount: adjustment.amount,
    kind: adjustment.kind,
    source: { kind: adjustment.source.kind, label: adjustment.source.label },
    createdAt: adjustment.createdAt,
  };
}

const SaleCostAdjustment = model('SaleCostAdjustment', saleCostAdjustmentSchema);

module.exports = { SaleCostAdjustment, toPublicCostAdjustment };
