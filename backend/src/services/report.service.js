const { Types } = require('mongoose');
const { zonedDayRange } = require('../lib/dates');
const { lineTotal } = require('../lib/pricing');
const { Product } = require('../models/Product');
const { Sale } = require('../models/Sale');
const { Stock } = require('../models/Stock');
const { StockBatch } = require('../models/StockBatch');
const { Supplier } = require('../models/Supplier');
const { checkPermission } = require('../models/User');
const { getSettings } = require('./settings.service');

const TOP_SUPPLIERS = 10;

async function dateRangeFilter({ dateFrom, dateTo }) {
  const { timezone } = await getSettings();
  const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: timezone });
  return { range: { $gte: start, $lt: end }, timezone };
}

/** Sale totals, cost of goods sold and per-cashier and per-day rows in one pass. */
function aggregateSales(match, timezone) {
  return Sale.aggregate([
    { $match: match },
    { $sort: { createdAt: 1 } },
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              saleCount: { $sum: 1 },
              grossSales: { $sum: '$subtotal' },
              discounts: { $sum: '$discount' },
              netSales: { $sum: '$total' },
              cost: { $sum: { $sum: '$items.lineCost' } },
            },
          },
        ],
        byCashier: [
          {
            $group: {
              _id: '$cashier',
              name: { $last: '$cashierName' },
              saleCount: { $sum: 1 },
              netSales: { $sum: '$total' },
            },
          },
          { $sort: { netSales: -1, _id: 1 } },
        ],
        byDay: [
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone } },
              saleCount: { $sum: 1 },
              netSales: { $sum: '$total' },
            },
          },
          { $sort: { _id: 1 } },
        ],
      },
    },
  ]);
}

/** Refunds given in the range, and the cost of the refunded goods that went back on the shelf. */
async function aggregateReturns(scope, range) {
  const [row] = await Sale.aggregate([
    { $match: { ...scope, 'returns.createdAt': range } },
    { $unwind: '$returns' },
    { $match: { 'returns.createdAt': range } },
    {
      $group: {
        _id: null,
        refunds: { $sum: '$returns.refundTotal' },
        restockedCost: {
          $sum: {
            $sum: {
              $map: {
                input: { $filter: { input: '$returns.items', cond: '$$this.restock' } },
                in: '$$this.cost',
              },
            },
          },
        },
      },
    },
  ]);
  return row ?? { refunds: 0, restockedCost: 0 };
}

/**
 * Completed sales in the date range (today by default). Without the `reports`
 * permission a user only sees their own, without profit. Refunds count by return date.
 * grossProfit = netSales - refunds - (cost of goods sold - cost of restocked returns).
 */
async function salesSummary({ actor, dateFrom, dateTo, cashierId }) {
  const fullReport = await checkPermission(actor, 'reports');
  const { range, timezone } = await dateRangeFilter({ dateFrom, dateTo });
  const cashier = fullReport ? cashierId : actor.userId;
  const scope = cashier ? { cashier: new Types.ObjectId(cashier) } : {};

  const [[sales], returns] = await Promise.all([
    aggregateSales({ ...scope, status: 'completed', createdAt: range }, timezone),
    aggregateReturns(scope, range),
  ]);
  const totals = sales.totals[0] ?? {
    saleCount: 0,
    grossSales: 0,
    discounts: 0,
    netSales: 0,
    cost: 0,
  };

  const summary = {
    saleCount: totals.saleCount,
    grossSales: totals.grossSales,
    discounts: totals.discounts,
    netSales: totals.netSales,
    refunds: returns.refunds,
    averageBasket: totals.saleCount > 0 ? Math.round(totals.netSales / totals.saleCount) : 0,
  };
  if (fullReport) {
    summary.grossProfit =
      totals.netSales - returns.refunds - (totals.cost - returns.restockedCost);
  }

  return {
    summary,
    byCashier: sales.byCashier.map((row) => ({
      cashier: { id: String(row._id), name: row.name },
      saleCount: row.saleCount,
      netSales: row.netSales,
    })),
    byDay: sales.byDay.map((row) => ({
      date: row._id,
      saleCount: row.saleCount,
      netSales: row.netSales,
    })),
  };
}

/** Best sellers by line revenue (before the bill discount and returns). */
async function topProducts({ dateFrom, dateTo, limit }) {
  const { range } = await dateRangeFilter({ dateFrom, dateTo });
  const rows = await Sale.aggregate([
    { $match: { status: 'completed', createdAt: range } },
    { $sort: { createdAt: 1 } },
    { $unwind: '$items' },
    {
      $group: {
        _id: '$items.product',
        name: { $last: '$items.name' },
        unitType: { $last: '$items.unitType' },
        quantity: { $sum: '$items.quantity' },
        revenue: { $sum: '$items.lineTotal' },
      },
    },
    { $sort: { revenue: -1, _id: 1 } },
    { $limit: limit },
  ]);

  return rows.map((row) => ({
    productId: String(row._id),
    name: row.name,
    unitType: row.unitType,
    quantity: row.quantity,
    revenue: row.revenue,
  }));
}

/**
 * Stock value at average cost per location, low-stock counts (active products,
 * same rule as the products list) and the number of expired batches still on hand.
 */
async function stockValue() {
  const [rows, expiredBatches] = await Promise.all([
    Stock.aggregate([
      { $match: { $or: [{ quantity: { $gt: 0 } }, { lowStockThreshold: { $gt: 0 } }] } },
      {
        $lookup: {
          from: Product.collection.name,
          localField: 'product',
          foreignField: '_id',
          as: 'product',
        },
      },
      { $unwind: '$product' },
      {
        $project: {
          location: 1,
          quantity: 1,
          lowStockThreshold: 1,
          avgCost: '$product.avgCost',
          unitType: '$product.unitType',
          isActive: '$product.isActive',
        },
      },
    ]),
    StockBatch.countDocuments({ quantity: { $gt: 0 }, expiryDate: { $lt: new Date() } }),
  ]);

  const value = { warehouse: 0, shop: 0 };
  const lowStock = { warehouse: 0, shop: 0 };
  for (const row of rows) {
    if (row.quantity > 0) {
      value[row.location] += lineTotal(row.quantity, row.avgCost, row.unitType);
    }
    if (row.isActive && row.lowStockThreshold > 0 && row.quantity <= row.lowStockThreshold) {
      lowStock[row.location] += 1;
    }
  }

  return {
    warehouse: value.warehouse,
    shop: value.shop,
    total: value.warehouse + value.shop,
    lowStock,
    expiredBatches,
  };
}

/** What the shop owes: the total and the suppliers with the largest balances. */
async function supplierPayables() {
  const owed = { balance: { $gt: 0 } };
  const [suppliers, [totals]] = await Promise.all([
    Supplier.find(owed, 'name balance').sort({ balance: -1, _id: 1 }).limit(TOP_SUPPLIERS).lean(),
    Supplier.aggregate([{ $match: owed }, { $group: { _id: null, total: { $sum: '$balance' } } }]),
  ]);

  return {
    total: totals?.total ?? 0,
    suppliers: suppliers.map((supplier) => ({
      id: String(supplier._id),
      name: supplier.name,
      balance: supplier.balance,
    })),
  };
}

module.exports = { salesSummary, topProducts, stockValue, supplierPayables };
