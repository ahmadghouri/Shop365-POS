const { Types } = require('mongoose');
const { recordAudit } = require('../lib/audit');
const { zonedDayRange } = require('../lib/dates');
const { badRequest, conflict, notFound } = require('../lib/errors');
const { withIdempotency } = require('../lib/idempotency');
const { paginate } = require('../lib/pagination');
const { lineTotal } = require('../lib/pricing');
const { escapeRegex } = require('../lib/search');
const { runInTransaction } = require('../lib/transaction');
const { AccountEntry } = require('../models/AccountEntry');
const { nextNumber } = require('../models/Counter');
const { Expense, toPublicExpense } = require('../models/Expense');
const { Product } = require('../models/Product');
const { linkAttachments } = require('./attachment.service');
const { postAccountEntry } = require('./money-account.service');
const { getSettings } = require('./settings.service');
const { applyStockChanges } = require('./stock.service');

const POPULATE = Object.freeze([
  { path: 'account', select: 'name type' },
  { path: 'createdBy', select: 'name' },
  { path: 'attachments', select: 'contentType' },
]);

const expenseNotFound = () => notFound('EXPENSE_NOT_FOUND', 'Expense not found');

// The ledger shows this label and links it to the expense.
const accountRef = (expense) => ({
  kind: 'expense',
  id: expense._id,
  label: `${expense.expenseNumber} (${expense.category})`,
});

async function toPublicExpenses(expenses, includeCost) {
  await Expense.populate(expenses, POPULATE);
  return expenses.map((expense) => toPublicExpense(expense, { includeCost }));
}

/** The settings category matching `category` in any letter case, or a 400. */
async function resolveCategory(category) {
  const { expenseCategories } = await getSettings();
  const match = expenseCategories.find((name) => name.toLowerCase() === category.toLowerCase());
  if (!match) {
    throw badRequest('EXPENSE_CATEGORY_INVALID', 'Choose a category from the list', [
      { field: 'category', message: 'Choose a category from the list' },
    ]);
  }
  return match;
}

/** Item rows with product snapshots and avgCost values. Missing and shop-only products are a 400. */
async function buildItems(items, session) {
  const ids = [...new Set(items.map((item) => item.productId))];
  const products = await Product.find({ _id: { $in: ids } }, 'name unitType shopOnly avgCost')
    .session(session)
    .lean();
  const byId = new Map(products.map((product) => [String(product._id), product]));

  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length > 0) {
    throw badRequest(
      'PRODUCT_NOT_FOUND',
      'Some products were not found',
      missing.map((productId) => ({ productId })),
    );
  }
  const shopOnly = items.filter(
    (item) => item.location === 'warehouse' && byId.get(item.productId).shopOnly,
  );
  if (shopOnly.length > 0) {
    throw badRequest(
      'SHOP_ONLY_PRODUCT',
      'Shop-only products cannot come from the warehouse',
      shopOnly.map(({ productId }) => ({ productId, productName: byId.get(productId).name })),
    );
  }

  return items.map(({ productId, location, quantity }) => {
    const product = byId.get(productId);
    return {
      product: product._id,
      productName: product.name,
      unitType: product.unitType,
      location,
      quantity,
      unitCost: product.avgCost,
      cost: lineTotal(quantity, product.avgCost, product.unitType),
    };
  });
}

/** Signed stock changes for the items: -1 gives them out, +1 puts them back. */
const stockChanges = (items, sign, type) =>
  items.map((item) => ({
    productId: item.product,
    productName: item.productName,
    location: item.location,
    quantity: sign * item.quantity,
    unitCost: item.unitCost,
    type,
  }));

async function recordExpense({ userId, accountId, items, attachmentIds, ...fields }, session) {
  const expenseId = new Types.ObjectId();
  const category = await resolveCategory(fields.category);
  const lines = await buildItems(items, session);
  const expense = {
    ...fields,
    _id: expenseId,
    expenseNumber: await nextNumber('expense', 'EXP', { session }),
    category,
    paidAt: fields.paidAt ?? new Date(),
    items: lines,
    itemsCost: lines.reduce((sum, line) => sum + line.cost, 0),
    createdBy: userId,
  };
  const { amount, paidTo } = expense;

  if (expense.items.length > 0) {
    await applyStockChanges(stockChanges(expense.items, -1, 'expense'), {
      session,
      userId,
      ref: { kind: 'expense', id: expenseId },
    });
  }
  if (amount > 0) {
    const entry = await postAccountEntry(
      {
        accountId,
        amount: -amount,
        type: 'expense',
        occurredAt: expense.paidAt,
        note: `Paid to ${paidTo}`,
        ref: accountRef(expense),
        userId,
      },
      session,
    );
    expense.account = accountId;
    expense.accountEntry = entry._id;
  }
  expense.attachments = await linkAttachments(
    { attachmentIds, userId, owner: { kind: 'expense', id: expenseId } },
    session,
  );

  const [created] = await Expense.create([expense], { session });
  await recordAudit(
    {
      actorId: userId,
      action: 'expense.create',
      entityType: 'expense',
      entityId: expenseId,
      entityLabel: accountRef(created).label,
      changes: [
        { field: 'amount', from: null, to: amount },
        { field: 'paidTo', from: null, to: paidTo },
      ],
    },
    { session },
  );
  return created;
}

