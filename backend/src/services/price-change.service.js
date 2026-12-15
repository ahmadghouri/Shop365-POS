const { recordAudit, diffChanges } = require('../lib/audit');
const { badRequest, conflict, notFound } = require('../lib/errors');
const { withIdempotency } = require('../lib/idempotency');
const { unitPrice } = require('../lib/pricing');
const { runInTransaction } = require('../lib/transaction');
const { nextNumber } = require('../models/Counter');
const { PriceChange, toPublicPriceChange } = require('../models/PriceChange');
const { Product } = require('../models/Product');
const { User } = require('../models/User');
const { AUDITED_FIELDS, auditView, getProducts } = require('./product.service');

const rowRef = ({ productId, unitId }) => ({ productId, unitId });

/** Each row with its product, its unit (none for the sale price) and its current price. */
async function loadRows(items, session) {
  const productIds = items.map((item) => item.productId);
  const products = await Product.find({ _id: { $in: productIds } }).session(session);
  const byId = new Map(products.map((product) => [String(product._id), product]));
  const rows = items.map((item) => {
    const product = byId.get(item.productId);
    return { ...item, product, unit: item.unitId ? product?.units.id(item.unitId) : null };
  });

  const missingProducts = rows.filter((row) => !row.product);
  if (missingProducts.length > 0) {
    const message = 'Some products were not found';
    throw notFound('PRODUCT_NOT_FOUND', message, missingProducts.map(rowRef));
  }
  const missingUnits = rows.filter((row) => row.unitId && !row.unit);
  if (missingUnits.length > 0) {
    const message = 'Some units were removed. Reload the products.';
    throw notFound('UNIT_NOT_FOUND', message, missingUnits.map(rowRef));
  }
  return rows.map((row) => ({
    ...row,
    currentPrice: row.unit ? unitPrice(row.unit, row.product) : row.product.salePrice,
  }));
}

/** A row the page showed out of date fails the whole change; so does a change with no new price. */
function assertChangeable(rows, changed) {
  const stale = rows.filter((row) => row.expectedPrice !== row.currentPrice);
  if (stale.length > 0) {
    throw conflict(
      'PRICES_CHANGED',
      'Some prices were changed meanwhile. Check them and try again.',
      stale.map((row) => ({ ...rowRef(row), currentPrice: row.currentPrice })),
    );
  }
  if (changed.length === 0) {
    throw badRequest('NOTHING_TO_CHANGE', 'Every price is already the one you typed');
  }
}

/**
 * Groups rows by their product document, in first-seen order. A plain loop instead of
 * `Map.groupBy`, which needs Node 21+ (the shop server may run Node 20).
 */
function groupByProduct(rows) {
  const groups = new Map();
  for (const row of rows) {
    const group = groups.get(row.product);
    if (group) {
      group.push(row);
    } else {
      groups.set(row.product, [row]);
    }
  }
  return groups;
}

/** Saves each product's new prices with one `product.update` audit entry, like a product edit. */
async function applyPrices(changed, userId, session) {
  for (const [product, rows] of groupByProduct(changed)) {
    const before = auditView(product);
    const base = rows.find((row) => !row.unit);
    if (base) {
      product.salePrice = base.price;
    }
    for (const row of rows.filter((item) => item.unit)) {
      row.unit.priceOverride = row.price;
    }
    await product.save({ session });
    await recordAudit(
      {
        actorId: userId,
        action: 'product.update',
        entityType: 'product',
        entityId: product._id,
        entityLabel: product.name,
        changes: diffChanges(before, auditView(product), AUDITED_FIELDS),
      },
      { session },
    );
  }
}

async function recordPriceChange({ userId, clientRequestId, items }, session) {
  const rows = await loadRows(items, session);
  const changed = rows.filter((row) => row.price !== row.currentPrice);
  const actor = await User.findById(userId, 'name').session(session).lean();
  // Saved before the checks, so a concurrent copy of this request fails on its id, not on prices.
  const [priceChange] = await PriceChange.create(
    [
      {
        number: await nextNumber('price_change', 'PCH', { session }),
        items: changed.map(({ product, unit, currentPrice, price }) => ({
          product: product._id,
          productName: product.name,
          unitType: product.unitType,
          unitId: unit?._id ?? null,
          unitLabel: unit?.label ?? null,
          from: currentPrice,
          to: price,
        })),
        createdBy: userId,
        createdByName: actor.name,
        clientRequestId,
      },
    ],
    { session },
  );
  assertChangeable(rows, changed);
  await applyPrices(changed, userId, session);
  return priceChange;
}

/**
 * Changes the sale and unit prices of many products at once, all or nothing.
 * Replaying the same `clientRequestId` returns the recorded change.
 */
async function createPriceChange({ userId, clientRequestId, items, includeCost }) {
  const { doc, replayed } = await withIdempotency(PriceChange, { clientRequestId, userId }, () =>
    runInTransaction((session) => recordPriceChange({ userId, clientRequestId, items }, session)),
  );
  const productIds = [...new Set(doc.items.map((item) => String(item.product)))];
  return {
    priceChange: toPublicPriceChange(doc),
    products: await getProducts(productIds, { includeCost }),
    replayed,
  };
}

module.exports = { createPriceChange, applyPrices };
