const { Schema, model } = require('mongoose');
const { lineTotal } = require('../lib/pricing');
const { UNIT_TYPES } = require('./Product');
const { LOCATIONS } = require('./Stock');

const COUNT_STATUSES = Object.freeze(['open', 'completed', 'cancelled']);

/**
 * One product to count. `systemQuantity` is the stock when the count started, replaced by the
 * stock at the moment the line is counted. `variance` and `unitCost` (avgCost) are set on completion.
 */
const countItemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    unitType: { type: String, enum: UNIT_TYPES, required: true },
    systemQuantity: { type: Number, required: true, min: 0 },
    countedQuantity: { type: Number, min: 0, default: null },
    variance: { type: Number, default: null },
    unitCost: { type: Number, min: 0, default: null },
  },
  { _id: false },
);

/** A stock count session of one location. Completing it corrects stock to the counted lines. */
const stockCountSchema = new Schema(
  {
    countNumber: { type: String, required: true, unique: true },
    location: { type: String, enum: LOCATIONS, required: true },
    category: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
    categoryName: { type: String, default: null },
    status: { type: String, enum: COUNT_STATUSES, default: 'open' },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    items: { type: [countItemSchema], required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    completedAt: { type: Date, default: null },
    completedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
    clientRequestId: { type: String, required: true, unique: true },
  },
  { timestamps: true },
);

stockCountSchema.index({ status: 1, createdAt: -1 });

const toUserRef = (user) => (user ? { id: String(user._id), name: user.name } : null);

/** Signed value of a variance at `unitCost` per price unit (negative for a shortage). */
function varianceValue({ variance, unitCost, unitType }) {
  const value = lineTotal(Math.abs(variance), unitCost, unitType);
  return variance < 0 ? -value : value;
}

function toPublicCountItem(item) {
  const hasVariance = item.variance !== null && item.variance !== undefined;
  return {
    productId: String(item.product),
    productName: item.productName,
    unitType: item.unitType,
    systemQuantity: item.systemQuantity,
    countedQuantity: item.countedQuantity ?? null,
    variance: hasVariance ? item.variance : null,
    unitCost: item.unitCost ?? null,
    varianceValue: hasVariance ? varianceValue(item) : null,
  };
}

/** Counted lines and, after completion, the shortage and excess lines and values. */
function summarize(items) {
  const summary = {
    itemCount: items.length,
    countedCount: 0,
    shortageCount: 0,
    excessCount: 0,
    shortageValue: 0,
    excessValue: 0,
    netValue: 0,
  };
  for (const item of items) {
    if (item.countedQuantity !== null) {
      summary.countedCount += 1;
    }
    if (item.variance < 0) {
      summary.shortageCount += 1;
      summary.shortageValue -= item.varianceValue;
    } else if (item.variance > 0) {
      summary.excessCount += 1;
      summary.excessValue += item.varianceValue;
    }
  }
  summary.netValue = summary.excessValue - summary.shortageValue;
  return summary;
}

const ITEM_COST_FIELDS = ['unitCost', 'varianceValue'];
const SUMMARY_COST_FIELDS = ['shortageValue', 'excessValue', 'netValue'];
const omit = (object, keys) =>
  Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));

/**
 * Expects `createdBy` and `completedBy` populated with `name`. `withItems: false` for lists.
 * Values at cost only with `includeCost`.
 */
function toPublicStockCount(count, { withItems = true, includeCost = false } = {}) {
  const items = count.items.map(toPublicCountItem);
  const summary = summarize(items);
  return {
    id: String(count._id),
    countNumber: count.countNumber,
    location: count.location,
    category: count.category ? { id: String(count.category), name: count.categoryName } : null,
    status: count.status,
    note: count.note,
    summary: includeCost ? summary : omit(summary, SUMMARY_COST_FIELDS),
    ...(withItems
      ? { items: includeCost ? items : items.map((item) => omit(item, ITEM_COST_FIELDS)) }
      : {}),
    createdBy: toUserRef(count.createdBy),
    createdAt: count.createdAt,
    completedAt: count.completedAt,
    completedBy: toUserRef(count.completedBy),
    cancelledAt: count.cancelledAt,
  };
}

const StockCount = model('StockCount', stockCountSchema);

module.exports = { StockCount, COUNT_STATUSES, toPublicStockCount };
