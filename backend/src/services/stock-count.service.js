const { Types } = require('mongoose');
const { recordAudit } = require('../lib/audit');
const { badRequest, conflict, notFound } = require('../lib/errors');
const { withIdempotency } = require('../lib/idempotency');
const { paginate } = require('../lib/pagination');
const { runInTransaction } = require('../lib/transaction');
const { Category } = require('../models/Category');
const { nextNumber } = require('../models/Counter');
const { Product } = require('../models/Product');
const { Stock } = require('../models/Stock');
const { StockCount, toPublicStockCount } = require('../models/StockCount');
const { applyStockChanges } = require('./stock.service');

const MAX_COUNT_ITEMS = 5000;
const USER_REFS = Object.freeze([
  { path: 'createdBy', select: 'name' },
  { path: 'completedBy', select: 'name' },
]);

const countNotFound = () => notFound('COUNT_NOT_FOUND', 'Stock count not found');

/** 404 for a missing count, otherwise a 409 naming its current status. */
async function statusError(countId, session = null) {
  const count = await StockCount.findById(countId, 'status').session(session).lean();
  return count
    ? conflict('COUNT_NOT_OPEN', `This count is already ${count.status}`)
    : countNotFound();
}

async function getCount(countId, { includeCost = false } = {}) {
  const count = await StockCount.findById(countId).populate(USER_REFS).lean();
  if (!count) {
    throw countNotFound();
  }
  return toPublicStockCount(count, { includeCost });
}

/** Newest first, without the lines. */
async function listCounts({ page, limit, status, location, includeCost }) {
  const filter = {};
  if (status) {
    filter.status = status;
  }
  if (location) {
    filter.location = location;
  }
  const { items, pagination } = await paginate(StockCount, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
  });
  await StockCount.populate(items, USER_REFS);
  return {
    counts: items.map((count) => toPublicStockCount(count, { withItems: false, includeCost })),
    pagination,
  };
}

/** One line per active product of the location (and category), with its stock now. */
async function buildCountItems({ location, categoryId }, session) {
  const filter = { isActive: true };
  if (location === 'warehouse') {
    filter.shopOnly = { $ne: true };
  }
  if (categoryId) {
    filter.category = categoryId;
  }
  const products = await Product.find(filter, 'name unitType')
    .sort({ name: 1, _id: 1 })
    .limit(MAX_COUNT_ITEMS + 1)
    .session(session)
    .lean();
  if (products.length === 0) {
    throw badRequest('NOTHING_TO_COUNT', 'There are no active products to count here');
  }
  if (products.length > MAX_COUNT_ITEMS) {
    throw badRequest('COUNT_TOO_LARGE', `Count at most ${MAX_COUNT_ITEMS} products; choose a category`);
  }

  const rows = await Stock.find({ product: { $in: products.map((p) => p._id) }, location }, 'product quantity')
    .session(session)
    .lean();
  const onHand = new Map(rows.map((row) => [String(row.product), row.quantity]));
  return products.map((product) => ({
    product: product._id,
    productName: product.name,
    unitType: product.unitType,
    systemQuantity: onHand.get(String(product._id)) ?? 0,
  }));
}

/** Starts an open count. Replaying the same `clientRequestId` returns the same count. */
async function createCount({ userId, clientRequestId, location, categoryId, note, includeCost }) {
  let category = null;
  if (categoryId) {
    category = await Category.findById(categoryId, 'name').lean();
    if (!category) {
      throw badRequest('CATEGORY_NOT_FOUND', 'Category not found');
    }
  }

  const { doc, replayed } = await withIdempotency(StockCount, { clientRequestId, userId }, () =>
    runInTransaction(async (session) => {
      const items = await buildCountItems({ location, categoryId }, session);
      const countNumber = await nextNumber('stock_count', 'CNT', { session });
      const [created] = await StockCount.create(
        [
          {
            countNumber,
            location,
            category: category?._id ?? null,
            categoryName: category?.name ?? null,
            note,
            items,
            createdBy: userId,
            clientRequestId,
          },
        ],
        { session },
      );
      return created;
    }),
  );
  return { count: await getCount(doc._id, { includeCost }), replayed };
}

/**
 * Sets or clears counted quantities of an open count, snapshotting each line's stock at that
 * moment so later sales do not count as variance. Unknown products are rejected.
 */
