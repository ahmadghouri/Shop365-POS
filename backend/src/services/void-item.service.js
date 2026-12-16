const { Types } = require('mongoose');
const { zonedDayRange } = require('../lib/dates');
const { paginate } = require('../lib/pagination');
const { Product } = require('../models/Product');
const { Sale } = require('../models/Sale');
const { User } = require('../models/User');
const { VoidedItem, toPublicVoidedItem } = require('../models/VoidedItem');
const { getSettings } = require('./settings.service');

const DUPLICATE_KEY_ERROR = 11000;

async function daysFilter({ dateFrom, dateTo } = {}) {
  const { timezone } = await getSettings();
  const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: timezone });
  return { $gte: start, $lt: end };
}

/** A batch where every failed insert is a void recorded before (a resend) counts as saved. */
const onlyDuplicates = (error) =>
  error.code === DUPLICATE_KEY_ERROR ||
  (Array.isArray(error.writeErrors) &&
    error.writeErrors.length > 0 &&
    error.writeErrors.every((writeError) => writeError.code === DUPLICATE_KEY_ERROR));

/**
 * Records items the actor's till took off bills before payment. Resent voids (same `clientId`)
 * and items of products no longer in the catalog are skipped; a till clock ahead of the server
 * reads as now. Returns how many were new.
 */
async function recordVoidItems({ actor, items }) {
  const clientIds = items.map((item) => item.clientId);
  const productIds = [...new Set(items.map((item) => item.productId))];
  const [existing, products, cashier] = await Promise.all([
    VoidedItem.find({ clientId: { $in: clientIds } }, 'clientId').lean(),
    Product.find({ _id: { $in: productIds } }, 'name unitType units').lean(),
    User.findById(actor.userId, 'name').lean(),
  ]);
  const recorded = new Set(existing.map((item) => item.clientId));
  const byId = new Map(products.map((product) => [String(product._id), product]));
  const now = new Date();

  const docs = items.flatMap((item) => {
    const product = byId.get(item.productId);
    if (!product || recorded.has(item.clientId)) {
      return [];
    }
    const unit = item.unitId
      ? product.units.find((candidate) => String(candidate._id) === item.unitId)
      : null;
    return [
      {
        clientId: item.clientId,
        kind: item.kind,
        billRequestId: item.billRequestId,
        cashier: actor.userId,
        cashierName: cashier?.name ?? 'Unknown',
        product: product._id,
        productName: product.name,
        unitType: product.unitType,
        unitId: item.unitId,
        unitLabel: unit?.label ?? null,
        quantity: item.quantity,
        count: item.count,
        amount: item.amount,
        voidedAt: item.voidedAt > now ? now : item.voidedAt,
      },
    ];
  });
  if (docs.length === 0) {
    return { recorded: 0 };
  }

  try {
    await VoidedItem.insertMany(docs, { ordered: false });
    return { recorded: docs.length };
  } catch (error) {
    // A copy of this batch sent at the same time won the race for some of them.
    if (!onlyDuplicates(error)) {
      throw error;
    }
    return { recorded: docs.length - (error.writeErrors?.length ?? 0) };
  }
}

/** Each cashier's voids on the chosen days, most value first: `{ cashier, count, amount }`. */
async function totalsByCashier(voidedAt) {
  const rows = await VoidedItem.aggregate([
    { $match: { voidedAt } },
    {
      $group: {
        _id: '$cashier',
        name: { $last: '$cashierName' },
        count: { $sum: 1 },
        amount: { $sum: '$amount' },
      },
    },
    { $sort: { amount: -1, _id: 1 } },
  ]);
  return rows.map((row) => ({
    cashier: { id: String(row._id), name: row.name },
    count: row.count,
    amount: row.amount,
  }));
}

/**
 * One page of voids on the chosen days (today by default), newest first, optionally of one
 * cashier. Each says which receipt its bill became, if it was sold. `byCashier` covers the days
 * for every cashier, so the cashier filter can list them.
 */
async function listVoidItems({ page, limit, dateFrom, dateTo, cashierId }) {
  const voidedAt = await daysFilter({ dateFrom, dateTo });
  const filter = { voidedAt, ...(cashierId && { cashier: new Types.ObjectId(cashierId) }) };
  const [{ items, pagination }, byCashier] = await Promise.all([
    paginate(VoidedItem, filter, { page, limit, sort: { voidedAt: -1, _id: -1 } }),
    totalsByCashier(voidedAt),
  ]);

  const billIds = [...new Set(items.map((item) => item.billRequestId))];
  const sales = await Sale.find({ clientRequestId: { $in: billIds } }, 'clientRequestId invoiceNo')
    .lean();
  const invoiceByBill = new Map(sales.map((sale) => [sale.clientRequestId, sale.invoiceNo]));

  return {
    voidItems: items.map((item) =>
      toPublicVoidedItem(item, invoiceByBill.get(item.billRequestId) ?? null),
    ),
    byCashier,
    pagination,
  };
}

module.exports = { recordVoidItems, listVoidItems };
