const { Types } = require('mongoose');
const { recordAudit } = require('../lib/audit');
const { badRequest, conflict, forbidden, notFound } = require('../lib/errors');
const { withIdempotency } = require('../lib/idempotency');
const { paginate } = require('../lib/pagination');
const { runInTransaction } = require('../lib/transaction');
const { nextNumber } = require('../models/Counter');
const { Product } = require('../models/Product');
const { Stock } = require('../models/Stock');
const { StockBatch } = require('../models/StockBatch');
const { MANAGEMENT_ROLES, User } = require('../models/User');
const { weightedAverageCost } = require('../lib/pricing');
const { WriteOff, toPublicWriteOff } = require('../models/WriteOff');
const { applyStockChanges } = require('./stock.service');

const isOwner = (actor) => actor.role === 'super_admin';
const isManagement = (actor) => MANAGEMENT_ROLES.includes(actor.role);

/** One line per product, location and batch. */
const itemKey = (item) => `${item.productId}:${item.location}:${item.batchId ?? ''}`;

function assertNoDuplicates(items) {
  const seen = new Set();
  const duplicates = [];
  for (const item of items) {
    const key = itemKey(item);
    if (seen.has(key)) {
      duplicates.push({ productId: item.productId, location: item.location });
    }
    seen.add(key);
  }
  if (duplicates.length > 0) {
    throw badRequest('DUPLICATE_ITEMS', 'Each product can appear only once per location', duplicates);
  }
}

async function loadProducts(items, session) {
  const ids = [...new Set(items.map((item) => item.productId))];
  const products = await Product.find({ _id: { $in: ids } }, 'name unitType shopOnly avgCost')
    .session(session)
    .lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length > 0) {
    throw notFound(
      'PRODUCT_NOT_FOUND',
      'Some products were not found',
      missing.map((productId) => ({ productId })),
    );
  }
  const shopOnly = items.filter(
    (item) => item.location === 'warehouse' && byId.get(item.productId).shopOnly,
  );
  if (shopOnly.length > 0) {
    throw badRequest(
      'SHOP_ONLY_PRODUCT',
      'These products are kept in the shop only',
      shopOnly.map(({ productId }) => ({ productId })),
    );
  }
  return byId;
}

/** Each batch line's batch, checked against its product, location and quantity left. */
async function loadBatches(items, session) {
  const batches = new Map();
  for (const item of items.filter((line) => line.batchId)) {
    const batch = await StockBatch.findOne(
      { _id: item.batchId, product: item.productId, location: item.location },
      'expiryDate quantity',
    )
      .session(session)
      .lean();
    if (!batch) {
      throw notFound('BATCH_NOT_FOUND', 'Batch not found for this product and location', [
        { productId: item.productId, batchId: item.batchId },
      ]);
    }
    if (batch.quantity < item.quantity) {
      throw conflict('BATCH_INSUFFICIENT', 'The batch does not have enough stock', [
        { batchId: item.batchId, requested: item.quantity, available: batch.quantity },
      ]);
    }
    batches.set(item.batchId, batch);
  }
  return batches;
}

/** Refuses a request for more than is in stock now (approval checks again). */
async function assertInStock(items, products, session) {
  const requested = new Map();
  for (const item of items) {
    const key = `${item.productId}:${item.location}`;
    requested.set(key, (requested.get(key) ?? 0) + item.quantity);
  }
  const rows = await Stock.find(
    { product: { $in: [...products.keys()] } },
    'product location quantity',
  )
    .session(session)
    .lean();
  const available = new Map(rows.map((row) => [`${row.product}:${row.location}`, row.quantity]));
  const shortages = [...requested]
    .map(([key, quantity]) => {
      const [productId, location] = key.split(':');
      return {
        productId,
        productName: products.get(productId).name,
        location,
        requested: quantity,
        available: available.get(key) ?? 0,
      };
    })
    .filter((row) => row.requested > row.available);
  if (shortages.length > 0) {
    throw conflict('INSUFFICIENT_STOCK', 'Not enough stock for some items', shortages);
  }
}

/**
 * Refuses a line without a batch when a pending write-off already asks for the same product at
 * the same location: approving both would take the same goods out twice. A batch line is safe,
 * as approval checks what is left in that batch.
 */
