const { conflict, notFound } = require('../lib/errors');
const { mulDivRound } = require('../lib/pricing');
const { afterCommit } = require('../lib/transaction');
const { Stock, LOCATIONS } = require('../models/Stock');
const { StockBatch } = require('../models/StockBatch');
const { StockMovement } = require('../models/StockMovement');
const { reorderOnLowStock } = require('./auto-reorder.service');
const { fillPendingCosts } = require('./cost-pending.service');

// Writes take the caller's transaction `session` (see runInTransaction) and run one at a time.

/** Creates a new product's stock rows at quantity 0. Returns them in the `getStockLevels` shape. */
async function createStockRows(productId, { warehouse = 0, shop = 0 } = {}, { session }) {
  const levels = {
    warehouse: { quantity: 0, lowStockThreshold: warehouse },
    shop: { quantity: 0, lowStockThreshold: shop },
  };
  await Stock.insertMany(
    LOCATIONS.map((location) => ({ product: productId, location, ...levels[location] })),
    { session },
  );
  return levels;
}

/** Low as on the products list: a threshold is set and the quantity is at or below it. */
const isLow = (quantity, threshold) => threshold > 0 && quantity <= threshold;

/**
 * Adds a signed quantity to one stock row. Returns the new quantity, or null when it would go
 * below zero without `allowNegative`. A decrease that makes the row low drafts a reorder once
 * the transaction commits.
 */
async function incrementStock({ productId, location, quantity, allowNegative = false }, session) {
  const filter = { product: productId, location };
  if (quantity < 0 && !allowNegative) {
    filter.quantity = { $gte: -quantity };
  }
  const stock = await Stock.findOneAndUpdate(
    filter,
    { $inc: { quantity } },
    { returnDocument: 'after', upsert: quantity > 0 || allowNegative, session },
  )
    .select('quantity lowStockThreshold')
    .lean();
  if (!stock) {
    return null;
  }
  const threshold = stock.lowStockThreshold ?? 0;
  if (isLow(stock.quantity, threshold) && !isLow(stock.quantity - quantity, threshold)) {
    afterCommit(session, () => reorderOnLowStock(productId, location));
  }
  return stock.quantity;
}

async function describeShortage({ productId, productName, location, quantity }, session) {
  const stock = await Stock.findOne({ product: productId, location })
    .select('quantity')
    .session(session)
    .lean();
  return {
    productId: String(productId),
    productName,
    location,
    requested: -quantity,
    available: stock?.quantity ?? 0,
  };
}

/**
 * Applies each change's quantity in order and returns the balances. Throws all shortages at once.
 * `afterIncrease(change)` runs right after each increase.
 */
async function incrementAll(changes, session, afterIncrease = null) {
  const balances = [];
  const shortages = [];
  for (const change of changes) {
    const balance = await incrementStock(change, session);
    if (balance === null) {
      shortages.push(await describeShortage(change, session));
    } else if (change.quantity > 0 && afterIncrease) {
      await afterIncrease(change);
    }
    balances.push(balance);
  }

  if (shortages.length > 0) {
    throw conflict('INSUFFICIENT_STOCK', 'Not enough stock for some items', shortages);
  }
  return balances;
}

/**
 * Resolves sales' pending costs after an increase, at its `pendingUnitCost` (the actual cost per
 * price unit of the incoming stock) when known. The source is the movement's ref, else its type.
 */
const fillAfterIncrease =
  ({ session, userId, ref }) =>
  (change) =>
    fillPendingCosts(
      {
        productId: change.productId,
        unitCost: change.pendingUnitCost ?? null,
        source: { kind: change.type, ...ref },
        userId,
      },
      session,
    );

/** Trims incoming batch parts to the new `balance`: what filled a minus balance is already sold. */
function capBatches(parts, balance) {
  let room = Math.max(balance, 0);
  return parts.flatMap((part) => {
    const quantity = Math.min(part.quantity, room);
    room -= quantity;
    return quantity > 0 ? [{ ...part, quantity }] : [];
  });
}

