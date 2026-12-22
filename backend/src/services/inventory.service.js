const { Types } = require('mongoose');
const { recordAudit } = require('../lib/audit');
const { badRequest, forbidden, notFound } = require('../lib/errors');
const { zonedDayRange } = require('../lib/dates');
const { withIdempotency } = require('../lib/idempotency');
const { paginate } = require('../lib/pagination');
const { weightedAverageCost } = require('../lib/pricing');
const { runInTransaction } = require('../lib/transaction');
const { nextNumber } = require('../models/Counter');
const { Product } = require('../models/Product');
const { Sale } = require('../models/Sale');
const { Stock } = require('../models/Stock');
const { StockBatch, toPublicBatch } = require('../models/StockBatch');
const { StockMovement, toPublicMovement } = require('../models/StockMovement');
const { StockTransfer, toPublicTransfer } = require('../models/StockTransfer');
const { STOCK_IN_REASONS, REMOVAL_REASONS } = require('../validators/inventory.validators');
const { getSettings } = require('./settings.service');
const { applyStockChanges, transferStock } = require('./stock.service');

const DAY_MS = 24 * 60 * 60 * 1000;
const CREATED_BY = Object.freeze({ path: 'createdBy', select: 'name' });

/** `YYYY-MM-DD` as a Date at UTC midnight, the way expiry dates are stored. */
const toDate = (day) => new Date(`${day}T00:00:00.000Z`);

/** Today's date in `timeZone`, as a Date at UTC midnight (comparable with expiry dates). */
function today(timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(new Date())
      .map(({ type, value }) => [type, Number(value)]),
  );
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
}

/** `createdAt` filter for whole shop-timezone days, or undefined when no date is given. */
async function createdAtRange({ dateFrom, dateTo }) {
  if (!dateFrom && !dateTo) {
    return undefined;
  }
  const { timezone } = await getSettings();
  const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: timezone });
  return { $gte: start, $lt: end };
}

/** Stock-in reasons must add stock and removal reasons must take it out. */
function assertDirection(reason, delta) {
  if (STOCK_IN_REASONS.includes(reason) && delta < 0) {
    throw badRequest('INVALID_DIRECTION', 'Opening stock and stock in must add stock');
  }
  if (REMOVAL_REASONS.includes(reason) && delta > 0) {
    throw badRequest('INVALID_DIRECTION', 'Wastage, damage and expiry must remove stock');
  }
}

/** Shop365 order numbers by sale id, for the movements that came from an online sale. */
async function onlineOrderNumbers(movements) {
  const saleIds = movements.filter(({ ref }) => ref?.kind === 'sale').map(({ ref }) => ref.id);
  if (saleIds.length === 0) {
    return new Map();
  }
  const sales = await Sale.find({ _id: { $in: saleIds }, channel: 'online' }, 'online.number').lean();
  return new Map(sales.map((sale) => [String(sale._id), sale.online?.number]));
}

/** Ledger rows, newest first. `onlineOrder` names the Shop365 order of an online sale. */
async function listMovements({
  page,
  limit,
  productId,
  location,
  type,
  dateFrom,
  dateTo,
  includeCost,
}) {
  const filter = {};
  if (productId) {
    filter.product = productId;
  }
  if (location) {
    filter.location = location;
  }
  if (type) {
    filter.type = type;
  }
  const createdAt = await createdAtRange({ dateFrom, dateTo });
  if (createdAt) {
    filter.createdAt = createdAt;
  }

  const { items, pagination } = await paginate(StockMovement, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
  });
  await StockMovement.populate(items, [CREATED_BY, { path: 'product', select: 'unitType' }]);
  const onlineOrders = await onlineOrderNumbers(items);
  return {
    movements: items.map((movement) => ({
      ...toPublicMovement(movement, { includeCost }),
      onlineOrder: onlineOrders.get(String(movement.ref?.id)) ?? null,
    })),
    pagination,
  };
}