async function updateCountLines({ countId, items, includeCost }) {
  const count = await StockCount.findById(countId, 'status location items.product').lean();
  if (!count) {
    throw countNotFound();
  }
  if (count.status !== 'open') {
    throw conflict('COUNT_NOT_OPEN', `This count is already ${count.status}`);
  }
  const known = new Set(count.items.map((item) => String(item.product)));
  const unknown = items.filter((item) => !known.has(item.productId));
  if (unknown.length > 0) {
    throw badRequest(
      'COUNT_LINE_NOT_FOUND',
      'Some products are not part of this count',
      unknown.map(({ productId }) => ({ productId })),
    );
  }

  const rows = await Stock.find(
    { product: { $in: items.map((item) => item.productId) }, location: count.location },
    'product quantity',
  ).lean();
  const onHand = new Map(rows.map((row) => [String(row.product), row.quantity]));

  const { matchedCount } = await StockCount.bulkWrite(
    items.map(({ productId, countedQuantity }) => ({
      updateOne: {
        filter: { _id: countId, status: 'open' },
        update: {
          $set: {
            'items.$[line].countedQuantity': countedQuantity,
            'items.$[line].systemQuantity': onHand.get(productId) ?? 0,
          },
        },
        arrayFilters: [{ 'line.product': new Types.ObjectId(productId) }],
      },
    })),
  );
  if (matchedCount < items.length) {
    throw await statusError(countId);
  }
  return getCount(countId, { includeCost });
}

/** Sets each counted line's variance against the snapshot taken when it was counted, and its avgCost. */
async function measureVariances(counted, session) {
  const ids = counted.map((item) => item.product);
  const products = await Product.find({ _id: { $in: ids } }, 'avgCost').session(session).lean();
  const avgCost = new Map(products.map((product) => [String(product._id), product.avgCost]));

  for (const item of counted) {
    item.variance = item.countedQuantity - item.systemQuantity;
    item.unitCost = avgCost.get(String(item.product)) ?? 0;
  }
}

/**
 * Completes an open count in one transaction: every counted line whose count differs from its
 * snapshot gets a count correction of that difference. Uncounted lines change nothing.
 * Completing an already completed count returns it unchanged.
 */
async function completeCount({ userId, countId, includeCost }) {
  await runInTransaction(async (session) => {
    const count = await StockCount.findOneAndUpdate(
      { _id: countId, status: 'open' },
      { $set: { status: 'completed', completedAt: new Date(), completedBy: userId } },
      { returnDocument: 'after', session },
    );
    if (!count) {
      const current = await StockCount.findById(countId, 'status').session(session).lean();
      if (current?.status === 'completed') {
        return;
      }
      throw await statusError(countId, session);
    }

    const counted = count.items.filter((item) => item.countedQuantity !== null);
    await measureVariances(counted, session);
    const corrections = counted.filter((item) => item.variance !== 0);
    if (corrections.length > 0) {
      await applyStockChanges(
        corrections.map((item) => ({
          productId: item.product,
          productName: item.productName,
          location: count.location,
          quantity: item.variance,
          type: 'adjustment',
          reason: 'count_correction',
          note: `Stock count ${count.countNumber}`,
        })),
        { session, userId, ref: { kind: 'stock_count', id: count._id, label: count.countNumber } },
      );
    }
    await count.save({ session });
    await recordAudit(
      {
        actorId: userId,
        action: 'stock.count',
        entityType: 'stock_count',
        entityId: count._id,
        entityLabel: count.countNumber,
        changes: [
          { field: 'status', from: 'open', to: 'completed' },
          { field: 'correctedLines', from: null, to: corrections.length },
        ],
      },
      { session },
    );
  });
  return getCount(countId, { includeCost });
}

/** Cancels an open count. Stock is not touched. */
async function cancelCount({ countId, includeCost }) {
  const { matchedCount } = await StockCount.updateOne(
    { _id: countId, status: 'open' },
    { $set: { status: 'cancelled', cancelledAt: new Date() } },
  );
  if (matchedCount === 0) {
    throw await statusError(countId);
  }
  return getCount(countId, { includeCost });
}

module.exports = {
  listCounts,
  getCount,
  createCount,
  updateCountLines,
  completeCount,
  cancelCount,
};