async function addBatches(batches, { ref, session }) {
  if (batches.length === 0) {
    return;
  }
  await StockBatch.insertMany(
    batches.map(({ productId, location, expiryDate, quantity }) => ({
      product: productId,
      location,
      expiryDate,
      quantity,
      ref,
    })),
    { session },
  );
}

/** Takes the whole quantity from one batch of this product and location. */
async function consumeBatch({ productId, location, batchId, needed }, session) {
  const filter = { _id: batchId, product: productId, location };
  const batch = await StockBatch.findOneAndUpdate(
    { ...filter, quantity: { $gte: needed } },
    { $inc: { quantity: -needed } },
    { session },
  )
    .select('expiryDate')
    .lean();
  if (batch) {
    return [{ expiryDate: batch.expiryDate, quantity: needed }];
  }

  const current = await StockBatch.findOne(filter).select('quantity').session(session).lean();
  if (!current) {
    throw notFound('BATCH_NOT_FOUND', 'Batch not found for this product and location');
  }
  throw conflict('BATCH_INSUFFICIENT', 'The batch does not have enough stock', [
    { batchId: String(batchId), requested: needed, available: current.quantity },
  ]);
}

/**
 * Takes a decrease from the given batch, otherwise from the earliest-expiring batches (FEFO).
 * Stock beyond the batches is untracked. Returns the taken parts as `{ expiryDate, quantity }`.
 */
async function consumeBatches({ productId, location, quantity, batchId }, session) {
  const needed = -quantity;
  if (batchId) {
    return consumeBatch({ productId, location, batchId, needed }, session);
  }

  const batches = await StockBatch.find({ product: productId, location, quantity: { $gt: 0 } })
    .sort({ expiryDate: 1, receivedAt: 1, _id: 1 })
    .select('expiryDate quantity')
    .session(session)
    .lean();

  const taken = [];
  let remaining = needed;
  for (const batch of batches) {
    if (remaining === 0) {
      break;
    }
    const part = Math.min(remaining, batch.quantity);
    taken.push({ _id: batch._id, expiryDate: batch.expiryDate, quantity: part });
    remaining -= part;
  }

  if (taken.length > 0) {
    await StockBatch.bulkWrite(
      taken.map(({ _id, quantity: part }) => ({
        updateOne: { filter: { _id }, update: { $inc: { quantity: -part } } },
      })),
      { session },
    );
  }
  return taken.map(({ expiryDate, quantity: part }) => ({ expiryDate, quantity: part }));
}

function toMovement(change, balanceAfter, { userId, ref, clientRequestId }) {
  return {
    product: change.productId,
    productName: change.productName,
    location: change.location,
    type: change.type,
    quantity: change.quantity,
    balanceAfter,
    unitCost: change.unitCost,
    reason: change.reason,
    note: change.note,
    ref,
    createdBy: userId,
    clientRequestId,
  };
}

// Ordered create, not insertMany: only then does a duplicate-key error keep `keyPattern`,
// which withIdempotency needs to detect a raced adjustment.
function insertMovements(movements, session) {
  return StockMovement.create(movements, { session, ordered: true });
}

/** The final balance of each product and location, in first-seen order. */
function finalBalances(changes, balances) {
  const latest = new Map();
  changes.forEach((change, index) => {
    latest.set(`${change.productId}:${change.location}`, {
      productId: String(change.productId),
      location: change.location,
      quantity: balances[index],
    });
  });
  return [...latest.values()];
}

/**
 * The single stock writer. Applies signed changes in order: decreases consume batches and never
 * go below zero unless the change has `allowNegative`; increases with `expiryDate` add a batch,
 * and every increase resolves pending sale costs. Writes one movement per change. A `ref.label`
 * (document number) names the source on cost adjustments; movements keep only `kind` and `id`.
 */
async function applyStockChanges(changes, { session, userId, ref, clientRequestId }) {
  const balances = await incrementAll(changes, session, fillAfterIncrease({ session, userId, ref }));

  for (const [index, change] of changes.entries()) {
    if (change.quantity < 0) {
      await consumeBatches(change, session);
    } else if (change.expiryDate) {
      await addBatches(capBatches([change], balances[index]), { ref, session });
    }
  }

  const context = { userId, ref, clientRequestId };
  const movements = await insertMovements(
    changes.map((change, index) => toMovement(change, balances[index], context)),
    session,
  );
  return { balances: finalBalances(changes, balances), movements };
}

