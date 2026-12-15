const { Types } = require('mongoose');
const { recordAudit } = require('../lib/audit');
const { badRequest, conflict, notFound } = require('../lib/errors');
const { withIdempotency } = require('../lib/idempotency');
const { paginate } = require('../lib/pagination');
const { landedUnitCost, lineTotal } = require('../lib/pricing');
const { runInTransaction } = require('../lib/transaction');
const { nextNumber } = require('../models/Counter');
const { Product } = require('../models/Product');
const { PurchaseOrder } = require('../models/PurchaseOrder');
const { Supplier } = require('../models/Supplier');
const { SupplierReturn, toPublicSupplierReturn } = require('../models/SupplierReturn');
const { applyStockChanges } = require('./stock.service');
const { getSupplier } = require('./supplier.service');

const CREATED_BY = Object.freeze({ path: 'createdBy', select: 'name' });

async function listReturns({ supplierId, page, limit }) {
  await getSupplier(supplierId);
  const { items, pagination } = await paginate(
    SupplierReturn,
    { supplier: supplierId },
    { page, limit, sort: { createdAt: -1, _id: -1 } },
  );
  await SupplierReturn.populate(items, CREATED_BY);
  return { returns: items.map(toPublicSupplierReturn), pagination };
}

async function getReturn({ supplierId, returnId }) {
  const supplierReturn = await SupplierReturn.findOne({ _id: returnId, supplier: supplierId })
    .populate(CREATED_BY)
    .lean();
  if (!supplierReturn) {
    throw notFound('RETURN_NOT_FOUND', 'Return not found');
  }
  return toPublicSupplierReturn(supplierReturn);
}

/** Product ids that appear on more than one line. */
function findDuplicateProducts(items) {
  const seen = new Set();
  const duplicates = new Set();
  for (const { productId } of items) {
    if (seen.has(productId)) {
      duplicates.add(productId);
    }
    seen.add(productId);
  }
  return [...duplicates];
}