/** Applies one adjustment inside the transaction and returns its movement and the new balance. */
async function recordAdjustment(
  { userId, clientRequestId, productId, location, mode, quantity, reason, unitCost, expiryDate, batchId, note },
  session,
) {
  const product = await Product.findById(productId, 'name shopOnly avgCost unitType').session(session).lean();
  if (!product) {
    throw notFound('PRODUCT_NOT_FOUND', 'Product not found');
  }
  if (product.shopOnly && location === 'warehouse') {
    throw badRequest('SHOP_ONLY_PRODUCT', 'This product is kept in the shop only');
  }

  const rows = await Stock.find({ product: productId }, 'location quantity').session(session).lean();
  const current = rows.find((row) => row.location === location)?.quantity ?? 0;
  const delta = mode === 'count' ? quantity - current : quantity;
  if (delta === 0) {
    throw badRequest('NO_CHANGE', 'The counted quantity matches the current stock');
  }
  assertDirection(reason, delta);

  if (unitCost !== undefined) {
    const avgCost = weightedAverageCost({
      onHand: rows.reduce((total, row) => total + row.quantity, 0),
      avgCost: product.avgCost,
      quantity: delta,
      unitCost,
    });
    await Product.updateOne({ _id: productId }, { $set: { avgCost, lastCost: unitCost } }, { session });
  }

  const { balances, movements } = await applyStockChanges(
    [
      {
        productId,
        productName: product.name,
        location,
        quantity: delta,
        type: reason === 'opening_stock' ? 'opening' : 'adjustment',
        unitCost,
        // Stock in with a cost settles pending sale costs at it; without one it closes them.
        pendingUnitCost: unitCost,
        reason,
        note,
        expiryDate: expiryDate ? toDate(expiryDate) : undefined,
        batchId,
      },
    ],
    { session, userId, clientRequestId },
  );
  await recordAudit(
    {
      actorId: userId,
      action: 'stock.adjust',
      entityType: 'product',
      entityId: productId,
      entityLabel: product.name,
      changes: [
        {
          field: `stock.${location}`,
          from: current,
          to: current + delta,
          unitType: product.unitType,
        },
        { field: 'reason', from: null, to: reason },
      ],
    },
    { session },
  );
  return { movement: movements[0], stock: balances[0] };
}

/**
 * Adds or removes stock at one location (delta), or sets it to a counted quantity (count).
 * Replaying the same `clientRequestId` returns the recorded movement and the current balance.
 * Wastage, damage and expiry go through a write-off for approval, except for the owner.
 */
async function createAdjustment({ userId, role, clientRequestId, includeCost, ...adjustment }) {
  if (role !== 'super_admin' && REMOVAL_REASONS.includes(adjustment.reason)) {
    throw forbidden(
      'WRITE_OFF_NEEDS_APPROVAL',
      'Wastage, damage and expiry need approval. Ask for a write-off instead.',
    );
  }
  let stock;
  const { doc, replayed } = await withIdempotency(
    StockMovement,
    { clientRequestId, userId },
    async () => {
      const result = await runInTransaction((session) =>
        recordAdjustment({ userId, clientRequestId, ...adjustment }, session),
      );
      stock = result.stock;
      return result.movement;
    },
  );

  if (replayed) {
    const row = await Stock.findOne({ product: doc.product, location: doc.location }, 'quantity').lean();
    stock = { productId: String(doc.product), location: doc.location, quantity: row?.quantity ?? 0 };
  }
  await doc.populate(CREATED_BY);
  return { movement: toPublicMovement(doc, { includeCost }), stock, replayed };
}

/**
 * Batches with stock left, earliest expiry first. `expired`: the expiry date has passed in the
 * shop timezone. `expiring`: it expires today or within the next `days` days.
 */
async function listBatches({ page, limit, status, days, location }) {
  const filter = { quantity: { $gt: 0 } };
  if (location) {
    filter.location = location;
  }
  if (status) {
    const { timezone } = await getSettings();
    const start = today(timezone);
    filter.expiryDate =
      status === 'expired'
        ? { $lt: start }
        : { $gte: start, $lt: new Date(start.getTime() + (days + 1) * DAY_MS) };
  }

  const { items, pagination } = await paginate(StockBatch, filter, {
    page,
    limit,
    sort: { expiryDate: 1, _id: 1 },
  });
  await StockBatch.populate(items, { path: 'product', select: 'name unitType' });
  return { batches: items.map(toPublicBatch), pagination };
}

