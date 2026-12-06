const { Types } = require('mongoose');
const { zonedDayRange, zonedToday } = require('../lib/dates');
const { badRequest } = require('../lib/errors');
const { lineTotal, mulDivRound } = require('../lib/pricing');
const { escapeRegex } = require('../lib/search');
const { Product } = require('../models/Product');
const { PurchaseOrder } = require('../models/PurchaseOrder');
const { Sale, PAYMENT_METHODS } = require('../models/Sale');
const { Stock } = require('../models/Stock');
const { StockBatch } = require('../models/StockBatch');
const { Supplier } = require('../models/Supplier');
const { checkPermission } = require('../models/User');
const { getSettings } = require('./settings.service');

const TOP_SUPPLIERS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
// Sales saved before payment methods existed count as cash.
const PAYMENT_METHOD = { $ifNull: ['$paymentMethod', 'cash'] };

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
        byPaymentMethod: [
          {
            $group: {
              _id: PAYMENT_METHOD,
              saleCount: { $sum: 1 },
              // Khata credit is not paid now, so it stays out of the method's takings.
              received: { $sum: { $subtract: ['$total', { $ifNull: ['$creditAmount', 0] }] } },
            },
          },
        ],
      },
    },
  ]);
}

/**
 * Refunds given in the range, and the cost of the refunded goods that went back on the shelf,
 * grouped by `groupId` (an expression on `$returns.createdAt`, or null for one row).
 */
