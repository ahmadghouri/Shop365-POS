const { Types } = require('mongoose');
const { zonedDayRange, zonedToday } = require('../lib/dates');
const { badRequest, notFound } = require('../lib/errors');
const { lineTotal, mulDivRound } = require('../lib/pricing');
const { escapeRegex } = require('../lib/search');
const { AuditLog } = require('../models/AuditLog');
const { DEFAULT_DEPARTMENT } = require('../models/Category');
const { DrawerEntry } = require('../models/DrawerEntry');
const { OnlineOrder } = require('../models/OnlineOrder');
const { Product } = require('../models/Product');
const { PurchaseOrder } = require('../models/PurchaseOrder');
const { Sale, PAYMENT_METHODS, SALE_CHANNELS } = require('../models/Sale');
const { Stock, LOCATIONS } = require('../models/Stock');
const { StockBatch } = require('../models/StockBatch');
const { Supplier } = require('../models/Supplier');
const { VoidedItem } = require('../models/VoidedItem');
const { WriteOff } = require('../models/WriteOff');
const { checkPermission, MANAGEMENT_ROLES } = require('../models/User');
const { DELIVERY_SOURCES } = require('../validators/report.validators');
const { getSettings } = require('./settings.service');

const TOP_SUPPLIERS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
// Sales saved before payment methods existed count as cash.
const PAYMENT_METHOD = { $ifNull: ['$paymentMethod', 'cash'] };
// A sale's cost: its lines' `lineCost` plus later settlements ($sum skips lines saved without one).
const SALE_COST = { $add: [{ $sum: '$items.lineCost' }, { $sum: '$items.costAdjustment' }] };
// Lines of a sale with pieces still waiting for a cost (sold before their stock arrived).
const COST_PENDING_LINES = {
  $size: { $filter: { input: '$items', cond: { $gt: ['$$this.costPending', 0] } } },
};

// Sales saved before channels existed are till sales.
const CHANNEL = { $ifNull: ['$channel', 'till'] };
const TILL_SALES = { channel: { $in: ['till', null] } };