async function assertNotAlreadyPending(items, products, session) {
  const lines = items.filter((item) => !item.batchId);
  if (lines.length === 0) {
    return;
  }
  const pending = await WriteOff.find(
    { status: 'pending', 'items.product': { $in: lines.map((item) => item.productId) } },
    'writeOffNumber items.product items.location items.batch',
  )
    .session(session)
    .lean();
  const waiting = new Map();
  for (const writeOff of pending) {
    for (const item of writeOff.items.filter((line) => !line.batch)) {
      waiting.set(`${item.product}:${item.location}`, writeOff.writeOffNumber);
    }
  }
  const clashes = lines
    .filter((item) => waiting.has(`${item.productId}:${item.location}`))
    .map(({ productId, location }) => ({
      productId,
      location,
      writeOffNumber: waiting.get(`${productId}:${location}`),
    }));
  if (clashes.length > 0) {
    throw conflict(
      'WRITE_OFF_ALREADY_PENDING',
      `${clashes[0].writeOffNumber} already waits for approval for ${products.get(clashes[0].productId).name} at this location. Approve, reject or cancel it first, then ask again.`,
      clashes,
    );
  }
}

async function userName(actor, session) {
  const user = await User.findById(actor.userId, 'name').session(session).lean();
  return user.name;
}

/**
 * Takes the stock out for an approved write-off, at each item's location and batch, and keeps
 * each product's average cost of this moment on its item. Fails, changing nothing, when the
 * stock or a batch no longer holds enough.
 */
async function applyWriteOff(writeOff, actor, session) {
  const products = await Product.find(
    { _id: { $in: writeOff.items.map((item) => item.product) } },
    'avgCost',
  )
    .session(session)
    .lean();
  const avgCost = new Map(products.map((product) => [String(product._id), product.avgCost]));
  const note = [writeOff.writeOffNumber, writeOff.note].filter(Boolean).join(': ').slice(0, 500);

  await applyStockChanges(
    writeOff.items.map((item) => ({
      productId: item.product,
      productName: item.productName,
      location: item.location,
      quantity: -item.quantity,
      type: 'adjustment',
      reason: item.reason,
      note,
      batchId: item.batch ?? undefined,
    })),
    {
      session,
      userId: actor.userId,
      ref: { kind: 'write_off', id: writeOff._id, label: writeOff.writeOffNumber },
    },
  );

  const approved = await WriteOff.findOneAndUpdate(
    { _id: writeOff._id, status: 'pending' },
    {
      $set: {
        status: 'approved',
        reviewedBy: actor.userId,
        reviewedByName: await userName(actor, session),
        reviewedAt: new Date(),
        items: writeOff.items.map((item) => ({
          ...item,
          unitCost: avgCost.get(String(item.product)) ?? 0,
        })),
      },
    },
    { returnDocument: 'after', session, lean: true },
  );
  await recordAudit(
    {
      actorId: actor.userId,
      action: 'write_off.approve',
      entityType: 'write_off',
      entityId: writeOff._id,
      entityLabel: writeOff.writeOffNumber,
      changes: [{ field: 'status', from: 'pending', to: 'approved' }],
    },
    { session },
  );
  return approved;
}

async function recordWriteOff({ actor, clientRequestId, items, note = '' }, session) {
  const products = await loadProducts(items, session);
  const batches = await loadBatches(items, session);
  await assertInStock(items, products, session);
  await assertNotAlreadyPending(items, products, session);

  const writeOffNumber = await nextNumber('write_off', 'WO', { session });
  const [created] = await WriteOff.create(
    [
      {
        _id: new Types.ObjectId(),
        writeOffNumber,
        items: items.map((item) => {
          const product = products.get(item.productId);
          return {
            product: item.productId,
            productName: product.name,
            unitType: product.unitType,
            location: item.location,
            quantity: item.quantity,
            reason: item.reason,
            batch: item.batchId ?? null,
            expiryDate: item.batchId ? batches.get(item.batchId).expiryDate : null,
          };
        }),
        note,
        createdBy: actor.userId,
        createdByName: await userName(actor, session),
        clientRequestId,
      },
    ],
    { session },
  );
  await recordAudit(
    {
      actorId: actor.userId,
      action: 'write_off.create',
      entityType: 'write_off',
      entityId: created._id,
      entityLabel: writeOffNumber,
      changes: [{ field: 'items', from: null, to: items.length }],
    },
    { session },
  );

  // The owner approves their own request at once.
  return isOwner(actor) ? applyWriteOff(created.toObject(), actor, session) : created;
}

/**
 * Asks to take stock out as wastage, damage or expiry. The stock moves only on approval, except
 * for the owner's own request, which is approved at once. A replayed request id returns the
 * recorded write-off.
 */