/**
 * Records money paid from an account and/or products given from stock in one transaction.
 * Replaying the same `clientRequestId` returns the recorded expense.
 */
async function createExpense({ includeCost, ...input }) {
  const { doc, replayed } = await withIdempotency(
    Expense,
    { clientRequestId: input.clientRequestId, userId: input.userId },
    () => runInTransaction((session) => recordExpense(input, session)),
  );
  const [expense] = await toPublicExpenses([doc.toObject()], includeCost);
  return { expense, replayed };
}

/** Whole shop-timezone days as a `paidAt` filter, or undefined without dates. */
async function paidAtRange({ dateFrom, dateTo }) {
  if (!dateFrom && !dateTo) {
    return undefined;
  }
  const { timezone } = await getSettings();
  const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: timezone });
  return { $gte: start, $lt: end };
}

/** Expenses, newest first, with the totals of the completed ones that match the filters. */
async function listExpenses({
  page,
  limit,
  dateFrom,
  dateTo,
  category,
  accountId,
  status,
  search,
  includeCost,
}) {
  const filter = {};
  const paidAt = await paidAtRange({ dateFrom, dateTo });
  if (paidAt) {
    filter.paidAt = paidAt;
  }
  if (category) {
    filter.category = category;
  }
  if (accountId) {
    // Aggregation does not cast ids.
    filter.account = new Types.ObjectId(accountId);
  }
  if (status) {
    filter.status = status;
  }
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ expenseNumber: pattern }, { paidTo: pattern }];
  }

  const [{ items, pagination }, [sums]] = await Promise.all([
    paginate(Expense, filter, { page, limit, sort: { paidAt: -1, _id: -1 } }),
    Expense.aggregate([
      { $match: { $and: [filter, { status: 'completed' }] } },
      { $group: { _id: null, amount: { $sum: '$amount' }, itemsCost: { $sum: '$itemsCost' } } },
    ]),
  ]);

  return {
    expenses: await toPublicExpenses(items, includeCost),
    totals: {
      amount: sums?.amount ?? 0,
      ...(includeCost ? { itemsCost: sums?.itemsCost ?? 0 } : {}),
    },
    pagination,
  };
}

async function getExpense({ expenseId, includeCost }) {
  const expense = await Expense.findById(expenseId).lean();
  if (!expense) {
    throw expenseNotFound();
  }
  const [publicExpense] = await toPublicExpenses([expense], includeCost);
  return publicExpense;
}

/**
 * Voids a completed expense: its items go back to stock and its money goes back to the account
 * with a reversal entry, dated now. The original ledger entry is marked voided.
 */
async function voidExpense({ userId, expenseId, reason, includeCost }) {
  const voided = await runInTransaction(async (session) => {
    const voidFields = {
      status: 'voided',
      voidedAt: new Date(),
      voidedBy: userId,
      voidReason: reason,
    };
    const expense = await Expense.findOneAndUpdate(
      { _id: expenseId, status: 'completed' },
      { $set: voidFields },
      { returnDocument: 'after', session, lean: true },
    );
    if (!expense) {
      const exists = await Expense.exists({ _id: expenseId }).session(session);
      throw exists
        ? conflict('EXPENSE_ALREADY_VOIDED', 'This expense is already voided')
        : expenseNotFound();
    }

    if (expense.items.length > 0) {
      await applyStockChanges(stockChanges(expense.items, 1, 'expense_void'), {
        session,
        userId,
        ref: { kind: 'expense', id: expense._id, label: expense.expenseNumber },
      });
    }
    if (expense.amount > 0) {
      await AccountEntry.updateOne({ _id: expense.accountEntry }, { $set: voidFields }, { session });
      await postAccountEntry(
        {
          accountId: expense.account,
          amount: expense.amount,
          type: 'reversal',
          note: reason,
          ref: accountRef(expense),
          userId,
        },
        session,
      );
    }
    await recordAudit(
      {
        actorId: userId,
        action: 'expense.void',
        entityType: 'expense',
        entityId: expense._id,
        entityLabel: accountRef(expense).label,
        changes: [{ field: 'status', from: 'completed', to: 'voided' }],
      },
      { session },
    );
    return expense;
  });

  const [expense] = await toPublicExpenses([voided], includeCost);
  return expense;
}

module.exports = { createExpense, listExpenses, getExpense, voidExpense };
