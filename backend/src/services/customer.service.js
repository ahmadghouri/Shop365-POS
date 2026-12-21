const { Types } = require('mongoose');
const { recordAudit, diffChanges } = require('../lib/audit');
const { badRequest, conflict, notFound, isDuplicateKeyError } = require('../lib/errors');
const { paginate } = require('../lib/pagination');
const { escapeRegex } = require('../lib/search');
const { runInTransaction } = require('../lib/transaction');
const { zonedDayRange } = require('../lib/dates');
const { Customer, toPublicCustomer } = require('../models/Customer');
const { CustomerPayment } = require('../models/CustomerPayment');
const { Sale } = require('../models/Sale');
const { getSettings } = require('./settings.service');

// Same-time entries: a sale comes before what reverses it.
const KIND_ORDER = Object.freeze({
  sale: 0,
  return: 1,
  sale_void: 2,
  payment: 3,
  payment_void: 4,
});

const customerNotFound = () => notFound('CUSTOMER_NOT_FOUND', 'Customer not found');

const phoneTaken = () =>
  conflict('CUSTOMER_PHONE_TAKEN', 'Another customer has this phone number', [
    { field: 'phone', message: 'Another customer has this phone number' },
  ]);

async function findCustomerOrFail(customerId) {
  const customer = await Customer.findById(customerId).lean();
  if (!customer) {
    throw customerNotFound();
  }
  return customer;
}

/** Paginated customers by name, with name/phone search, status and owes-money filters. */
async function listCustomers({ page, limit, search, status, hasBalance }) {
  const filter = {};
  if (status !== 'all') {
    filter.isActive = status === 'active';
  }
  if (hasBalance !== undefined) {
    filter.balance = hasBalance ? { $gt: 0 } : { $lte: 0 };
  }
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: pattern }, { phone: pattern }];
  }

  const { items, pagination } = await paginate(Customer, filter, {
    page,
    limit,
    sort: { name: 1, _id: 1 },
  });
  return { customers: items.map(toPublicCustomer), pagination };
}

/** Fields whose changes are audited. */
const AUDITED_FIELDS = ['name', 'creditLimit', 'isActive'];

/** Writes a customer change and its audit entry in one transaction. */
async function saveAudited(write, audit) {
  try {
    return await runInTransaction(async (session) => {
      const { customer, changes } = await write(session);
      await recordAudit(
        {
          ...audit,
          entityType: 'customer',
          entityId: customer._id,
          entityLabel: customer.name,
          changes,
        },
        { session },
      );
      return toPublicCustomer(customer);
    });
  } catch (error) {
    if (isDuplicateKeyError(error, 'phone')) {
      throw phoneTaken();
    }
    throw error;
  }
}

/** A new customer owes nothing. An empty phone is left out, so it never clashes. */
function createCustomer({ userId, phone, ...fields }) {
  return saveAudited(
    async (session) => {
      const [customer] = await Customer.create([{ ...fields, ...(phone ? { phone } : {}) }], {
        session,
      });
      return { customer, changes: diffChanges({}, customer, AUDITED_FIELDS) };
    },
    { actorId: userId, action: 'customer.create' },
  );
}

async function getCustomer(customerId) {
  return toPublicCustomer(await findCustomerOrFail(customerId));
}

/** Updates details, credit limit or status. The balance changes only through sales and payments. */
function updateCustomer({ userId, customerId, phone, ...changes }) {
  const update = { $set: changes };
  if (phone) {
    update.$set.phone = phone;
  } else if (phone === '') {
    update.$unset = { phone: 1 };
  }
  return saveAudited(
    async (session) => {
      const before = await Customer.findByIdAndUpdate(customerId, update, {
        runValidators: true,
        lean: true,
        session,
      });
      if (!before) {
        throw customerNotFound();
      }
      const customer = await Customer.findById(customerId).session(session).lean();
      return { customer, changes: diffChanges(before, customer, AUDITED_FIELDS) };
    },
    { actorId: userId, action: 'customer.update' },
  );
}

/**
 * Adds `amount` to an active customer's balance inside the sale's transaction, within their
 * credit limit (a limit of 0 allows no credit). Returns the updated customer.
 */
async function chargeCredit({ customerId, amount }, session) {
  const filter = { _id: customerId, isActive: true };
  if (amount > 0) {
    filter.$expr = { $lte: [{ $add: ['$balance', amount] }, '$creditLimit'] };
  }
  const customer = await Customer.findOneAndUpdate(
    filter,
    { $inc: { balance: amount } },
    { returnDocument: 'after', session, lean: true },
  );
  if (customer) {
    return customer;
  }

  const current = await Customer.findById(customerId).session(session).lean();
  if (!current) {
    throw badRequest('CUSTOMER_NOT_FOUND', 'This customer no longer exists');
  }
  if (!current.isActive) {
    throw conflict('CUSTOMER_INACTIVE', 'This customer is inactive');
  }
  const message =
    current.creditLimit === 0
      ? 'No credit limit set for this customer'
      : 'This sale would take the customer over their credit limit';
  throw conflict('CREDIT_LIMIT_EXCEEDED', message, {
    creditLimit: current.creditLimit,
    balance: current.balance,
    available: Math.max(0, current.creditLimit - current.balance),
  });
}