/** The returned products, allowed at `location`. Missing products are rejected with their ids. */
async function loadReturnProducts({ items, location }, session) {
  const products = await Product.find(
    { _id: { $in: items.map((item) => item.productId) } },
    'name unitType shopOnly',
  )
    .session(session)
    .lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));

  const missing = items.filter((item) => !byId.has(item.productId));
  if (missing.length > 0) {
    throw badRequest(
      'PRODUCT_NOT_FOUND',
      'Some products were not found',
      missing.map(({ productId }) => ({ productId })),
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
  return byId;
}

/**
 * Map of product id to the cost of its latest received line from this supplier, with its taxes and
 * less its discount.
 */
async function lastSupplierCosts(supplierId, productIds, session) {
  const ids = productIds.map((id) => new Types.ObjectId(id));
  const rows = await PurchaseOrder.aggregate([
    { $match: { supplier: new Types.ObjectId(supplierId), status: 'received', 'items.product': { $in: ids } } },
    { $sort: { receivedAt: -1, _id: -1 } },
    { $unwind: '$items' },
    { $match: { 'items.product': { $in: ids }, 'items.receivedQuantity': { $gt: 0 } } },
    { $group: { _id: '$items.product', line: { $first: '$items' } } },
  ]).session(session);
  return new Map(
    rows.map(({ _id, line }) => [
      String(_id),
      landedUnitCost({
        quantity: line.receivedQuantity,
        unitCost: line.receivedUnitCost,
        taxAmount: line.taxAmount ?? 0,
        discountAmount: line.discountAmount ?? 0,
        unitType: line.unitType,
        stockedQuantity: line.receivedQuantity,
      }),
    ]),
  );
}

/**
 * Only goods this supplier delivered go back, at no more than their latest received cost,
 * so a return cannot wipe the balance at a made-up price.
 */
function assertSupplierCosts(items, products, lastCosts) {
  const detail = ({ productId }, index, field) => ({
    field: `items.${index}.${field}`,
    productId,
    productName: products.get(productId).name,
  });

  const notFromSupplier = items
    .map((item, index) => (lastCosts.has(item.productId) ? null : detail(item, index, 'productId')))
    .filter(Boolean);
  if (notFromSupplier.length > 0) {
    throw badRequest(
      'PRODUCT_NOT_FROM_SUPPLIER',
      'These products were never received from this supplier',
      notFromSupplier,
    );
  }

  const tooHigh = items
    .map((item, index) =>
      item.unitCost > lastCosts.get(item.productId)
        ? { ...detail(item, index, 'unitCost'), maxUnitCost: lastCosts.get(item.productId) }
        : null,
    )
    .filter(Boolean);
  if (tooHigh.length > 0) {
    throw badRequest(
      'COST_ABOVE_LAST_RECEIVED',
      'Cost is above the last received cost from this supplier',
      tooHigh,
    );
  }
}

async function recordReturn({ userId, supplierId, clientRequestId, location, items, reason }, session) {
  const supplier = await Supplier.findById(supplierId, 'name').session(session).lean();
  if (!supplier) {
    throw notFound('SUPPLIER_NOT_FOUND', 'Supplier not found');
  }
  const products = await loadReturnProducts({ items, location }, session);
  const lastCosts = await lastSupplierCosts(supplierId, items.map((item) => item.productId), session);
  assertSupplierCosts(items, products, lastCosts);

  const lines = items.map(({ productId, quantity, unitCost }) => {
    const product = products.get(productId);
    return {
      product: product._id,
      productName: product.name,
      unitType: product.unitType,
      quantity,
      unitCost: unitCost ?? lastCosts.get(productId),
    };
  });
  const total = lines.reduce(
    (sum, line) => sum + lineTotal(line.quantity, line.unitCost, line.unitType),
    0,
  );

  const returnId = new Types.ObjectId();
  await applyStockChanges(
    lines.map((line) => ({
      productId: line.product,
      productName: line.productName,
      location,
      quantity: -line.quantity,
      type: 'supplier_return',
      unitCost: line.unitCost,
    })),
    { session, userId, ref: { kind: 'supplier_return', id: returnId }, clientRequestId },
  );
  // A balance below zero means the supplier owes us; the statement shows it.
  await Supplier.updateOne({ _id: supplierId }, { $inc: { balance: -total } }, { session });

  const returnNumber = await nextNumber('supplier_return', 'RET', { session });
  const [created] = await SupplierReturn.create(
    [
      {
        _id: returnId,
        returnNumber,
        supplier: supplier._id,
        supplierName: supplier.name,
        location,
        items: lines,
        total,
        reason,
        createdBy: userId,
        clientRequestId,
      },
    ],
    { session },
  );
  await recordAudit(
    {
      actorId: userId,
      action: 'supplier_return.create',
      entityType: 'supplier_return',
      entityId: returnId,
      entityLabel: `${returnNumber} (${supplier.name})`,
      changes: [{ field: 'amount', from: null, to: total }],
    },
    { session },
  );
  return created;
}

/**
 * Sends goods back to a supplier in one transaction: stock out, and the total off what we owe.
 * Replaying the same `clientRequestId` returns the recorded return.
 */
async function createReturn({ userId, supplierId, clientRequestId, location, items, reason }) {
  const duplicates = findDuplicateProducts(items);
  if (duplicates.length > 0) {
    throw badRequest(
      'DUPLICATE_ITEMS',
      'Each product can appear only once',
      duplicates.map((productId) => ({ productId })),
    );
  }

  const { doc, replayed } = await withIdempotency(SupplierReturn, { clientRequestId, userId }, () =>
    runInTransaction((session) =>
      recordReturn({ userId, supplierId, clientRequestId, location, items, reason }, session),
    ),
  );
  if (!doc.supplier.equals(supplierId)) {
    throw conflict('IDEMPOTENCY_KEY_REUSED', 'This request id was already used for another supplier');
  }
  await doc.populate(CREATED_BY);
  return {
    supplierReturn: toPublicSupplierReturn(doc),
    supplier: await getSupplier(supplierId),
    replayed,
  };
}

module.exports = { listReturns, getReturn, createReturn };
