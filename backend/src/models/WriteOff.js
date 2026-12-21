const { Schema, model } = require('mongoose');
const { lineTotal } = require('../lib/pricing');
const { LOCATIONS } = require('./Stock');
const { UNIT_TYPES } = require('./Product');

// pending: waits for a manager or the owner; only approval takes the stock out.
// reversed: an approval the owner undid; the stock went back.
const WRITE_OFF_STATUSES = Object.freeze(['pending', 'approved', 'rejected', 'cancelled', 'reversed']);
// Stock that left without a sale: wastage (dead), damage and expiry.
const WRITE_OFF_REASONS = Object.freeze(['wastage', 'damage', 'expiry']);

// Product name and unit type are snapshots. `unitCost` (avg cost per price unit) is set on
// approval, so the loss keeps the cost of that moment.
const writeOffItemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    unitType: { type: String, enum: UNIT_TYPES, required: true },
    location: { type: String, enum: LOCATIONS, required: true },
    quantity: { type: Number, required: true, min: 1 },
    reason: { type: String, enum: WRITE_OFF_REASONS, required: true },
    // An expired batch removed from the Expiry page, with its date as a snapshot.
    batch: { type: Schema.Types.ObjectId, ref: 'StockBatch', default: null },
    expiryDate: { type: Date, default: null },
    unitCost: { type: Number, min: 0, default: null },
  },
  { _id: false },
);

/**
 * Stock to take out as wastage, damage or expiry. Anyone signed in asks; a manager or the
 * owner approves (a manager never their own), and only then does the stock move.
 */
const writeOffSchema = new Schema(
  {
    writeOffNumber: { type: String, required: true, unique: true },
    status: { type: String, enum: WRITE_OFF_STATUSES, default: 'pending' },
    items: { type: [writeOffItemSchema], required: true },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdByName: { type: String, required: true },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedByName: { type: String, default: null },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, trim: true, maxlength: 500, default: '' },
    reversedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reversedByName: { type: String, default: null },
    reversedAt: { type: Date, default: null },
    reverseNote: { type: String, trim: true, maxlength: 500, default: '' },
    clientRequestId: { type: String, required: true, unique: true },
  },
  { timestamps: true },
);

writeOffSchema.index({ status: 1, createdAt: -1 });
writeOffSchema.index({ createdBy: 1, createdAt: -1 });
// Stock loss report: approved write-offs by approval date.
writeOffSchema.index({ status: 1, reviewedAt: 1 });

/** Value of the items at their approval cost, or null before approval. */
function totalCostOf(items) {
  if (items.some((item) => item.unitCost === null)) {
    return null;
  }
  return items.reduce(
    (sum, item) => sum + lineTotal(item.quantity, item.unitCost, item.unitType),
    0,
  );
}

/** Public representation. Costs only with `includeCost`. */
function toPublicWriteOff(writeOff, { includeCost = false } = {}) {
  return {
    id: String(writeOff._id),
    writeOffNumber: writeOff.writeOffNumber,
    status: writeOff.status,
    items: writeOff.items.map((item) => ({
      productId: String(item.product),
      productName: item.productName,
      unitType: item.unitType,
      location: item.location,
      quantity: item.quantity,
      reason: item.reason,
      batchId: item.batch ? String(item.batch) : null,
      expiryDate: item.expiryDate,
      ...(includeCost ? { unitCost: item.unitCost } : {}),
    })),
    ...(includeCost ? { totalCost: totalCostOf(writeOff.items) } : {}),
    note: writeOff.note,
    createdBy: { id: String(writeOff.createdBy), name: writeOff.createdByName },
    reviewedBy: writeOff.reviewedBy
      ? { id: String(writeOff.reviewedBy), name: writeOff.reviewedByName }
      : null,
    reviewedAt: writeOff.reviewedAt,
    reviewNote: writeOff.reviewNote,
    reversedBy: writeOff.reversedBy
      ? { id: String(writeOff.reversedBy), name: writeOff.reversedByName }
      : null,
    reversedAt: writeOff.reversedAt ?? null,
    reverseNote: writeOff.reverseNote ?? '',
    createdAt: writeOff.createdAt,
  };
}

const WriteOff = model('WriteOff', writeOffSchema);

module.exports = { WriteOff, WRITE_OFF_STATUSES, WRITE_OFF_REASONS, toPublicWriteOff };
