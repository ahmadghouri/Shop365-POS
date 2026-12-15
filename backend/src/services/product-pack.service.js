const { zonedDayRange } = require('../lib/dates');
const { notFound } = require('../lib/errors');
const { Product } = require('../models/Product');
const { PurchaseOrder } = require('../models/PurchaseOrder');
const { Sale } = require('../models/Sale');
const { getSettings } = require('./settings.service');
const { getStockLevels } = require('./stock.service');

const NO_PACK_LABEL = 'No pack';

/** Base units stocked (received less kaat) per unit id, from orders received in the range. */
function boughtByUnit(productId, range) {
  return PurchaseOrder.aggregate([
    { $match: { status: 'received', 'items.product': productId, receivedAt: range } },
    { $unwind: '$items' },
    { $match: { 'items.product': productId, 'items.receivedQuantity': { $gt: 0 } } },
    {
      $group: {
        _id: '$items.unitId',
        quantity: {
          $sum: {
            $subtract: ['$items.receivedQuantity', { $ifNull: ['$items.kaatQuantity', 0] }],
          },
        },
      },
    },
  ]);
}

/** Base units and packs (`count`) per unit id on completed sales made in the range. */
function soldByUnit(productId, range) {
  return Sale.aggregate([
    { $match: { status: 'completed', createdAt: range, 'items.product': productId } },
    { $unwind: '$items' },
    { $match: { 'items.product': productId } },
    {
      $group: {
        _id: '$items.unitId',
        quantity: { $sum: '$items.quantity' },
        packs: { $sum: '$items.count' },
      },
    },
  ]);
}

/**
 * Base units and packs per unit id that came back onto the shelf in the range: restocked returns
 * on sales, and return bills (returns without a receipt), which carry one restocked return each.
 */
function returnedByUnit(productId, range) {
  return Sale.aggregate([
    { $match: { 'returns.createdAt': range, 'items.product': productId } },
    { $unwind: '$returns' },
    { $match: { 'returns.createdAt': range } },
    { $unwind: '$returns.items' },
    { $match: { 'returns.items.restock': true } },
    {
      $project: {
        quantity: '$returns.items.quantity',
        line: {
          $first: {
            $filter: { input: '$items', cond: { $eq: ['$$this._id', '$returns.items.lineId'] } },
          },
        },
      },
    },
    { $match: { 'line.product': productId } },
    {
      $group: {
        _id: '$line.unitId',
        quantity: { $sum: '$quantity' },
        // A pack line is returned in whole packs of its sold size (quantity / count).
        packs: {
          $sum: { $divide: [{ $multiply: ['$quantity', '$line.count'] }, '$line.quantity'] },
        },
      },
    },
  ]);
}

const byUnitId = (rows) => new Map(rows.map((row) => [row._id ? String(row._id) : null, row]));

const toRow = (fields) => ({ ...fields, left: fields.bought - fields.sold + fields.returned });

/**
 * Bought, sold and returned per pack (unit) of a product in the date range (today by default),
 * in packs, plus a "No pack" row in base units for loose lines and packs since removed.
 * `left` is bought - sold + returned: an estimate, as counts, damage and adjustments only change
 * the total stock (`shopQuantity` and `warehouseQuantity`, as it is now).
 */
async function getPackSummary(productId, { dateFrom, dateTo }) {
  const product = await Product.findById(productId, 'units').lean();
  if (!product) {
    throw notFound('PRODUCT_NOT_FOUND', 'Product not found');
  }
  const { timezone } = await getSettings();
  const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: timezone });
  const range = { $gte: start, $lt: end };

  const [bought, sold, returned, levels] = await Promise.all([
    boughtByUnit(product._id, range).then(byUnitId),
    soldByUnit(product._id, range).then(byUnitId),
    returnedByUnit(product._id, range).then(byUnitId),
    getStockLevels([product._id]),
  ]);

  const unitIds = new Set(product.units.map((unit) => String(unit._id)));
  const packs = product.units.map((unit) => {
    const unitId = String(unit._id);
    return toRow({
      unitId,
      label: unit.label,
      barcode: unit.barcode ?? null,
      unitQuantity: unit.quantity,
      bought: (bought.get(unitId)?.quantity ?? 0) / unit.quantity,
      sold: sold.get(unitId)?.packs ?? 0,
      returned: returned.get(unitId)?.packs ?? 0,
    });
  });
  // Lines without a pack, or of a pack the product no longer has, in base units.
  const baseUnits = (rows) =>
    [...rows].reduce((sum, [unitId, row]) => (unitIds.has(unitId) ? sum : sum + row.quantity), 0);
  const noPack = toRow({
    unitId: null,
    label: NO_PACK_LABEL,
    barcode: null,
    unitQuantity: 1,
    bought: baseUnits(bought),
    sold: baseUnits(sold),
    returned: baseUnits(returned),
  });

  const stock = levels.get(String(product._id));
  return {
    packs: [...packs, noPack],
    shopQuantity: stock.shop.quantity,
    warehouseQuantity: stock.warehouse.quantity,
  };
}

module.exports = { getPackSummary };
