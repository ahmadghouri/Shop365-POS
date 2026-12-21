const { notFound } = require('../lib/errors');
const { paginate } = require('../lib/pagination');
const { escapeRegex } = require('../lib/search');
const { zonedDayRange } = require('../lib/dates');
const { Supplier, toPublicSupplier } = require('../models/Supplier');
const { SupplierPayment } = require('../models/SupplierPayment');
const { PurchaseOrder } = require('../models/PurchaseOrder');
const { SupplierReturn } = require('../models/SupplierReturn');
const { getSettings } = require('./settings.service');

// Same-time entries: a purchase comes before the payment made while receiving it.
const KIND_ORDER = Object.freeze({ purchase: 0, payment: 1, payment_void: 2, return: 3 });

const supplierNotFound = () => notFound('SUPPLIER_NOT_FOUND', 'Supplier not found');

async function findSupplierOrFail(supplierId) {
  const supplier = await Supplier.findById(supplierId).lean();
  if (!supplier) {
    throw supplierNotFound();
  }
  return supplier;
}

// `balance` filter: unpaid (we owe them), advance (they hold our money) or paid up.
const BALANCE_FILTERS = Object.freeze({
  unpaid: { $gt: 0 },
  advance: { $lt: 0 },
  paid_up: 0,
});

/** Paginated suppliers by name, with name/phone search, status and balance filters. */
async function listSuppliers({ page, limit, search, status, balance }) {
  const filter = {};
  if (status !== 'all') {
    filter.isActive = status === 'active';
  }
  if (balance) {
    filter.balance = BALANCE_FILTERS[balance];
  }
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: pattern }, { phone: pattern }];
  }

  const { items, pagination } = await paginate(Supplier, filter, {
    page,
    limit,
    sort: { name: 1, _id: 1 },
  });
  return { suppliers: items.map(toPublicSupplier), pagination };
}

/** The starting balance equals the opening balance: owed to them, or below zero an advance. */
async function createSupplier({ openingBalance = 0, ...fields }) {
  const supplier = await Supplier.create({ ...fields, openingBalance, balance: openingBalance });
  return toPublicSupplier(supplier);
}

async function getSupplier(supplierId) {
  return toPublicSupplier(await findSupplierOrFail(supplierId));
}

/** Updates contact details or status. Balances change only through receipts and payments. */
async function updateSupplier({ supplierId, ...changes }) {
  const supplier = await Supplier.findByIdAndUpdate(
    supplierId,
    { $set: changes },
    { returnDocument: 'after', runValidators: true, lean: true },
  );
  if (!supplier) {
    throw supplierNotFound();
  }
  return toPublicSupplier(supplier);
}

async function sum(model, match, field) {
  const [row] = await model.aggregate([
    { $match: match },
    { $group: { _id: null, total: { $sum: field } } },
  ]);
  return row?.total ?? 0;
}

/** What we owed the supplier just before `date`. */
async function balanceBefore(supplier, date) {
  const [purchased, paid, voided, returned] = await Promise.all([
    sum(
      PurchaseOrder,
      { supplier: supplier._id, status: 'received', receivedAt: { $lt: date } },
      '$receivedTotal',
    ),
    sum(SupplierPayment, { supplier: supplier._id, paidAt: { $lt: date } }, '$amount'),
    sum(SupplierPayment, { supplier: supplier._id, voidedAt: { $lt: date } }, '$amount'),
    sum(SupplierReturn, { supplier: supplier._id, createdAt: { $lt: date } }, '$total'),
  ]);
  return supplier.openingBalance + purchased - paid + voided - returned;
}

/** Ledger rows inside [start, end): received orders, payments, payment voids and returns. */
async function statementEntries(supplier, start, end) {
  const range = { $gte: start, $lt: end };
  const [orders, payments, voids, returns] = await Promise.all([
    PurchaseOrder.find(
      { supplier: supplier._id, status: 'received', receivedAt: range },
      'poNumber receivedAt receivedTotal',
    ).lean(),
    SupplierPayment.find({ supplier: supplier._id, paidAt: range }, 'paymentNumber paidAt amount').lean(),
    SupplierPayment.find(
      { supplier: supplier._id, voidedAt: range },
      'paymentNumber voidedAt amount',
    ).lean(),
    SupplierReturn.find(
      { supplier: supplier._id, createdAt: range },
      'returnNumber createdAt total',
    ).lean(),
  ]);

  return [
    ...orders.map((order) => ({
      date: order.receivedAt,
      kind: 'purchase',
      reference: order.poNumber,
      debit: 0,
      credit: order.receivedTotal,
    })),
    ...payments.map((payment) => ({
      date: payment.paidAt,
      kind: 'payment',
      reference: payment.paymentNumber,
      debit: payment.amount,
      credit: 0,
    })),
    ...voids.map((payment) => ({
      date: payment.voidedAt,
      kind: 'payment_void',
      reference: payment.paymentNumber,
      debit: 0,
      credit: payment.amount,
    })),
    ...returns.map((supplierReturn) => ({
      date: supplierReturn.createdAt,
      kind: 'return',
      reference: supplierReturn.returnNumber,
      debit: supplierReturn.total,
      credit: 0,
    })),
  ].sort((a, b) => a.date - b.date || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
}

/**
 * Supplier ledger for shop-timezone days. Credits raise what we owe (received
 * orders, voided payments); debits lower it (payments, returns).
 */
async function getStatement({ supplierId, dateFrom, dateTo }) {
  const [supplier, settings] = await Promise.all([findSupplierOrFail(supplierId), getSettings()]);
  const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: settings.timezone });

  const [openingBalance, entries] = await Promise.all([
    balanceBefore(supplier, start),
    statementEntries(supplier, start, end),
  ]);

  let balance = openingBalance;
  for (const entry of entries) {
    balance += entry.credit - entry.debit;
    entry.balance = balance;
  }

  return {
    supplier: toPublicSupplier(supplier),
    openingBalance,
    entries,
    closingBalance: balance,
  };
}

module.exports = {
  listSuppliers,
  createSupplier,
  getSupplier,
  updateSupplier,
  getStatement,
};