/** Transfers, newest first. */
async function listTransfers({ page, limit, from, dateFrom, dateTo }) {
  const filter = {};
  if (from) {
    filter.from = from;
  }
  const createdAt = await createdAtRange({ dateFrom, dateTo });
  if (createdAt) {
    filter.createdAt = createdAt;
  }

  const { items, pagination } = await paginate(StockTransfer, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
  });
  await StockTransfer.populate(items, CREATED_BY);
  return { transfers: items.map(toPublicTransfer), pagination };
}

async function getTransfer(transferId) {
  const transfer = await StockTransfer.findById(transferId).populate(CREATED_BY).lean();
  if (!transfer) {
    throw notFound('TRANSFER_NOT_FOUND', 'Transfer not found');
  }
  return toPublicTransfer(transfer);
}

/** Product ids that appear on more than one line. */
function findDuplicateProducts(items) {
  const counts = new Map();
  for (const { productId } of items) {
    counts.set(productId, (counts.get(productId) ?? 0) + 1);
  }
  return [...counts].filter(([, count]) => count > 1).map(([productId]) => productId);
}

/** Loads the transfer's products. Missing and shop-only products are rejected with their ids. */
async function loadTransferProducts(items, session) {
  const ids = items.map((item) => item.productId);
  const products = await Product.find({ _id: { $in: ids } }, 'name unitType shopOnly')
    .session(session)
    .lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));

  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length > 0) {
    throw badRequest(
      'PRODUCT_NOT_FOUND',
      'Some products were not found',
      missing.map((productId) => ({ productId })),
    );
  }

  const shopOnly = products.filter((product) => product.shopOnly);
  if (shopOnly.length > 0) {
    throw badRequest(
      'SHOP_ONLY_PRODUCT',
      'Shop-only products cannot be transferred',
      shopOnly.map((product) => ({ productId: String(product._id), productName: product.name })),
    );
  }
  return byId;
}

async function recordTransfer({ userId, clientRequestId, from, to, items, note }, session) {
  const products = await loadTransferProducts(items, session);
  const lines = items.map(({ productId, quantity }) => {
    const product = products.get(productId);
    return { productId, productName: product.name, unitType: product.unitType, quantity };
  });

  const transferId = new Types.ObjectId();
  await transferStock(
    { items: lines, from, to },
    { session, userId, ref: { kind: 'transfer', id: transferId }, clientRequestId },
  );
  const transferNumber = await nextNumber('transfer', 'TRF', { session });

  const [transfer] = await StockTransfer.create(
    [
      {
        _id: transferId,
        transferNumber,
        from,
        to,
        items: lines.map(({ productId, productName, unitType, quantity }) => ({
          product: productId,
          productName,
          unitType,
          quantity,
        })),
        note,
        createdBy: userId,
        clientRequestId,
      },
    ],
    { session },
  );
  await recordAudit(
    {
      actorId: userId,
      action: 'stock.transfer',
      entityType: 'transfer',
      entityId: transferId,
      entityLabel: transferNumber,
      changes: [{ field: 'location', from, to }],
    },
    { session },
  );
  return transfer;
}

/** Moves stock between the warehouse and the shop in one step. Replays return the recorded transfer. */
async function createTransfer({ userId, clientRequestId, from, to, items, note }) {
  if (from === to) {
    throw badRequest('SAME_LOCATION', 'Choose two different locations');
  }
  const duplicates = findDuplicateProducts(items);
  if (duplicates.length > 0) {
    throw badRequest(
      'DUPLICATE_ITEMS',
      'Each product can appear only once',
      duplicates.map((productId) => ({ productId })),
    );
  }

  const { doc, replayed } = await withIdempotency(StockTransfer, { clientRequestId, userId }, () =>
    runInTransaction((session) =>
      recordTransfer({ userId, clientRequestId, from, to, items, note }, session),
    ),
  );
  await doc.populate(CREATED_BY);
  return { transfer: toPublicTransfer(doc), replayed };
}

module.exports = {
  listMovements,
  createAdjustment,
  listBatches,
  listTransfers,
  getTransfer,
  createTransfer,
};