function aggregateReturns(scope, range, groupId = null) {
  return Sale.aggregate([
    { $match: { ...scope, 'returns.createdAt': range } },
    { $unwind: '$returns' },
    { $match: { 'returns.createdAt': range } },
    {
      $group: {
        _id: groupId,
        refunds: { $sum: '$returns.refundTotal' },
        creditRefunds: { $sum: { $ifNull: ['$returns.creditRefund', 0] } },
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

  const [[sales], returnsByMethod] = await Promise.all([
    aggregateSales({ ...scope, status: 'completed', createdAt: range }, timezone),
    aggregateReturns(scope, range, PAYMENT_METHOD),
  ]);
  const returns = {
    refunds: returnsByMethod.reduce((sum, row) => sum + row.refunds, 0),
    restockedCost: returnsByMethod.reduce((sum, row) => sum + row.restockedCost, 0),
  };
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
    byPaymentMethod: paymentMethodRows(sales.byPaymentMethod, returnsByMethod),
  };
}

/**
 * One row per payment method, zeros included: bills, amount received (khata part excluded),
 * refunds given back by that method (khata part excluded) and net = received - refunds.
 */
function paymentMethodRows(salesByMethod, returnsByMethod) {
  return PAYMENT_METHODS.map((method) => {
    const { saleCount = 0, received = 0 } = salesByMethod.find((row) => row._id === method) ?? {};
    const { refunds = 0, creditRefunds = 0 } =
      returnsByMethod.find((row) => row._id === method) ?? {};
    const methodRefunds = refunds - creditRefunds;
    return { method, saleCount, received, refunds: methodRefunds, net: received - methodRefunds };
  });
}

// Quantity ranking compares kg, L and pieces, so 1 kg of rice counts like 1 packet.
const SOLD_UNITS = {
  $cond: [{ $eq: ['$unitType', 'piece'] }, '$quantity', { $divide: ['$quantity', 1000] }],
};
const TOP_PRODUCTS_SORT = {
  revenue: [{ $sort: { revenue: -1, _id: 1 } }],
  quantity: [{ $addFields: { soldUnits: SOLD_UNITS } }, { $sort: { soldUnits: -1, revenue: -1, _id: 1 } }],
};

/** Best sellers by line revenue or quantity sold (before the bill discount and returns). */
async function topProducts({ dateFrom, dateTo, limit, sort = 'revenue' }) {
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
    ...TOP_PRODUCTS_SORT[sort],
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

const MAX_DAILY_DAYS = 366;
const SERIES_FIELDS = ['saleCount', 'netSales', 'refunds', 'revenue', 'grossProfit'];

const isoDay = (timestamp) => new Date(timestamp).toISOString().slice(0, 10);

/** `YYYY-MM-DD` keys of every day from `dateFrom` to `dateTo`. */
function dayKeys(dateFrom, dateTo) {
  const keys = [];
  for (let day = Date.parse(dateFrom); day <= Date.parse(dateTo); day += DAY_MS) {
    keys.push(isoDay(day));
  }
  return keys;
}

/** `YYYY-MM` keys of every month from `dateFrom`'s to `dateTo`'s. */
function monthKeys(dateFrom, dateTo) {
  const [year, month] = dateFrom.split('-').map(Number);
  const keys = [];
  for (let index = month - 1; ; index += 1) {
    const key = isoDay(Date.UTC(year, index, 1)).slice(0, 7);
    if (key > dateTo.slice(0, 7)) {
      return keys;
    }
    keys.push(key);
  }
}

/**
 * Completed bills, net sales, refunds (by return date), revenue (net sales less refunds) and gross
 * profit per day or month, zeros included. Same rules as the sales summary, so totals match it.
 */
async function salesSeries({ dateFrom, dateTo, timezone, period }) {
  const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: timezone });
  const range = { $gte: start, $lt: end };
  const format = period === 'day' ? '%Y-%m-%d' : '%Y-%m';
  const bucket = (date) => ({ $dateToString: { format, date, timezone } });
  const [sales, returns] = await Promise.all([
    Sale.aggregate([
      { $match: { status: 'completed', createdAt: range } },
      {
        $group: {
          _id: bucket('$createdAt'),
          saleCount: { $sum: 1 },
          netSales: { $sum: '$total' },
          cost: { $sum: { $sum: '$items.lineCost' } },
        },
      },
    ]),
    aggregateReturns({}, range, bucket('$returns.createdAt')),
  ]);

  const salesByKey = new Map(sales.map((row) => [row._id, row]));
  const returnsByKey = new Map(returns.map((row) => [row._id, row]));
  const keys = period === 'day' ? dayKeys(dateFrom, dateTo) : monthKeys(dateFrom, dateTo);
  const rows = keys.map((key) => {
    const { saleCount = 0, netSales = 0, cost = 0 } = salesByKey.get(key) ?? {};
    const { refunds = 0, restockedCost = 0 } = returnsByKey.get(key) ?? {};
    return {
      [period === 'day' ? 'date' : 'month']: key,
      saleCount,
      netSales,
      refunds,
      revenue: netSales - refunds,
      grossProfit: netSales - refunds - (cost - restockedCost),
    };
  });
  const totals = Object.fromEntries(
    SERIES_FIELDS.map((field) => [field, rows.reduce((sum, row) => sum + row[field], 0)]),
  );
  return { rows, totals };
}

/** Bills and net sales per hour of the day (0-23, shop time) for completed sales in the range. */
async function salesByHour({ dateFrom, dateTo, timezone }) {
  const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: timezone });
  const rows = await Sale.aggregate([
    { $match: { status: 'completed', createdAt: { $gte: start, $lt: end } } },
    {
      $group: {
        _id: { $hour: { date: '$createdAt', timezone } },
        saleCount: { $sum: 1 },
        netSales: { $sum: '$total' },
      },
    },
  ]);
  const byHour = new Map(rows.map((row) => [row._id, row]));
  return Array.from({ length: 24 }, (_, hour) => ({
    hour,
    saleCount: byHour.get(hour)?.saleCount ?? 0,
    netSales: byHour.get(hour)?.netSales ?? 0,
  }));
}