/**
 * Takes up to `amount` off the customer's balance (a void or return of a credit sale) and
 * returns what was taken. The balance never goes below zero: the rest is refunded in cash.
 */
async function reverseCredit(customerId, amount, session) {
  const customer = await Customer.findById(customerId, 'balance').session(session).lean();
  const reversed = Math.min(amount, Math.max(0, customer?.balance ?? 0));
  if (reversed > 0) {
    await Customer.updateOne({ _id: customerId }, { $inc: { balance: -reversed } }, { session });
  }
  return reversed;
}

async function sum(Model, pipeline) {
  const [row] = await Model.aggregate([
    ...pipeline,
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  return row?.total ?? 0;
}

/** `{ kind, date, reference, amount }` rows that change the balance, for one time filter each. */
function ledgerSources(customerId, range) {
  const customer = new Types.ObjectId(String(customerId));
  return {
    sale: [
      { $match: { customer, creditAmount: { $gt: 0 }, createdAt: range } },
      { $project: { date: '$createdAt', reference: '$invoiceNo', amount: '$creditAmount' } },
    ],
    return: [
      { $match: { customer, 'returns.creditRefund': { $gt: 0 } } },
      { $unwind: '$returns' },
      { $match: { 'returns.creditRefund': { $gt: 0 }, 'returns.createdAt': range } },
      {
        $project: {
          date: '$returns.createdAt',
          reference: '$invoiceNo',
          amount: '$returns.creditRefund',
        },
      },
    ],
    sale_void: [
      { $match: { customer, 'void.creditReversed': { $gt: 0 }, 'void.at': range } },
      { $project: { date: '$void.at', reference: '$invoiceNo', amount: '$void.creditReversed' } },
    ],
    payment: [
      { $match: { customer, paidAt: range } },
      { $project: { date: '$paidAt', reference: '$paymentNumber', amount: 1 } },
    ],
    payment_void: [
      { $match: { customer, voidedAt: range } },
      { $project: { date: '$voidedAt', reference: '$paymentNumber', amount: 1 } },
    ],
  };
}

const MODELS = Object.freeze({
  sale: Sale,
  return: Sale,
  sale_void: Sale,
  payment: CustomerPayment,
  payment_void: CustomerPayment,
});
// Kinds that add to what the customer owes; the others take from it.
const DEBIT_KINDS = new Set(['sale', 'payment_void']);

/** What the customer owed just before `date`. */
async function balanceBefore(customerId, date) {
  const sources = Object.entries(ledgerSources(customerId, { $lt: date }));
  const totals = await Promise.all(
    sources.map(([kind, pipeline]) => sum(MODELS[kind], pipeline)),
  );
  return sources.reduce(
    (balance, [kind], index) => balance + (DEBIT_KINDS.has(kind) ? 1 : -1) * totals[index],
    0,
  );
}

/** Ledger rows inside [start, end). Debits raise what the customer owes; credits lower it. */
async function statementEntries(customerId, start, end) {
  const sources = Object.entries(ledgerSources(customerId, { $gte: start, $lt: end }));
  const rows = await Promise.all(
    sources.map(([kind, pipeline]) => MODELS[kind].aggregate(pipeline)),
  );
  return sources
    .flatMap(([kind], index) =>
      rows[index].map((row) => ({
        date: row.date,
        kind,
        reference: row.reference,
        debit: DEBIT_KINDS.has(kind) ? row.amount : 0,
        credit: DEBIT_KINDS.has(kind) ? 0 : row.amount,
      })),
    )
    .sort((a, b) => a.date - b.date || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
}

/** Khata statement for shop-timezone days: credit sales, reversals, payments, running balance. */
async function getStatement({ customerId, dateFrom, dateTo }) {
  const [customer, settings] = await Promise.all([findCustomerOrFail(customerId), getSettings()]);
  const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: settings.timezone });

  const [openingBalance, entries] = await Promise.all([
    balanceBefore(customerId, start),
    statementEntries(customerId, start, end),
  ]);

  let balance = openingBalance;
  for (const entry of entries) {
    balance += entry.debit - entry.credit;
    entry.balance = balance;
  }

  return {
    customer: toPublicCustomer(customer),
    openingBalance,
    entries,
    closingBalance: balance,
  };
}

module.exports = {
  listCustomers,
  createCustomer,
  getCustomer,
  updateCustomer,
  chargeCredit,
  reverseCredit,
  getStatement,
};
