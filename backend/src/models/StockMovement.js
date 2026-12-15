const { Schema, model } = require('mongoose');
const { LOCATIONS } = require('./Stock');

const MOVEMENT_TYPES = Object.freeze([
  'opening',
  'adjustment',
  'transfer_out',
  'transfer_in',
  'purchase_receive',
  'sale',
  'sale_void',
  'sale_return',
  'convert_out',
  'convert_in',
  'supplier_return',
  'expense',
  'expense_void',
  'processing_out',
  'processing_in',
  'processing_return',
]);

const ADJUSTMENT_REASONS = Object.freeze([
  'opening_stock',
  'stock_in',
  'wastage',
  'damage',
  'expiry',
  'count_correction',
  'other',
]);

// An adjustment movement is its own document, so at most one per request id (idempotency).
const ADJUSTMENT_TYPES = Object.freeze(['opening', 'adjustment']);

/** Append-only stock ledger. `quantity` is signed; `balanceAfter` is the quantity after it. */
const stockMovementSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true, trim: true },
    location: { type: String, enum: LOCATIONS, required: true },
    type: { type: String, enum: MOVEMENT_TYPES, required: true },
    quantity: {
      type: Number,
      required: true,
      validate: {
        validator: (value) => Number.isInteger(value) && value !== 0,
        message: 'Quantity must be a non-zero integer',
      },
    },
    balanceAfter: { type: Number, required: true },
    unitCost: { type: Number, min: 0 },
    reason: { type: String, enum: ADJUSTMENT_REASONS },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    ref: {
      kind: { type: String },
      id: { type: Schema.Types.ObjectId },
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    clientRequestId: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

stockMovementSchema.index({ createdAt: -1 });
stockMovementSchema.index({ product: 1, createdAt: -1 });
stockMovementSchema.index(
  { clientRequestId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      clientRequestId: { $type: 'string' },
      type: { $in: ADJUSTMENT_TYPES },
    },
  },
);

/** Public shape. Populate `createdBy` with the user's name. `unitCost` only with `includeCost`. */
function toPublicMovement(movement, { includeCost = false } = {}) {
  const { createdBy, ref } = movement;
  return {
    id: String(movement._id),
    product: {
      id: String(movement.product._id),
      name: movement.productName,
      unitType: movement.product.unitType,
    },
    location: movement.location,
    type: movement.type,
    quantity: movement.quantity,
    balanceAfter: movement.balanceAfter,
    ...(includeCost ? { unitCost: movement.unitCost ?? null } : {}),
    reason: movement.reason ?? null,
    note: movement.note,
    ref: ref?.kind ? { kind: ref.kind, id: String(ref.id) } : null,
    createdBy: { id: String(createdBy._id), name: createdBy.name ?? null },
    createdAt: movement.createdAt,
  };
}

const StockMovement = model('StockMovement', stockMovementSchema);

module.exports = { StockMovement, MOVEMENT_TYPES, ADJUSTMENT_REASONS, toPublicMovement };