/** Match for one channel's sales, or every sale. */
function channelMatch(channel) {
  if (channel === 'till') {
    return TILL_SALES;
  }
  return channel ? { channel } : {};
}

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
              // Gross is before item discounts; discounts count item and bill discounts.
              grossSales: { $sum: { $add: ['$subtotal', { $sum: '$items.discount' }] } },
              discounts: { $sum: { $add: ['$discount', { $sum: '$items.discount' }] } },
              netSales: { $sum: '$total' },
              cost: { $sum: SALE_COST },
              costPendingLines: { $sum: COST_PENDING_LINES },
            },
          },
        ],
        // Online sales have no cashier: they are in `byChannel`.
        byCashier: [
          { $match: TILL_SALES },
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
        byChannel: [
          {
            $group: {
              _id: CHANNEL,
              saleCount: { $sum: 1 },
              netSales: { $sum: '$total' },
              cost: { $sum: { $sum: '$items.lineCost' } },
            },
          },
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
 * permission a user only sees their own, without profit, and a cashier only today's.
 * A cashier given `reports` picks the dates like management.
 * Refunds count by return date.
 * grossProfit = netSales - refunds - (cost of goods sold - cost of restocked returns).
 * With profit, `costPendingLines` counts sold lines still waiting for a cost, so it is not final.
 */
async function salesSummary({ actor, dateFrom, dateTo, cashierId, channel }) {
  const fullReport = await checkPermission(actor, 'reports');
  const days = fullReport || MANAGEMENT_ROLES.includes(actor.role) ? { dateFrom, dateTo } : {};
  const { range, timezone } = await dateRangeFilter(days);
  const cashier = fullReport ? cashierId : actor.userId;
  // A cashier's own sales are till sales: online sales are only recorded under the owner's name.
  const scope = cashier
    ? { cashier: new Types.ObjectId(cashier), ...channelMatch(channel ?? 'till') }
    : channelMatch(channel);
  if (cashier && channel === 'online') {
    scope.channel = { $in: [] };
  }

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
    costPendingLines: 0,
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
    ...(fullReport ? { costPendingLines: totals.costPendingLines } : {}),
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
    byChannel: channelRows(sales.byChannel, returns, fullReport),
    byPaymentMethod: paymentMethodRows(sales.byPaymentMethod, returnsByMethod),
  };
}

/**
 * Shop (till) and Online side by side, zeros included. Returns are only taken at the till, so
 * they come off the till row. Profit only with the `reports` permission.
 */
function channelRows(salesByChannel, returns, fullReport) {
  return SALE_CHANNELS.map((channel) => {
    const { saleCount = 0, netSales = 0, cost = 0 } =
      salesByChannel.find((row) => row._id === channel) ?? {};
    const isTill = channel === 'till';
    const refunds = isTill ? returns.refunds : 0;
    const row = { channel, saleCount, netSales, refunds };
    if (fullReport) {
      row.grossProfit = netSales - refunds - (cost - (isTill ? returns.restockedCost : 0));
    }
    return row;
  });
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
async function topProducts({ dateFrom, dateTo, limit, sort = 'revenue', channel }) {
  const { range } = await dateRangeFilter({ dateFrom, dateTo });
  const rows = await Sale.aggregate([
    { $match: { status: 'completed', createdAt: range, ...channelMatch(channel) } },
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

/** `{ field: sum }` of `fields` over `rows`. */
const sumOf = (rows, fields) =>
  Object.fromEntries(fields.map((field) => [field, rows.reduce((sum, row) => sum + row[field], 0)]));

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
          cost: { $sum: SALE_COST },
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
  return { rows, totals: sumOf(rows, SERIES_FIELDS) };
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

/** `{ dateFrom, dateTo }` of the last 12 months in `timezone`, this one included up to today. */
function lastTwelveMonths(timezone) {
  const today = zonedToday(timezone);
  const [thisYear, thisMonth] = today.split('-').map(Number);
  return { dateFrom: isoDay(Date.UTC(thisYear, thisMonth - 12, 1)), dateTo: today };
}

/** Sales per month of `year`, or of the last 12 months (this one included) without it. */
async function salesByMonth({ year }) {
  const { timezone } = await getSettings();
  const { dateFrom, dateTo } = year
    ? { dateFrom: `${year}-01-01`, dateTo: `${year}-12-31` }
    : lastTwelveMonths(timezone);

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

/** Write-offs approved in `range` (a `reviewedAt` filter). */
const approvedWriteOffs = (range) =>
  WriteOff.find({ status: 'approved', reviewedAt: range })
    .select('items createdBy createdByName')
    .lean();

/** A write-off line's value at the average cost saved on approval. */
const writeOffValue = (item) => lineTotal(item.quantity, item.unitCost ?? 0, item.unitType);

/** A line approved while its product had no cost yet: its loss counts as 0. */
const noCostLine = (item) => !(item.unitCost > 0);

/**
 * Stock loss: approved write-offs (wastage, damage, expiry) approved in the date range, valued at
 * the average cost saved on approval. Totals per reason, per product and per person who asked.
 * `noCostItems` counts lines approved while the product had no cost: they add 0 to the loss.
 */
async function stockLoss({ dateFrom, dateTo }) {
  const { range } = await dateRangeFilter({ dateFrom, dateTo });
  const writeOffs = await approvedWriteOffs(range);

  const reasons = new Map();
  const products = new Map();
  const people = new Map();
  let total = 0;
  let noCostItems = 0;
  for (const writeOff of writeOffs) {
    const personId = String(writeOff.createdBy);
    const person = people.get(personId) ?? {
      id: personId,
      name: writeOff.createdByName,
      count: 0,
      value: 0,
    };
    person.count += 1;
    people.set(personId, person);

    for (const item of writeOff.items) {
      const value = writeOffValue(item);
      total += value;
      person.value += value;
      noCostItems += noCostLine(item) ? 1 : 0;

      const reason = reasons.get(item.reason) ?? { reason: item.reason, value: 0 };
      reason.value += value;
      reasons.set(item.reason, reason);

      const productId = String(item.product);
      const product = products.get(productId) ?? {
        id: productId,
        name: item.productName,
        unitType: item.unitType,
        quantity: 0,
        value: 0,
        noCost: false,
      };
      product.quantity += item.quantity;
      product.value += value;
      product.noCost ||= noCostLine(item);
      products.set(productId, product);
    }
  }

  return {
    total,
    count: writeOffs.length,
    noCostItems,
    reasons: [...reasons.values()].sort(byValue),
    products: [...products.values()].sort(byValue),
    people: [...people.values()].sort(byValue),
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

// Sold totals of a profit row; `costPending` is base units still waiting for a cost.
const NO_SALES = Object.freeze({
  quantity: 0,
  revenue: 0,
  cost: 0,
  costPending: 0,
  costPendingLines: 0,
});

/** Adds `values` to the row for `key` in `rows`, creating it from `base` the first time. */
function addTo(rows, key, base, values) {
  const row = rows.get(key) ?? { ...base, ...NO_SALES };
  for (const field of Object.keys(NO_SALES)) {
    row[field] += values[field];
  }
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
 * Sold lines of completed sales and returned lines (by return date) in the range, as the profit
 * report counts them: a sold line brings its share of the bill total, its `lineCost` plus later
 * settlements and its pieces still waiting for a cost; a return takes back its refund, and its
 * cost when restocked. `productId` keeps one product's lines. Entries: `{ line, at, returned,
 * quantity, revenue, cost, costPending, costPendingLines, discount }`, where `line` is the sold
 * line and `discount` its item discount plus its share of the bill discount (0 on a return).
 * `channel` keeps the sales of one channel (returns are only taken at the till).
 */
async function profitLines(range, productId, channel) {
  const product = productId ? new Types.ObjectId(productId) : null;
  const ofProduct = product ? { 'items.product': product } : {};
  const [sales, returns] = await Promise.all([
    Sale.find(
      { status: 'completed', createdAt: range, ...ofProduct, ...channelMatch(channel) },
      'items subtotal discount total createdAt',
    ).lean(),
    Sale.aggregate([
      { $match: { 'returns.createdAt': range, ...ofProduct } },
      { $unwind: '$returns' },
      { $match: { 'returns.createdAt': range } },
      { $unwind: '$returns.items' },
      {
        $project: {
          at: '$returns.createdAt',
          item: '$returns.items',
          line: {
            $first: {
              $filter: { input: '$items', cond: { $eq: ['$$this._id', '$returns.items.lineId'] } },
            },
          },
        },
      },
      ...(product ? [{ $match: { 'line.product': product } }] : []),
    ]),
  ]);

  const lines = [];
  for (const sale of sales) {
    const shares = lineShares(sale);
    // The bill discount is shared over the lines like the bill total.
    const billDiscounts = lineShares({ ...sale, total: sale.discount ?? 0 });
    sale.items.forEach((line, index) => {
      if (!product || product.equals(line.product)) {
        const values = {
          quantity: line.quantity,
          revenue: shares[index],
          cost: line.lineCost + (line.costAdjustment ?? 0),
          costPending: line.costPending ?? 0,
          costPendingLines: line.costPending > 0 ? 1 : 0,
          discount: (line.discount ?? 0) + billDiscounts[index],
        };
        lines.push({ line, at: sale.createdAt, returned: false, ...values });
      }
    });
  }
  for (const { at, item, line } of returns) {
    const cost = item.restock ? -item.cost : 0;
    const values = { quantity: -item.quantity, revenue: -item.refund, cost, discount: 0 };
    lines.push({ ...NO_SALES, line, at, returned: true, ...values });
  }
  return lines;
}

/**
 * Profit per product and per (current) category. Revenue is each sold line's share of the bill
 * total, less refunds by return date; cost is the lines' `lineCost` plus later settlements, less
 * restocked returns. `costPending` (base units) and `costPendingLines` show cost not yet final.
 */
async function profit({ dateFrom, dateTo }) {
  const { range } = await dateRangeFilter({ dateFrom, dateTo });
  const products = new Map();
  for (const { line, ...values } of await profitLines(range)) {
    addTo(products, String(line.product), line, values);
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
      costPending: row.costPending,
      costPendingLines: row.costPendingLines,
    });
  });
  const totals = sumOf(productRows, ['revenue', 'cost', 'costPendingLines']);
  const byProfit = (a, b) => b.grossProfit - a.grossProfit || a.name.localeCompare(b.name);

  return {
    totals: withProfit(totals),
    products: productRows.sort(byProfit),
    categories: [...categories.values()]
      .map(({ id, name, revenue, cost, costPendingLines }) =>
        withProfit({ id, name, revenue, cost, costPendingLines }),
      )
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

/** Units sold (less returns) per product since `since`; only of `productIds` (ObjectIds) when given. */
async function soldQuantities(since, productIds) {
  const ofProducts = productIds ? [{ $match: { 'items.product': { $in: productIds } } }] : [];
  const rows = await Sale.aggregate([
    { $match: { status: 'completed', createdAt: { $gte: since } } },
    ...ofProducts,
    { $unwind: '$items' },
    ...ofProducts,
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

const PRODUCT_FIELDS = 'name category unitType units salePrice avgCost lastCost shopOnly isActive';
const NO_STOCK = Object.freeze({
  quantity: { warehouse: 0, shop: 0, total: 0 },
  lowStockThreshold: { warehouse: 0, shop: 0 },
});
// Nothing written off in the range.
const NO_LOSS = Object.freeze({ quantity: 0, value: 0, noCost: false });

/** Highest first (lowest first with `ascending`); rows without a value always come last. */
const byFigure = (valueOf, { ascending = false } = {}) => (a, b) => {
  const [first, second] = [valueOf(a), valueOf(b)];
  if (first === null || second === null) {
    return Number(first === null) - Number(second === null);
  }
  return ascending ? first - second : second - first;
};

const OVERVIEW_SORT = Object.freeze({
  value: (a, b) => b.stockValue - a.stockValue,
  retail: (a, b) => b.retailValue - a.retailValue,
  expectedProfit: byFigure((row) => row.expectedProfit),
  marginHigh: byFigure((row) => row.margin),
  marginLow: byFigure((row) => row.margin, { ascending: true }),
  revenue: (a, b) => b.sold.revenue - a.sold.revenue,
  earned: (a, b) => b.sold.grossProfit - a.sold.grossProfit,
  loss: (a, b) => b.writtenOff.value - a.writtenOff.value,
  // Products come sorted by name.
  name: () => 0,
});
// Which rows each `stock` filter keeps, looking at the stock of `locations` only.
const OVERVIEW_STOCK_FILTER = Object.freeze({
  in: (row, locations) => locations.some((at) => row.quantity[at] > 0),
  // At or below the low stock level, like the dashboard's low stock count.
  low: (row, locations) =>
    row.isActive &&
    locations.some(
      (at) => row.lowStockThreshold[at] > 0 && row.quantity[at] <= row.lowStockThreshold[at],
    ),
  out: (row, locations) => locations.every((at) => row.quantity[at] <= 0),
  minus: (row, locations) => locations.some((at) => row.quantity[at] < 0),
  unsold: (row, locations) =>
    row.sold.quantity <= 0 && locations.some((at) => row.quantity[at] > 0),
  noCost: (row) => row.noCost,
  belowCost: (row) => !row.noCost && row.salePrice < row.avgCost,
});
// Product edits in the audit log that change what it sells or costs for.
const PRICE_FIELDS = Object.freeze(['salePrice', 'avgCost', 'lastCost']);

const pageInfo = (page, limit, total) => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});

/** One page of `rows` with its pagination. */
const pageOf = (rows, page, limit) => ({
  rows: rows.slice((page - 1) * limit, page * limit),
  pagination: pageInfo(page, limit, rows.length),
});

/**
 * Stock at `locations` valued at average cost and at the sale price (offer and unit prices are
 * not used), with the expected profit and its margin %. Stock below zero counts as 0. A product
 * without a cost yet (`noCost`) has no expected profit or margin, rather than its whole price.
 */
function stockValues(product, quantity, locations = LOCATIONS) {
  const valueAt = (price) =>
    locations.reduce(
      (sum, location) =>
        sum + (quantity[location] > 0 ? lineTotal(quantity[location], price, product.unitType) : 0),
      0,
    );
  const stockValue = valueAt(product.avgCost);
  const retailValue = valueAt(product.salePrice);
  const noCost = product.avgCost === 0;
  if (noCost) {
    return { stockValue, retailValue, expectedProfit: null, margin: null, noCost };
  }
  const expectedProfit = retailValue - stockValue;
  return {
    stockValue,
    retailValue,
    expectedProfit,
    margin: percentOf(expectedProfit, retailValue),
    noCost,
  };
}

/**
 * Totals of stock rows: values, and the expected profit and margin of the rows with a cost
 * (their retail value is the margin's base).
 */
function stockTotals(rows) {
  const costed = rows.filter((row) => !row.noCost);
  const totals = sumOf(rows, ['stockValue', 'retailValue']);
  const expectedProfit = costed.reduce((sum, row) => sum + row.expectedProfit, 0);
  const costedRetail = costed.reduce((sum, row) => sum + row.retailValue, 0);
  return { ...totals, expectedProfit, margin: percentOf(expectedProfit, costedRetail) };
}

/** A product with its stock at both locations, prices and the stock's values at `locations`. */
function productStockRow(product, { quantity, lowStockThreshold }, locations) {
  return {
    productId: String(product._id),
    name: product.name,
    category: product.category
      ? { id: String(product.category._id), name: product.category.name }
      : null,
    unitType: product.unitType,
    units: publicUnits(product),
    shopOnly: product.shopOnly,
    isActive: product.isActive,
    quantity,
    lowStockThreshold,
    avgCost: product.avgCost,
    lastCost: product.lastCost,
    salePrice: product.salePrice,
    ...stockValues(product, quantity, locations),
  };
}

/**
 * Each product's stock valued at average cost and at its sale price, with its sales in the date
 * range (profit report rules). Lists active products, and inactive ones still holding stock or
 * sold in the range. `summary` covers all of them at both locations, like the stock value report;
 * the rows and `totals` follow the search, category, location and stock filters.
 */
async function stockOverview({
  search,
  categoryId,
  location,
  stock: stockFilter,
  dateFrom,
  dateTo,
  sort,
  page,
  limit,
}) {
  const { range } = await dateRangeFilter({ dateFrom, dateTo });
  const [products, stock, lines, writeOffs] = await Promise.all([
    Product.find({}, PRODUCT_FIELDS).populate('category', 'name').sort({ name: 1, _id: 1 }).lean(),
    stockByProduct(),
    profitLines(range),
    approvedWriteOffs(range),
  ]);
  const sold = new Map();
  // Item and bill discounts given on each product's lines in the range.
  const discounts = new Map();
  for (const { line, ...values } of lines) {
    const id = String(line.product);
    addTo(sold, id, {}, values);
    discounts.set(id, (discounts.get(id) ?? 0) + values.discount);
  }
  const totalDiscount = [...discounts.values()].reduce((sum, discount) => sum + discount, 0);

  // Stock written off (wastage, damage, expiry) on write-offs approved in the range, at cost.
  // The rows count only the chosen location's lines; the summary counts both.
  const writtenOff = new Map();
  let totalLoss = 0;
  let noCostItems = 0;
  for (const item of writeOffs.flatMap((writeOff) => writeOff.items)) {
    const value = writeOffValue(item);
    totalLoss += value;
    noCostItems += noCostLine(item) ? 1 : 0;
    if (location && item.location !== location) {
      continue;
    }
    const id = String(item.product);
    const row = writtenOff.get(id) ?? { quantity: 0, value: 0, noCost: false };
    row.quantity += item.quantity;
    row.value += value;
    row.noCost ||= noCostLine(item);
    writtenOff.set(id, row);
  }

  const pattern = search ? new RegExp(escapeRegex(search), 'i') : null;
  const value = { warehouse: 0, shop: 0, retail: 0, costedRetail: 0 };
  // Products holding stock without a cost yet, left out of the expected profit.
  let noCostProducts = 0;
  const listed = [];
  const locations = location ? [location] : LOCATIONS;
  const keepsRow = OVERVIEW_STOCK_FILTER[stockFilter] ?? (() => true);
  for (const product of products) {
    const id = String(product._id);
    const productStock = stock.get(id) ?? NO_STOCK;
    const { quantity } = productStock;
    const inactiveAndIdle =
      !product.isActive && !sold.has(id) && !writtenOff.has(id) && quantity.warehouse === 0;
    if (inactiveAndIdle && quantity.shop === 0) {
      continue;
    }
    for (const at of LOCATIONS) {
      const values = stockValues(product, quantity, [at]);
      value[at] += values.stockValue;
      value.retail += values.retailValue;
      value.costedRetail += values.noCost ? 0 : values.retailValue;
    }
    if (product.avgCost === 0 && (quantity.warehouse > 0 || quantity.shop > 0)) {
      noCostProducts += 1;
    }
    const inCategory = !categoryId || String(product.category?._id) === categoryId;
    if (inCategory && (!pattern || pattern.test(product.name))) {
      const soldRow = withProfit({ ...(sold.get(id) ?? NO_SALES), discount: discounts.get(id) ?? 0 });
      const lossRow = writtenOff.get(id) ?? NO_LOSS;
      const row = {
        ...productStockRow(product, productStock, locations),
        sold: soldRow,
        writtenOff: { ...lossRow },
        profitAfterLoss: soldRow.grossProfit - lossRow.value,
      };
      if (keepsRow(row, locations)) {
        listed.push(row);
      }
    }
  }

  listed.sort(OVERVIEW_SORT[sort]);
  const stockValue = value.warehouse + value.shop;
  const totals = stockTotals(listed);
  const soldTotals = sumOf(
    listed.map((row) => row.sold),
    ['revenue', 'cost', 'costPendingLines', 'discount'],
  );
  const lossTotal = listed.reduce((sum, row) => sum + row.writtenOff.value, 0);
  const { rows, pagination } = pageOf(listed, page, limit);
  return {
    summary: {
      warehouseValue: value.warehouse,
      shopValue: value.shop,
      stockValue,
      retailValue: value.retail,
      expectedProfit: value.costedRetail - stockValue,
      margin: percentOf(value.costedRetail - stockValue, value.costedRetail),
      noCostProducts,
      discount: totalDiscount,
      stockLoss: { value: totalLoss, count: writeOffs.length, noCostItems },
    },
    totals: {
      ...totals,
      sold: withProfit(soldTotals),
      writtenOff: { value: lossTotal },
      profitAfterLoss: soldTotals.revenue - soldTotals.cost - lossTotal,
    },
    products: rows,
    pagination,
  };
}

/**
 * Delivered lines of one product on orders received in the range: billed quantity and amount with
 * tax, less discount.
 */
async function purchasedLines(productId, range) {
  const lines = await PurchaseOrder.aggregate([
    { $match: { status: 'received', 'items.product': productId, receivedAt: range } },
    { $unwind: '$items' },
    { $match: { 'items.product': productId, 'items.receivedQuantity': { $gt: 0 } } },
    { $project: { receivedAt: 1, item: '$items' } },
  ]);
  return lines.map(({ receivedAt, item }) => ({
    receivedAt,
    quantity: item.receivedQuantity,
    amount:
      lineTotal(item.receivedQuantity, item.receivedUnitCost, item.unitType) +
      (item.taxAmount ?? 0) -
      (item.discountAmount ?? 0),
  }));
}

/**
 * One product: its stock and values now; sales (profit report rules), refunds and purchases in the
 * date range; and sold, revenue, profit and bought per month of the last 12 months.
 */
async function productReport({ productId, dateFrom, dateTo }) {
  const product = await Product.findById(productId, PRODUCT_FIELDS)
    .populate('category', 'name')
    .lean();
  if (!product) {
    throw notFound('PRODUCT_NOT_FOUND', 'Product not found');
  }
  const { range, timezone } = await dateRangeFilter({ dateFrom, dateTo });
  const months = lastTwelveMonths(timezone);
  const { start, end } = zonedDayRange({ ...months, timeZone: timezone });
  const monthRange = { $gte: start, $lt: end };
  const [stock, lines, purchases, monthLines, monthPurchases] = await Promise.all([
    stockByProduct({ product: product._id }),
    profitLines(range, productId),
    purchasedLines(product._id, range),
    profitLines(monthRange, productId),
    purchasedLines(product._id, monthRange),
  ]);

  const monthOf = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
  });
  const byMonth = new Map(
    monthKeys(months.dateFrom, months.dateTo).map((month) => [
      month,
      { month, ...NO_SALES, purchasedQuantity: 0 },
    ]),
  );
  for (const line of monthLines) {
    addTo(byMonth, monthOf.format(line.at), {}, line);
  }
  for (const purchase of monthPurchases) {
    byMonth.get(monthOf.format(purchase.receivedAt)).purchasedQuantity += purchase.quantity;
  }
  const returned = lines.filter((line) => line.returned);

  return {
    product: productStockRow(product, stock.get(String(product._id)) ?? NO_STOCK, LOCATIONS),
    period: {
      ...withProfit(sumOf(lines, ['quantity', 'revenue', 'cost', 'costPending'])),
      refunds: returned.reduce((sum, line) => sum - line.revenue, 0),
      returnedQuantity: returned.reduce((sum, line) => sum - line.quantity, 0),
      purchased: sumOf(purchases, ['quantity', 'amount']),
    },
    months: [...byMonth.values()].map(withProfit),
  };
}

/** One product's sold lines on completed, voided and return bills, newest first. */
async function productSales({ productId, page, limit }) {
  const product = new Types.ObjectId(productId);
  const [result] = await Sale.aggregate([
    { $match: { 'items.product': product } },
    { $project: { invoiceNo: 1, status: 1, createdAt: 1, items: 1 } },
    { $unwind: '$items' },
    { $match: { 'items.product': product } },
    { $sort: { createdAt: -1, _id: -1, 'items._id': 1 } },
    {
      $facet: {
        lines: [{ $skip: (page - 1) * limit }, { $limit: limit }],
        total: [{ $count: 'count' }],
      },
    },
  ]);
  return {
    sales: result.lines.map(({ _id, invoiceNo, status, createdAt, items: line }) => ({
      saleId: String(_id),
      invoiceNo,
      status,
      createdAt,
      lineId: String(line._id),
      unitType: line.unitType,
      unitId: line.unitId ? String(line.unitId) : null,
      unitLabel: line.unitLabel ?? null,
      count: line.count ?? null,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      lineTotal: line.lineTotal,
      returnedQuantity: line.returnedQuantity,
    })),
    pagination: pageInfo(page, limit, result.total[0]?.count ?? 0),
  };
}

/** Fixed unit prices changed by one product edit: units after it whose override differs, by label. */
function unitPriceChanges(before, after) {
  const was = new Map(before.map((unit) => [unit.label, unit.priceOverride ?? null]));
  return after
    .map((unit) => ({
      field: 'unitPrice',
      unit: unit.label,
      from: was.get(unit.label) ?? null,
      to: unit.priceOverride ?? null,
    }))
    .filter((change) => change.from !== change.to);
}

/**
 * Sale price, fixed unit price and cost edits of one product from the audit log, newest first,
 * one row per changed value. A null unit price follows the sale price.
 */
async function productPriceChanges({ productId, page, limit }) {
  const entries = await AuditLog.find(
    {
      entityType: 'product',
      entityId: productId,
      action: 'product.update',
      'changes.field': { $in: [...PRICE_FIELDS, 'units'] },
    },
    'actor actorName changes createdAt',
  )
    .sort({ createdAt: -1, _id: -1 })
    .lean();

  const changes = entries.flatMap((entry) =>
    entry.changes
      .flatMap(({ field, from, to }) => {
        if (field === 'units') {
          return unitPriceChanges(from ?? [], to ?? []);
        }
        return PRICE_FIELDS.includes(field) ? [{ field, unit: null, from, to }] : [];
      })
      .map((change, index) => ({
        id: `${entry._id}-${index}`,
        createdAt: entry.createdAt,
        actor: { id: String(entry.actor), name: entry.actorName },
        ...change,
      })),
  );
  const { rows, pagination } = pageOf(changes, page, limit);
  return { changes: rows, pagination };
}

/**
 * Gross, discount and net per department (of the products' current categories), biggest first.
 * Names are in capitals, so ones differing only in letter case are one department.
 */
async function departmentRows(lines) {
  const products = await Product.find(
    { _id: { $in: [...new Set(lines.map(({ line }) => String(line.product)))] } },
    'category',
  )
    .populate('category', 'department')
    .lean();
  const departmentOf = new Map(
    products.map((product) => [String(product._id), product.category?.department]),
  );
  const rows = new Map();
  for (const { line, gross, discount } of lines) {
    const name = (departmentOf.get(String(line.product)) || DEFAULT_DEPARTMENT).toUpperCase();
    const row = rows.get(name) ?? { name, gross: 0, discount: 0, net: 0 };
    row.gross += gross;
    row.discount += discount;
    row.net += gross - discount;
    rows.set(name, row);
  }
  return [...rows.values()].sort((a, b) => b.gross - a.gross || a.name.localeCompare(b.name));
}

/** Cash given back in the range for bills made before it, which its sales do not count. */
async function earlierBillsVoided(range) {
  const bills = await Sale.find(
    { status: 'voided', 'void.at': range, createdAt: { $lt: range.$gte } },
    'total creditAmount paymentMethod',
  ).lean();
  return bills
    .filter((bill) => (bill.paymentMethod ?? 'cash') === 'cash')
    .reduce((sum, bill) => sum + bill.total - (bill.creditAmount ?? 0), 0);
}

/**
 * The till's X-Report of the range (today by default): sales and refunds per department, the
 * totals down to the net sale, what was paid by each method or put on khata, khata payments
 * received, the cash that should have come into the drawers and the items taken off bills.
 * Refunds count by return date, voided bills not at all. Department nets leave out the round-off.
 * Shop365 sales never pass the till: only `online` counts them.
 */
async function xReport({ dateFrom, dateTo }) {
  const { range, timezone } = await dateRangeFilter({ dateFrom, dateTo });
  const [[sales], returnsByMethod, returnsByReceipt, lines, khata, oldVoids, voided, online] =
    await Promise.all([
      aggregateSales({ ...TILL_SALES, status: 'completed', createdAt: range }, timezone),
      aggregateReturns({}, range, PAYMENT_METHOD),
      aggregateReturns({}, range, { $eq: ['$status', 'return'] }),
      profitLines(range, null, 'till'),
      DrawerEntry.aggregate([
        {
          $match: { kind: { $in: ['khata_payment', 'khata_payment_void'] }, createdAt: range },
        },
        { $group: { _id: null, amount: { $sum: '$amount' } } },
      ]),
      earlierBillsVoided(range),
      VoidedItem.aggregate([
        { $match: { voidedAt: range } },
        { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } },
      ]),
      Sale.aggregate([
        { $match: { channel: 'online', status: 'completed', createdAt: range } },
        { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$total' } } },
      ]),
    ]);

  const soldLines = lines
    .filter((row) => !row.returned)
    .map(({ line, discount }) => ({
      line,
      gross: line.lineTotal + (line.discount ?? 0),
      discount,
    }));
  const returnedLines = lines
    .filter((row) => row.returned)
    .map(({ line, revenue }) => ({ line, gross: -revenue, discount: 0 }));
  const [saleDepartments, refundDepartments] = await Promise.all([
    departmentRows(soldLines),
    departmentRows(returnedLines),
  ]);

  const {
    saleCount = 0,
    grossSales = 0,
    discounts = 0,
    netSales = 0,
  } = sales.totals[0] ?? {};
  const itemDiscounts = soldLines.reduce((sum, { line }) => sum + (line.discount ?? 0), 0);
  const refundsOf = (withoutReceipt) =>
    returnsByReceipt.find((row) => row._id === withoutReceipt)?.refunds ?? 0;
  const refunds = refundsOf(false);
  const returnsWithoutReceipt = refundsOf(true);
  const payments = paymentMethodRows(sales.byPaymentMethod, returnsByMethod);
  const collected = payments.reduce((sum, row) => sum + row.net, 0);
  const netTotal = netSales - refunds - returnsWithoutReceipt;
  const cashSales = payments.find((row) => row.method === 'cash').net;
  const khataReceived = khata[0]?.amount ?? 0;

  return {
    departments: { sales: saleDepartments, refunds: refundDepartments },
    summary: {
      saleCount,
      grossSales,
      itemDiscounts,
      billDiscounts: discounts - itemDiscounts,
      roundOff: netSales - (grossSales - discounts),
      netSales,
      refunds,
      returnsWithoutReceipt,
      netTotal,
    },
    payments: payments.map(({ method, net }) => ({ method, net })),
    collected,
    // Put on khata, less what refunds took off it.
    creditSales: netTotal - collected,
    khataReceived,
    earlierBillsVoided: oldVoids,
    // The float the drawer opened with is not part of it.
    cashInDrawer: cashSales + khataReceived - oldVoids,
    voidItems: { count: voided[0]?.count ?? 0, amount: voided[0]?.amount ?? 0 },
    online: { count: online[0]?.count ?? 0, amount: online[0]?.amount ?? 0 },
  };
}

// The till charges delivery by selling a product with one of these names.
const DELIVERY_ITEM_NAME = /^\s*delivery\s+(charges?|fees?)\s*$/i;

/**
 * What a sale charged for delivery. Shop365: the order's fee, which is not in the sale's total.
 * Till: its delivery lines after their discount, less what a return refunded of them.
 */
const DELIVERY_AMOUNT = {
  $cond: [
    { $eq: [CHANNEL, 'online'] },
    '$online.deliveryFee',
    {
      $subtract: [
        { $sum: '$lines.lineTotal' },
        {
          $sum: {
            $map: {
              input: { $ifNull: ['$returns', []] },
              as: 'return',
              in: {
                $sum: {
                  $map: {
                    input: {
                      $filter: {
                        input: '$$return.items',
                        as: 'returned',
                        cond: { $in: ['$$returned.lineId', '$lines._id'] },
                      },
                    },
                    as: 'returned',
                    in: '$$returned.refund',
                  },
                },
              },
            },
          },
        },
      ],
    },
  ],
};

/**
 * Delivery charged on completed sales, newest first, with totals per source for the whole range:
 * `till`, `shopRider` (a Shop365 order the shop's own rider took) and `shop365Rider`.
 */
async function deliveryCharges({ dateFrom, dateTo, source, page, limit }) {
  const { range } = await dateRangeFilter({ dateFrom, dateTo });
  const [{ rows, totals }] = await Sale.aggregate([
    {
      $match: {
        status: 'completed',
        createdAt: range,
        $or: [
          { channel: 'online', 'online.deliveryFee': { $gt: 0 } },
          { ...TILL_SALES, 'items.name': DELIVERY_ITEM_NAME },
        ],
      },
    },
    {
      $addFields: {
        lines: {
          $filter: {
            input: '$items',
            cond: {
              $regexMatch: {
                input: '$$this.name',
                regex: DELIVERY_ITEM_NAME.source,
                options: 'i',
              },
            },
          },
        },
      },
    },
    { $addFields: { amount: DELIVERY_AMOUNT } },
    { $match: { amount: { $gt: 0 } } },
    {
      $lookup: {
        from: OnlineOrder.collection.name,
        localField: 'online.order',
        foreignField: '_id',
        as: 'order',
      },
    },
    { $addFields: { order: { $first: '$order' } } },
    {
      $addFields: {
        source: {
          $switch: {
            branches: [
              { case: { $ne: [CHANNEL, 'online'] }, then: 'till' },
              { case: { $eq: ['$order.deliveryMode', 'restaurant'] }, then: 'shopRider' },
            ],
            default: 'shop365Rider',
          },
        },
      },
    },
    {
      $facet: {
        totals: [{ $group: { _id: '$source', count: { $sum: 1 }, amount: { $sum: '$amount' } } }],
        rows: [
          ...(source ? [{ $match: { source } }] : []),
          { $sort: { createdAt: -1, _id: -1 } },
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $project: {
              invoiceNo: 1,
              createdAt: 1,
              source: 1,
              amount: 1,
              cashierName: 1,
              customerName: { $ifNull: ['$customerName', '$order.customer.name'] },
              onlineNumber: '$online.number',
              riderName: '$order.rider.name',
            },
          },
        ],
      },
    },
  ]);

  const bySource = Object.fromEntries(
    DELIVERY_SOURCES.map((key) => {
      const { count = 0, amount = 0 } = totals.find((row) => row._id === key) ?? {};
      return [key, { count, amount }];
    }),
  );
  const total = sumOf(Object.values(bySource), ['count', 'amount']);
  const listed = source ? bySource[source].count : total.count;

  return {
    totals: { all: total, ...bySource },
    charges: rows.map((row) => ({
      saleId: String(row._id),
      invoiceNo: row.invoiceNo,
      createdAt: row.createdAt,
      source: row.source,
      amount: row.amount,
      cashierName: row.source === 'till' ? row.cashierName : null,
      customerName: row.customerName ?? null,
      onlineNumber: row.onlineNumber ?? null,
      riderName: row.riderName ?? null,
    })),
    pagination: {
      page,
      limit,
      total: listed,
      totalPages: Math.max(1, Math.ceil(listed / limit)),
    },
  };
}

module.exports = {
  deliveryCharges,
  salesSummary,
  xReport,
  salesByDay,
  salesByMonth,
  topProducts,
  stockValue,
  supplierPayables,
  kaat,
  stockLoss,
  profit,
  deadStock,
  reorder,
  margins,
  stockOverview,
  productReport,
  productSales,
  productPriceChanges,
  // Shared with the automatic reorder.
  stockByProduct,
  soldQuantities,
  lastPurchases,
};