/** Sales per day (this month by default, at most 366 days) and per hour of the day. */
async function salesByDay({ dateFrom, dateTo }) {
  const { timezone } = await getSettings();
  const to = dateTo ?? zonedToday(timezone);
  const from = dateFrom ?? `${to.slice(0, 8)}01`;
  if ((Date.parse(to) - Date.parse(from)) / DAY_MS + 1 > MAX_DAILY_DAYS) {
    throw badRequest('RANGE_TOO_LONG', `Choose at most ${MAX_DAILY_DAYS} days`);
  }

  const [series, hours] = await Promise.all([
    salesSeries({ dateFrom: from, dateTo: to, timezone, period: 'day' }),
    salesByHour({ dateFrom: from, dateTo: to, timezone }),
  ]);
  return { dateFrom: from, dateTo: to, days: series.rows, hours, totals: series.totals };
}

/** Sales per month of `year`, or of the last 12 months (this one included) without it. */
async function salesByMonth({ year }) {
  const { timezone } = await getSettings();
  const today = zonedToday(timezone);
  const [thisYear, thisMonth] = today.split('-').map(Number);
  const dateFrom = year ? `${year}-01-01` : isoDay(Date.UTC(thisYear, thisMonth - 12, 1));
  const dateTo = year ? `${year}-12-31` : today;

  const series = await salesSeries({ dateFrom, dateTo, timezone, period: 'month' });
  return { dateFrom, dateTo, months: series.rows, totals: series.totals };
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

const byValue = (a, b) => b.value - a.value;

/**
 * Kaat (stock lost before it was shelved) on purchase orders received in the date range,
 * valued at each line's received unit cost.
 */
async function kaat({ dateFrom, dateTo }) {
  const { range } = await dateRangeFilter({ dateFrom, dateTo });
  const lines = await PurchaseOrder.aggregate([
    { $match: { status: 'received', receivedAt: range, 'items.kaatQuantity': { $gt: 0 } } },
    { $unwind: '$items' },
    { $match: { 'items.kaatQuantity': { $gt: 0 } } },
    { $project: { supplier: 1, supplierName: 1, item: '$items' } },
  ]);

  const products = new Map();
  const suppliers = new Map();
  let total = 0;
  for (const { supplier, supplierName, item } of lines) {
    const value = lineTotal(item.kaatQuantity, item.receivedUnitCost, item.unitType);
    total += value;

    const productId = String(item.product);
    const product = products.get(productId) ?? {
      id: productId,
      name: item.productName,
      unitType: item.unitType,
      quantity: 0,
      value: 0,
    };
    product.quantity += item.kaatQuantity;
    product.value += value;
    products.set(productId, product);

    const supplierId = String(supplier);
    const row = suppliers.get(supplierId) ?? { id: supplierId, name: supplierName, value: 0 };
    row.value += value;
    suppliers.set(supplierId, row);
  }

  return {
    total,
    products: [...products.values()].sort(byValue),
    suppliers: [...suppliers.values()].sort(byValue),
  };
}

const REORDER_SALES_DAYS = 30;

/** A product's units as `{ label, quantity }`, so stock can be shown in whole units. */
const publicUnits = (product) =>
  (product?.units ?? []).map(({ label, quantity }) => ({ label, quantity }));

/** Gross profit and margin % (one decimal, null without revenue) for a row with revenue and cost. */
function withProfit(row) {
  const grossProfit = row.revenue - row.cost;
  const margin = row.revenue > 0 ? Math.round((grossProfit * 1000) / row.revenue) / 10 : null;
  return { ...row, grossProfit, margin };
}

/** Adds `values` to the row for `key` in `rows`, creating it from `base` the first time. */
function addTo(rows, key, base, values) {
  const row = rows.get(key) ?? { ...base, quantity: 0, revenue: 0, cost: 0 };
  row.quantity += values.quantity;
  row.revenue += values.revenue;
  row.cost += values.cost;
  rows.set(key, row);
}

/** Each line's share of the bill total. Rounding the running sum keeps the shares adding up to it. */
function lineShares({ items, subtotal, total }) {
  let running = 0;
  let allocated = 0;
  return items.map((line) => {
    running += line.lineTotal;
    const upToHere = subtotal > 0 ? mulDivRound(running, total, subtotal) : 0;
    const share = upToHere - allocated;
    allocated = upToHere;
    return share;
  });
}

/**
 * Profit per product and per (current) category. Revenue is each sold line's share of the bill
 * total, less refunds by return date; cost is the lines' `lineCost` less restocked returns.
 */
async function profit({ dateFrom, dateTo }) {
  const { range } = await dateRangeFilter({ dateFrom, dateTo });
  const [sales, returns] = await Promise.all([
    Sale.find({ status: 'completed', createdAt: range }, 'items subtotal total').lean(),
    Sale.aggregate([
      { $match: { 'returns.createdAt': range } },
      { $unwind: '$returns' },
      { $match: { 'returns.createdAt': range } },
      { $unwind: '$returns.items' },
      {
        $project: {
          item: '$returns.items',
          line: {
            $first: {
              $filter: { input: '$items', cond: { $eq: ['$$this._id', '$returns.items.lineId'] } },
            },
          },
        },
      },
    ]),
  ]);

  const products = new Map();
  for (const sale of sales) {
    const shares = lineShares(sale);
    sale.items.forEach((line, index) => {
      addTo(products, String(line.product), line, {
        quantity: line.quantity,
        revenue: shares[index],
        cost: line.lineCost,
      });
    });
  }
  for (const { item, line } of returns) {
    addTo(products, String(line.product), line, {
      quantity: -item.quantity,
      revenue: -item.refund,
      cost: item.restock ? -item.cost : 0,
    });
  }

  const current = new Map(
    (
      await Product.find({ _id: { $in: [...products.keys()] } }, 'category units')
        .populate('category', 'name')
        .lean()
    ).map((product) => [String(product._id), product]),
  );
  const categories = new Map();
  const productRows = [...products].map(([id, row]) => {
    const category = current.get(id)?.category;
    const categoryId = category ? String(category._id) : 'none';
    addTo(categories, categoryId, { id: categoryId, name: category?.name ?? 'No category' }, row);
    return withProfit({
      productId: id,
      name: row.name,
      unitType: row.unitType,
      category: category?.name ?? null,
      units: publicUnits(current.get(id)),
      quantity: row.quantity,
      revenue: row.revenue,
      cost: row.cost,
    });
  });
  const totals = productRows.reduce(
    (sum, row) => ({ revenue: sum.revenue + row.revenue, cost: sum.cost + row.cost }),
    { revenue: 0, cost: 0 },
  );
  const byProfit = (a, b) => b.grossProfit - a.grossProfit || a.name.localeCompare(b.name);

  return {
    totals: withProfit(totals),
    products: productRows.sort(byProfit),
    categories: [...categories.values()]
      .map(({ id, name, revenue, cost }) => withProfit({ id, name, revenue, cost }))
      .sort(byProfit),
  };
}

/** Total stock per product (both locations) with its thresholds, from the stock rows. */
async function stockByProduct(filter = {}) {
  const rows = await Stock.find(filter, 'product location quantity lowStockThreshold').lean();
  const stock = new Map();
  for (const row of rows) {
    const key = String(row.product);
    const entry = stock.get(key) ?? {
      quantity: { warehouse: 0, shop: 0, total: 0 },
      lowStockThreshold: { warehouse: 0, shop: 0 },
    };
    entry.quantity[row.location] = row.quantity;
    entry.quantity.total += row.quantity;
    entry.lowStockThreshold[row.location] = row.lowStockThreshold;
    stock.set(key, entry);
  }
  return stock;
}

/** Active products with stock on hand but no completed sale in the last `days` days, by value. */
async function deadStock({ days }) {
  const since = new Date(Date.now() - days * DAY_MS);
  const sold = await Sale.distinct('items.product', { status: 'completed', createdAt: { $gte: since } });
  const products = await Product.find(
    { _id: { $nin: sold }, isActive: true },
    'name unitType units avgCost category',
  )
    .populate('category', 'name')
    .lean();
  const stock = await stockByProduct({ product: { $in: products.map((product) => product._id) } });

  const rows = products
    .map((product) => {
      const quantity = stock.get(String(product._id))?.quantity ?? { total: 0 };
      return {
        productId: String(product._id),
        name: product.name,
        unitType: product.unitType,
        category: product.category?.name ?? null,
        units: publicUnits(product),
        quantity,
        avgCost: product.avgCost,
        value: lineTotal(quantity.total, product.avgCost, product.unitType),
      };
    })
    .filter((row) => row.quantity.total > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));

  return { days, total: rows.reduce((sum, row) => sum + row.value, 0), products: rows };
}

