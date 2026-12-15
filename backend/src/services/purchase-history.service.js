const { Types } = require('mongoose');
const { lineTotal } = require('../lib/pricing');
const { PurchaseOrder } = require('../models/PurchaseOrder');

/** Delivered lines of the given products on received orders, newest first. */
function receivedLines(productIds) {
  const ids = productIds.map((id) => new Types.ObjectId(id));
  return [
    { $match: { status: 'received', 'items.product': { $in: ids } } },
    { $unwind: '$items' },
    { $match: { 'items.product': { $in: ids }, 'items.receivedQuantity': { $gt: 0 } } },
    // One order can hold several packs of a product, so its lines keep their order too.
    { $sort: { receivedAt: -1, _id: -1, 'items._id': 1 } },
    {
      $project: {
        poNumber: 1,
        supplier: 1,
        supplierName: 1,
        receivedAt: 1,
        lineId: '$items._id',
        product: '$items.product',
        unitLabel: '$items.unitLabel',
        unitType: '$items.unitType',
        quantity: '$items.receivedQuantity',
        kaatQuantity: '$items.kaatQuantity',
        unitCost: '$items.receivedUnitCost',
        taxAmount: '$items.taxAmount',
        discountAmount: '$items.discountAmount',
      },
    },
  ];
}

/** One purchase as the supplier billed it: quantity in base units, cost per price unit. */
function toPublicPurchase(line) {
  return {
    purchaseOrderId: String(line._id),
    lineId: String(line.lineId),
    poNumber: line.poNumber,
    supplier: { id: String(line.supplier), name: line.supplierName },
    receivedAt: line.receivedAt,
    unitLabel: line.unitLabel ?? null,
    unitType: line.unitType,
    quantity: line.quantity,
    kaatQuantity: line.kaatQuantity ?? 0,
    unitCost: line.unitCost,
    total: lineTotal(line.quantity, line.unitCost, line.unitType),
    taxAmount: line.taxAmount ?? 0,
    discountAmount: line.discountAmount ?? 0,
  };
}

/** Every purchase of one product, newest first, one page at a time. */
async function listPurchaseHistory({ productId, page, limit }) {
  const [result] = await PurchaseOrder.aggregate([
    ...receivedLines([productId]),
    {
      $facet: {
        purchases: [{ $skip: (page - 1) * limit }, { $limit: limit }],
        total: [{ $count: 'count' }],
      },
    },
  ]);
  const total = result.total[0]?.count ?? 0;
  return {
    purchases: result.purchases.map(toPublicPurchase),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

/** The newest purchase of each product, keyed by product id; never-bought products are left out. */
async function findLastPurchases(productIds) {
  const latest = await PurchaseOrder.aggregate([
    ...receivedLines(productIds),
    { $group: { _id: '$product', purchase: { $first: '$$ROOT' } } },
  ]);
  return Object.fromEntries(
    latest.map(({ _id, purchase }) => [String(_id), toPublicPurchase(purchase)]),
  );
}

module.exports = { listPurchaseHistory, findLastPurchases };