async function createWriteOff({ actor, clientRequestId, items, note, includeCost }) {
  assertNoDuplicates(items);
  const { doc, replayed } = await withIdempotency(
    WriteOff,
    { clientRequestId, userId: actor.userId },
    () => runInTransaction((session) => recordWriteOff({ actor, clientRequestId, items, note }, session)),
  );
  return { writeOff: toPublicWriteOff(doc, { includeCost }), replayed };
}

/** A pending write-off this actor may review: the owner any, a manager not their own. */
const reviewable = (actor, writeOffId) => ({
  _id: writeOffId,
  status: 'pending',
  ...(!isOwner(actor) && { createdBy: { $ne: actor.userId } }),
});

/** 404 for a missing write-off, 403 for a manager's own, 409 for one no longer pending. */
async function reviewError(actor, writeOffId, session) {
  const writeOff = await WriteOff.findById(writeOffId, 'createdBy').session(session).lean();
  if (!writeOff) {
    return notFound('WRITE_OFF_NOT_FOUND', 'Write-off not found');
  }
  if (!isOwner(actor) && String(writeOff.createdBy) === actor.userId) {
    return forbidden(
      'CANNOT_REVIEW_OWN_WRITE_OFF',
      'Another manager or the owner approves your own write-off',
    );
  }
  return conflict('WRITE_OFF_NOT_PENDING', 'This write-off is already approved, rejected or cancelled');
}

/** Approves a pending write-off: its stock goes out now. */
async function approveWriteOff({ actor, writeOffId, includeCost }) {
  const approved = await runInTransaction(async (session) => {
    const writeOff = await WriteOff.findOne(reviewable(actor, writeOffId)).session(session).lean();
    if (!writeOff) {
      throw await reviewError(actor, writeOffId, session);
    }
    return applyWriteOff(writeOff, actor, session);
  });
  return { writeOff: toPublicWriteOff(approved, { includeCost }) };
}

/** Rejects a pending write-off with a reason; the stock stays as it is. */
async function rejectWriteOff({ actor, writeOffId, note, includeCost }) {
  const rejected = await runInTransaction(async (session) => {
    const writeOff = await WriteOff.findOneAndUpdate(
      reviewable(actor, writeOffId),
      {
        $set: {
          status: 'rejected',
          reviewedBy: actor.userId,
          reviewedByName: await userName(actor, session),
          reviewedAt: new Date(),
          reviewNote: note,
        },
      },
      { returnDocument: 'after', session, lean: true },
    );
    if (!writeOff) {
      throw await reviewError(actor, writeOffId, session);
    }
    await recordAudit(
      {
        actorId: actor.userId,
        action: 'write_off.reject',
        entityType: 'write_off',
        entityId: writeOff._id,
        entityLabel: writeOff.writeOffNumber,
        changes: [{ field: 'status', from: 'pending', to: 'rejected' }],
      },
      { session },
    );
    return writeOff;
  });
  return { writeOff: toPublicWriteOff(rejected, { includeCost }) };
}

/** Withdraws one's own pending write-off. */
async function cancelWriteOff({ actor, writeOffId, includeCost }) {
  const cancelled = await runInTransaction(async (session) => {
    const writeOff = await WriteOff.findOneAndUpdate(
      { _id: writeOffId, status: 'pending', createdBy: actor.userId },
      { $set: { status: 'cancelled' } },
      { returnDocument: 'after', session, lean: true },
    );
    if (!writeOff) {
      throw await cancelError(actor, writeOffId, session);
    }
    await recordAudit(
      {
        actorId: actor.userId,
        action: 'write_off.cancel',
        entityType: 'write_off',
        entityId: writeOff._id,
        entityLabel: writeOff.writeOffNumber,
        changes: [{ field: 'status', from: 'pending', to: 'cancelled' }],
      },
      { session },
    );
    return writeOff;
  });
  return { writeOff: toPublicWriteOff(cancelled, { includeCost }) };
}

/** 404 for a missing write-off, 403 for someone else's, 409 for one no longer pending. */
async function cancelError(actor, writeOffId, session) {
  const writeOff = await WriteOff.findById(writeOffId, 'createdBy').session(session).lean();
  if (!writeOff) {
    return notFound('WRITE_OFF_NOT_FOUND', 'Write-off not found');
  }
  if (String(writeOff.createdBy) !== actor.userId) {
    return forbidden('CANNOT_CANCEL_OTHERS_WRITE_OFF', 'Only the person who asked can cancel it');
  }
  return conflict('WRITE_OFF_NOT_PENDING', 'This write-off is already approved, rejected or cancelled');
}