/** Units sold (less returns) per product since `since`. */
async function soldQuantities(since) {
  const rows = await Sale.aggregate([
    { $match: { status: 'completed', createdAt: { $gte: since } } },
    { $unwind: '$items' },
    {
      $group: {
        _id: '$items.product',
        quantity: { $sum: { $subtract: ['$items.quantity', '$items.returnedQuantity'] } },
      },
    },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.quantity]));
}

/** Supplier (only while active) and unit cost of each product's latest received order line. */
async function lastPurchases(productIds) {
  const rows = await PurchaseOrder.aggregate([
    { $match: { status: 'received', 'items.product': { $in: productIds } } },
    { $sort: { receivedAt: -1, _id: -1 } },
    { $unwind: '$items' },
    { $match: { 'items.product': { $in: productIds }, 'items.receivedQuantity': { $gt: 0 } } },
    {
      $group: {
        _id: '$items.product',
        supplier: { $first: '$supplier' },
        supplierName: { $first: '$supplierName' },
        unitCost: { $first: '$items.receivedUnitCost' },
      },
    },
  ]);
  const active = new Set(
    (await Supplier.distinct('_id', { _id: { $in: rows.map((row) => row.supplier) }, isActive: true }))
      .map(String),
  );
  return new Map(
    rows.map((row) => [
      String(row._id),
      {
        supplier: active.has(String(row.supplier))
          ? { id: String(row.supplier), name: row.supplierName }
          : null,
        unitCost: row.unitCost,
      },
    ]),
  );
}

