const { zonedDayRange } = require('../lib/dates');
const { Expense } = require('../models/Expense');
const { MoneyAccount } = require('../models/MoneyAccount');
const { Supplier } = require('../models/Supplier');
const { SupplierPayment } = require('../models/SupplierPayment');
const { getSettings } = require('./settings.service');

// Suppliers listed on each side of the payables; the totals cover all of them.
const SUPPLIER_ROWS = 10;

const toSupplierRow = (supplier) => ({
  id: String(supplier._id),
  name: supplier.name,
  balance: supplier.balance,
});

/** Sum and count of `amount` over the matching documents. */
async function totalOf(Model, match) {
  const [row] = await Model.aggregate([
    { $match: match },
    { $group: { _id: null, amount: { $sum: '$amount' }, count: { $sum: 1 } } },
  ]);
  return { amount: row?.amount ?? 0, count: row?.count ?? 0 };
}

/**
 * Unpaid: what we still owe suppliers (positive balances). Advance: money we paid ahead or
 * goods we sent back, which their next deliveries use up (negative balances, as amounts).
 */
async function payables() {
  const isUnpaid = { $gt: ['$balance', 0] };
  const isAdvance = { $lt: ['$balance', 0] };
  const [[totals], owed, owing] = await Promise.all([
    Supplier.aggregate([
      {
        $group: {
          _id: null,
          unpaid: { $sum: { $cond: [isUnpaid, '$balance', 0] } },
          unpaidCount: { $sum: { $cond: [isUnpaid, 1, 0] } },
          advance: { $sum: { $cond: [isAdvance, { $abs: '$balance' }, 0] } },
          advanceCount: { $sum: { $cond: [isAdvance, 1, 0] } },
        },
      },
    ]),
    Supplier.find({ balance: { $gt: 0 } }, 'name balance')
      .sort({ balance: -1 })
      .limit(SUPPLIER_ROWS)
      .lean(),
    Supplier.find({ balance: { $lt: 0 } }, 'name balance')
      .sort({ balance: 1 })
      .limit(SUPPLIER_ROWS)
      .lean(),
  ]);
  return {
    unpaid: totals?.unpaid ?? 0,
    unpaidCount: totals?.unpaidCount ?? 0,
    advance: totals?.advance ?? 0,
    advanceCount: totals?.advanceCount ?? 0,
    unpaidSuppliers: owed.map(toSupplierRow),
    advanceSuppliers: owing.map(toSupplierRow),
  };
}

/**
 * Finance at a glance: money in our active accounts, supplier balances on both sides, and the
 * supplier payments and expenses paid in the date range (today by default).
 */
async function getSummary({ dateFrom, dateTo }) {
  const { timezone } = await getSettings();
  const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: timezone });
  const paidAt = { $gte: start, $lt: end };

  const [[accounts], suppliers, supplierPayments, expenses, byCategory] = await Promise.all([
    MoneyAccount.aggregate([
      { $match: { isActive: true } },
      { $group: { _id: null, total: { $sum: '$balance' }, count: { $sum: 1 } } },
    ]),
    payables(),
    totalOf(SupplierPayment, { status: 'completed', paidAt }),
    totalOf(Expense, { status: 'completed', paidAt }),
    Expense.aggregate([
      { $match: { status: 'completed', paidAt } },
      { $group: { _id: '$category', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { amount: -1, _id: 1 } },
    ]),
  ]);

  return {
    accounts: { total: accounts?.total ?? 0, count: accounts?.count ?? 0 },
    suppliers,
    supplierPayments,
    expenses: {
      ...expenses,
      byCategory: byCategory.map(({ _id, amount, count }) => ({ category: _id, amount, count })),
    },
  };
}

module.exports = { getSummary };