/** Moves items between locations with paired movements. Consumed batches keep their expiry. */
async function transferStock({ items, from, to }, { session, userId, ref, clientRequestId }) {
  const outgoing = items.map(({ productId, productName, quantity }) => ({
    productId,
    productName,
    location: from,
    quantity: -quantity,
    type: 'transfer_out',
  }));
  const incoming = items.map(({ productId, productName, quantity }) => ({
    productId,
    productName,
    location: to,
    quantity,
    type: 'transfer_in',
  }));

  const outBalances = await incrementAll(outgoing, session);
  const inBalances = await incrementAll(incoming, session);

  for (const [index, change] of outgoing.entries()) {
    const taken = await consumeBatches(change, session);
    await addBatches(
      capBatches(
        taken.map((part) => ({ ...part, productId: change.productId, location: to })),
        inBalances[index],
      ),
      { ref, session },
    );
  }

  const context = { userId, ref, clientRequestId };
  const movements = await insertMovements(
    items.flatMap((_, index) => [
      toMovement(outgoing[index], outBalances[index], context),
      toMovement(incoming[index], inBalances[index], context),
    ]),
    session,
  );
  return {
    balances: finalBalances([...outgoing, ...incoming], [...outBalances, ...inBalances]),
    movements,
  };
}

/**
 * Turns `from` stock into `to` stock at one location (a bag into loose kg). `from` is taken FEFO;
 * the share of `to` that came from batches gets one batch with the earliest taken expiry, the
 * rest stays untracked. Returns that expiry or null.
 */
async function convertStock({ location, from, to }, { session, userId, ref, clientRequestId }) {
  const changes = [
    { ...from, location, quantity: -from.quantity, type: 'convert_out' },
    { ...to, location, quantity: to.quantity, type: 'convert_in' },
  ];
  const balances = await incrementAll(changes, session, fillAfterIncrease({ session, userId, ref }));

  const taken = await consumeBatches(changes[0], session);
  const expiryDate = taken[0]?.expiryDate ?? null;
  const fromBatches = taken.reduce((sum, part) => sum + part.quantity, 0);
  const tracked = mulDivRound(fromBatches, to.quantity, from.quantity);
  if (expiryDate) {
    await addBatches(capBatches([{ ...changes[1], expiryDate, quantity: tracked }], balances[1]), {
      ref,
      session,
    });
  }

  const context = { userId, ref, clientRequestId };
  const movements = await insertMovements(
    changes.map((change, index) => toMovement(change, balances[index], context)),
    session,
  );
  return { balances: finalBalances(changes, balances), movements, expiryDate };
}

/** Map of product id to `{ warehouse, shop }` levels. Ids without stock rows get zeros. */
async function getStockLevels(productIds, { session = null } = {}) {
  const emptyLevels = () =>
    Object.fromEntries(
      LOCATIONS.map((location) => [location, { quantity: 0, lowStockThreshold: 0 }]),
    );
  const levels = new Map(productIds.map((id) => [String(id), emptyLevels()]));

  const rows = await Stock.find({ product: { $in: productIds } })
    .select('product location quantity lowStockThreshold')
    .session(session)
    .lean();
  for (const row of rows) {
    levels.get(String(row.product))[row.location] = {
      quantity: row.quantity,
      lowStockThreshold: row.lowStockThreshold,
    };
  }
  return levels;
}

/** Ids of the given products that still have expired batch stock at `location`. */
async function findProductsWithExpiredStock(productIds, location = 'shop') {
  const ids = await StockBatch.distinct('product', {
    product: { $in: productIds },
    location,
    quantity: { $gt: 0 },
    expiryDate: { $lt: new Date() },
  });
  return new Set(ids.map(String));
}

module.exports = {
  createStockRows,
  applyStockChanges,
  transferStock,
  convertStock,
  getStockLevels,
  findProductsWithExpiredStock,
};