/**
 * Reorder suggestions for active products: enough for `days` days at the last 30 days' average
 * daily sales, and at least twice the total low-stock threshold for products at or below it.
 * Rounded up to the product's first unit size. Only products that need ordering are returned.
 */
async function reorder({ days }) {
  const products = await Product.find({ isActive: true }, 'name unitType units lastCost')
    .sort({ name: 1, _id: 1 })
    .lean();
  const productIds = products.map((product) => product._id);
  const [stock, sold, purchases] = await Promise.all([
    stockByProduct({ product: { $in: productIds } }),
    soldQuantities(new Date(Date.now() - REORDER_SALES_DAYS * DAY_MS)),
    lastPurchases(productIds),
  ]);

  const rows = [];
  for (const product of products) {
    const id = String(product._id);
    const { quantity, lowStockThreshold } = stock.get(id) ?? {
      quantity: { warehouse: 0, shop: 0, total: 0 },
      lowStockThreshold: { warehouse: 0, shop: 0 },
    };
    const soldQuantity = sold.get(id) ?? 0;
    const avgDaily = soldQuantity / REORDER_SALES_DAYS;
    const threshold = lowStockThreshold.warehouse + lowStockThreshold.shop;
    // Whole base units: sold × days ÷ 30 rounded up, so float error never orders an extra step.
    let needed = Math.ceil((soldQuantity * days) / REORDER_SALES_DAYS) - quantity.total;
    if (threshold > 0 && quantity.total <= threshold) {
      needed = Math.max(needed, threshold * 2 - quantity.total);
    }
    if (needed <= 0) {
      continue;
    }

    const unit = product.units[0];
    const step = unit?.quantity ?? 1;
    const purchase = purchases.get(id);
    rows.push({
      productId: id,
      name: product.name,
      unitType: product.unitType,
      unit: unit ? { label: unit.label, quantity: unit.quantity } : null,
      units: publicUnits(product),
      stock: quantity,
      lowStockThreshold,
      avgDaily: Math.round(avgDaily * 10) / 10,
      suggestedQuantity: Math.ceil(needed / step) * step,
      lastSupplier: purchase?.supplier ?? null,
      lastCost: purchase?.unitCost ?? product.lastCost,
    });
  }
  return { days, salesDays: REORDER_SALES_DAYS, products: rows };
}

