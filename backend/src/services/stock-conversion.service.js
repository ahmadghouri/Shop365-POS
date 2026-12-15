const { Types } = require('mongoose');
const { recordAudit } = require('../lib/audit');
const { badRequest } = require('../lib/errors');
const { withIdempotency } = require('../lib/idempotency');
const { paginate } = require('../lib/pagination');
const { PRICE_UNIT_SIZE, lineTotal, mulDivRound, weightedAverageCost } = require('../lib/pricing');
const { runInTransaction } = require('../lib/transaction');
const { nextNumber } = require('../models/Counter');
const { Product } = require('../models/Product');
const { Stock } = require('../models/Stock');
const { StockConversion, toPublicConversion } = require('../models/StockConversion');
const { convertStock } = require('./stock.service');

const CREATED_BY = Object.freeze({ path: 'createdBy', select: 'name' });

/** Newest first; `productId` matches either side. */
async function listConversions({ page, limit, productId, includeCost }) {
  const filter = productId ? { $or: [{ 'from.product': productId }, { 'to.product': productId }] } : {};
  const { items, pagination } = await paginate(StockConversion, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
  });
  await StockConversion.populate(items, CREATED_BY);
  return {
    conversions: items.map((conversion) => toPublicConversion(conversion, { includeCost })),
    pagination,
  };
}

/** Both products, active and allowed at `location`. */
async function loadSides({ location, from, to }, session) {
  const products = await Product.find(
    { _id: { $in: [from.productId, to.productId] } },
    'name unitType shopOnly isActive avgCost',
  )
    .session(session)
    .lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));

  const unavailable = [from, to].filter((side) => !byId.get(side.productId)?.isActive);
  if (unavailable.length > 0) {
    throw badRequest(
      'PRODUCT_UNAVAILABLE',
      'Some products are missing or inactive',
      unavailable.map(({ productId }) => ({ productId })),
    );
  }
  const shopOnly = products.filter((product) => product.shopOnly);
  if (location === 'warehouse' && shopOnly.length > 0) {
    throw badRequest(
      'SHOP_ONLY_PRODUCT',
      'Shop-only products are not kept in the warehouse',
      shopOnly.map((product) => ({ productId: String(product._id), productName: product.name })),
    );
  }
  return { source: byId.get(from.productId), target: byId.get(to.productId) };
}

/**
 * The value taken out of the source at its avgCost, the target's cost per price unit for that
 * value, and the target's new avgCost over its stock at both locations.
 */
async function carryCost({ source, target, from, to }, session) {
  // A source without a cost carries no value; the target keeps its avgCost.
  if (source.avgCost === 0) {
    return { value: 0, unitCost: 0, avgCost: target.avgCost };
  }
  const value = lineTotal(from.quantity, source.avgCost, source.unitType);
  const unitCost = mulDivRound(value, PRICE_UNIT_SIZE[target.unitType], to.quantity);
  const rows = await Stock.find({ product: target._id }, 'quantity').session(session).lean();
  const avgCost = weightedAverageCost({
    onHand: rows.reduce((total, row) => total + row.quantity, 0),
    avgCost: target.avgCost,
    quantity: to.quantity,
    unitCost,
  });
  return { value, unitCost, avgCost };
}

async function recordConversion({ userId, clientRequestId, location, from, to, note }, session) {
  const { source, target } = await loadSides({ location, from, to }, session);
  const { value, unitCost, avgCost } = await carryCost({ source, target, from, to }, session);
  // A known cost is also the last cost, as on a purchase.
  const costs = unitCost > 0 ? { avgCost, lastCost: unitCost } : { avgCost };
  await Product.updateOne({ _id: target._id }, { $set: costs }, { session });

  const sides = {
    from: { productId: source._id, productName: source.name, quantity: from.quantity, unitCost: source.avgCost },
    to: {
      productId: target._id,
      productName: target.name,
      quantity: to.quantity,
      unitCost,
      // A source without a cost carries none, so pending sale costs of the target are closed.
      pendingUnitCost: source.avgCost === 0 ? null : unitCost,
    },
  };
  const conversionId = new Types.ObjectId();
  const conversionNumber = await nextNumber('stock_conversion', 'CNV', { session });
  const { expiryDate } = await convertStock(
    { location, ...sides },
    {
      session,
      userId,
      ref: { kind: 'conversion', id: conversionId, label: conversionNumber },
      clientRequestId,
    },
  );

  const toSide = (side, product) => ({
    product: product._id,
    productName: product.name,
    unitType: product.unitType,
    quantity: side.quantity,
    unitCost: side.unitCost,
  });
  const [conversion] = await StockConversion.create(
    [
      {
        _id: conversionId,
        conversionNumber,
        location,
        from: toSide(sides.from, source),
        to: toSide(sides.to, target),
        value,
        expiryDate,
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
      action: 'stock.convert',
      entityType: 'conversion',
      entityId: conversionId,
      entityLabel: `${conversionNumber} (${source.name} to ${target.name})`,
      changes: [
        { field: 'location', from: null, to: location },
        { field: 'avgCost', from: target.avgCost, to: avgCost },
      ],
    },
    { session },
  );
  return conversion;
}

/**
 * Turns stock of one product into another at one location in one transaction, carrying the
 * source's value at avgCost into the target's avgCost. Replays return the recorded conversion.
 */
async function createConversion({ userId, clientRequestId, includeCost, ...conversion }) {
  const { doc, replayed } = await withIdempotency(StockConversion, { clientRequestId, userId }, () =>
    runInTransaction((session) =>
      recordConversion({ userId, clientRequestId, ...conversion }, session),
    ),
  );
  await doc.populate(CREATED_BY);
  return { conversion: toPublicConversion(doc, { includeCost }), replayed };
}

module.exports = { listConversions, createConversion };