/**
 * Undoes an approved write-off (the owner only): its stock goes back where it was taken from,
 * at the cost saved on approval, and it no longer counts as a loss. An expired batch comes back
 * with its expiry date; other lines come back without one.
 */
async function reverseWriteOff({ actor, writeOffId, note, includeCost }) {
  const reversed = await runInTransaction(async (session) => {
    const writeOff = await WriteOff.findOne({ _id: writeOffId, status: 'approved' })
      .session(session)
      .lean();
    if (!writeOff) {
      const exists = await WriteOff.exists({ _id: writeOffId }).session(session);
      throw exists
        ? conflict('WRITE_OFF_NOT_APPROVED', 'Only an approved write-off can be reversed')
        : notFound('WRITE_OFF_NOT_FOUND', 'Write-off not found');
    }
    await putBack(writeOff, actor, note, session);

    const updated = await WriteOff.findOneAndUpdate(
      { _id: writeOff._id, status: 'approved' },
      {
        $set: {
          status: 'reversed',
          reversedBy: actor.userId,
          reversedByName: await userName(actor, session),
          reversedAt: new Date(),
          reverseNote: note,
        },
      },
      { returnDocument: 'after', session, lean: true },
    );
    await recordAudit(
      {
        actorId: actor.userId,
        action: 'write_off.reverse',
        entityType: 'write_off',
        entityId: writeOff._id,
        entityLabel: writeOff.writeOffNumber,
        changes: [{ field: 'status', from: 'approved', to: 'reversed' }],
      },
      { session },
    );
    return updated;
  });
  return { writeOff: toPublicWriteOff(reversed, { includeCost }) };
}

/**
 * Puts each line's stock back, one line at a time, and averages its approval cost into the
 * product's cost (a line without a cost leaves the cost as it is).
 */
async function putBack(writeOff, actor, note, session) {
  const text = [`${writeOff.writeOffNumber} reversed`, note].filter(Boolean).join(': ').slice(0, 500);
  const ref = { kind: 'write_off', id: writeOff._id, label: writeOff.writeOffNumber };
  for (const item of writeOff.items) {
    const unitCost = item.unitCost > 0 ? item.unitCost : undefined;
    if (unitCost !== undefined) {
      const product = await Product.findById(item.product, 'avgCost').session(session).lean();
      const rows = await Stock.find({ product: item.product }, 'quantity').session(session).lean();
      if (product) {
        const avgCost = weightedAverageCost({
          onHand: rows.reduce((total, row) => total + row.quantity, 0),
          avgCost: product.avgCost,
          quantity: item.quantity,
          unitCost,
        });
        await Product.updateOne({ _id: item.product }, { $set: { avgCost } }, { session });
      }
    }
    await applyStockChanges(
      [
        {
          productId: item.product,
          productName: item.productName,
          location: item.location,
          quantity: item.quantity,
          type: 'adjustment',
          reason: 'other',
          note: text,
          unitCost,
          pendingUnitCost: unitCost,
          expiryDate: item.batch ? item.expiryDate : undefined,
        },
      ],
      { session, userId: actor.userId, ref },
    );
  }
}

/** Management sees every write-off; others only their own. */
const visibleTo = (actor) => (isManagement(actor) ? {} : { createdBy: actor.userId });

/** What waits for this actor's review: pending, and for a manager not their own. */
const toReviewBy = (actor) =>
  isManagement(actor) ? reviewable(actor, { $exists: true }) : { _id: { $exists: false } };

/**
 * Write-offs newest first, optionally of one status. `toReview` keeps only those this actor
 * may approve or reject now.
 */
async function listWriteOffs({ actor, page, limit, status, toReview, includeCost }) {
  const filter = {
    $and: [visibleTo(actor), status ? { status } : {}, toReview ? toReviewBy(actor) : {}],
  };
  const { items, pagination } = await paginate(WriteOff, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
  });
  return {
    writeOffs: items.map((writeOff) => toPublicWriteOff(writeOff, { includeCost })),
    pagination,
  };
}

async function getWriteOff({ actor, writeOffId, includeCost }) {
  const writeOff = await WriteOff.findOne({ _id: writeOffId, ...visibleTo(actor) }).lean();
  if (!writeOff) {
    throw notFound('WRITE_OFF_NOT_FOUND', 'Write-off not found');
  }
  return { writeOff: toPublicWriteOff(writeOff, { includeCost }) };
}

module.exports = {
  createWriteOff,
  approveWriteOff,
  rejectWriteOff,
  cancelWriteOff,
  reverseWriteOff,
  listWriteOffs,
  getWriteOff,
};