const LOW_MARGIN_PERCENT = 5;
const MARGINS_LIMIT = 5000;
const FLAG_ORDER = Object.freeze([null, 'low', 'negative']);

/** Margin as a % of the price, one decimal; null when the price is 0. */
const percentOf = (margin, price) => (price > 0 ? Math.round((margin * 1000) / price) / 10 : null);

/** `{ margin, marginPercent, flag }` for a price and cost; flag is 'negative', 'low' or null. */
function marginOf(price, cost) {
  const margin = price - cost;
  const marginPercent = percentOf(margin, price);
  let flag = null;
  if (margin < 0) {
    flag = 'negative';
  } else if (marginPercent !== null && marginPercent < LOW_MARGIN_PERCENT) {
    flag = 'low';
  }
  return { margin, marginPercent, flag };
}

/**
 * Margin per price unit (salePrice - avgCost) of active products, and of each unit with its
 * own fixed price. `flag`: 'no_cost' without a cost yet, else the worst of 'negative' and 'low'.
 */
async function margins({ search, categoryId }) {
  const filter = { isActive: true };
  if (categoryId) {
    filter.category = categoryId;
  }
  if (search) {
    filter.name = new RegExp(escapeRegex(search), 'i');
  }
  const fields = 'name category unitType salePrice units avgCost lastCost';
  const products = await Product.find(filter, fields)
    .populate('category', 'name')
    .sort({ name: 1, _id: 1 })
    .limit(MARGINS_LIMIT)
    .lean();
  const stock = await stockByProduct({ product: { $in: products.map((product) => product._id) } });

  const rows = products.map((product) => {
    const base = marginOf(product.salePrice, product.avgCost);
    const unitPrices = product.units
      .filter((unit) => unit.priceOverride !== null && unit.priceOverride !== undefined)
      .map((unit) => {
        const cost = lineTotal(unit.quantity, product.avgCost, product.unitType);
        return {
          label: unit.label,
          quantity: unit.quantity,
          price: unit.priceOverride,
          cost,
          ...marginOf(unit.priceOverride, cost),
        };
      });
    const worst = [base, ...unitPrices]
      .map((row) => row.flag)
      .reduce((a, b) => (FLAG_ORDER.indexOf(b) > FLAG_ORDER.indexOf(a) ? b : a), null);
    return {
      productId: String(product._id),
      name: product.name,
      category: product.category
        ? { id: String(product.category._id), name: product.category.name }
        : null,
      unitType: product.unitType,
      units: publicUnits(product),
      stock: stock.get(String(product._id))?.quantity ?? { warehouse: 0, shop: 0, total: 0 },
      lastCost: product.lastCost,
      avgCost: product.avgCost,
      salePrice: product.salePrice,
      margin: base.margin,
      marginPercent: base.marginPercent,
      unitPrices,
      flag: product.avgCost === 0 ? 'no_cost' : worst,
    };
  });
  return { lowMarginPercent: LOW_MARGIN_PERCENT, products: rows };
}

module.exports = {
  salesSummary,
  salesByDay,
  salesByMonth,
  topProducts,
  stockValue,
  supplierPayables,
  kaat,
  profit,
  deadStock,
  reorder,
  margins,
};
