const { Types } = require('mongoose');
const { recordAudit } = require('../lib/audit');
const { zonedDayRange } = require('../lib/dates');
const { badRequest, conflict, forbidden, isDuplicateKeyError, notFound } = require('../lib/errors');
const { withIdempotency } = require('../lib/idempotency');
const { paginate } = require('../lib/pagination');
const { runInTransaction } = require('../lib/transaction');
const { CashCount, NOTE_VALUES, toPublicCashCount } = require('../models/CashCount');
const { DrawerEntry } = require('../models/DrawerEntry');
const { MoneyAccount } = require('../models/MoneyAccount');
const { PAYMENT_METHODS } = require('../models/Sale');
const { User } = require('../models/User');
const { postAccountEntry } = require('./money-account.service');
const { getSettings } = require('./settings.service');

const METHOD_NAMES = Object.freeze({
  cash: 'Cash',
  jazzcash: 'JazzCash',
  easypaisa: 'Easypaisa',
  bank: 'Bank transfer',
  card: 'Card',
});

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

// Counts saved before approvals existed have no status and were final.
const CLOSED = { status: { $in: ['approved', null] } };

/** Whole local days `dateFrom`..`dateTo` (today when both are missing) as a date filter. */
async function daysFilter({ dateFrom, dateTo } = {}) {
  const { timezone } = await getSettings();
  const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: timezone });
  return { $gte: start, $lt: end };
}

/** The count that closed the cashier's last period, or null before their first one. */
function lastClosed(cashierId, session = null) {
  return CashCount.findOne({ cashier: cashierId, ...CLOSED })
    .sort({ createdAt: -1, _id: -1 })
    .session(session)
    .lean();
}

/** Net money of the drawer entries matching `match` per payment method, and the cash by kind. */
async function periodTotals(match, session = null) {
  const rows = await DrawerEntry.aggregate([
    { $match: match },
    { $group: { _id: { method: '$method', kind: '$kind' }, amount: { $sum: '$amount' } } },
  ]).session(session);
  const takings = Object.fromEntries(PAYMENT_METHODS.map((method) => [method, 0]));
  const cash = { sales: 0, refunds: 0, khata: 0 };
  for (const { _id, amount } of rows) {
    takings[_id.method] += amount;
    if (_id.method !== 'cash') {
      continue;
    }
    if (_id.kind === 'sale') {
      cash.sales += amount;
    } else if (_id.kind.startsWith('khata_payment')) {
      cash.khata += amount;
    } else {
      cash.refunds -= amount;
    }
  }
  return { takings, cash };
}

function expectedCash(openingFloat, cash) {
  return {
    openingFloat,
    cashSales: cash.sales,
    cashRefunds: cash.refunds,
    khataPayments: cash.khata,
    total: openingFloat + cash.sales - cash.refunds + cash.khata,
  };
}

/** The cashier's counts of today, newest first. */
async function countsToday(cashierId) {
  return CashCount.find({ cashier: cashierId, createdAt: await daysFilter() })
    .sort({ createdAt: -1, _id: -1 })
    .lean();
}

/** The active account each payment method's sales go to (Settings), or null. */
async function salesAccounts(session = null) {
  const { salesAccounts: ids } = await getSettings();
  const accounts = await MoneyAccount.find(
    { _id: { $in: Object.values(ids).filter(Boolean) }, isActive: true },
    'name',
  )
    .session(session)
    .lean();
  return Object.fromEntries(
    PAYMENT_METHODS.map((method) => [
      method,
      accounts.find((account) => String(account._id) === ids[method]) ?? null,
    ]),
  );
}

/**
 * The cashier's open period: what their drawer should hold now (the float kept by the count
 * that closed the last period, plus what came in since), each payment method's takings and
 * account, the count waiting for approval if any, and their counts of today.
 */
async function getToday(actor) {
  const [pending, closed, open, accounts, counts] = await Promise.all([
    CashCount.findOne({ cashier: actor.userId, status: 'pending' }).lean(),
    lastClosed(actor.userId),
    periodTotals({ cashier: new Types.ObjectId(actor.userId), cashCount: null }),
    salesAccounts(),
    countsToday(actor.userId),
  ]);
  // While a count waits, the open period follows it, as it will once approved.
  const from = pending ?? closed;
  return {
    period: { since: from?.createdAt ?? null },
    expected: expectedCash(from?.retained ?? 0, open.cash),
    salesMoney: PAYMENT_METHODS.map((method) => ({
      method,
      takings: open.takings[method],
      account: accounts[method]
        ? { id: String(accounts[method]._id), name: accounts[method].name }
        : null,
    })),
    pending: pending && toPublicCashCount(pending),
    cashCounts: counts.map(toPublicCashCount),
  };
}

const pendingError = () =>
  conflict(
    'CASH_COUNT_PENDING',
    'Your last count is waiting for approval. Count again after it is reviewed.',
  );

/**
 * Closes the cashier's open period: claims every drawer entry not yet in a count, so a sale
 * saved meanwhile goes to the next period, and saves the count against the cash expected.
 * Waits for a manager; one count per cashier can wait at a time.
 */
async function createCashCount({ actor, clientRequestId, notes, coins = 0, retained = 0, note }) {
  const noteRows = NOTE_VALUES.map((value) => ({ value, count: notes[value] ?? 0 }));
  const counted = noteRows.reduce((sum, row) => sum + row.value * 100 * row.count, coins);
  if (retained > counted) {
    const message = 'Keep back no more than you counted';
    throw badRequest('VALIDATION_ERROR', message, [{ field: 'retained', message }]);
  }

  try {
    const { doc, replayed } = await withIdempotency(
      CashCount,
      { clientRequestId, userId: actor.userId, userField: 'cashier' },
      () =>
        runInTransaction(async (session) => {
          if (await CashCount.exists({ cashier: actor.userId, status: 'pending' }).session(session)) {
            throw pendingError();
          }
          const user = await User.findById(actor.userId, 'name').session(session).lean();
          const previous = await lastClosed(actor.userId, session);
          const countId = new Types.ObjectId();
          await DrawerEntry.updateMany(
            { cashier: actor.userId, cashCount: null },
            { $set: { cashCount: countId } },
            { session },
          );
          const { takings, cash } = await periodTotals({ cashCount: countId }, session);
          const expected = expectedCash(previous?.retained ?? 0, cash);
          const difference = counted - expected.total;

          const [count] = await CashCount.create(
            [
              {
                _id: countId,
                cashier: actor.userId,
                cashierName: user.name,
                previous: previous?._id ?? null,
                periodStart: previous?.createdAt ?? null,
                notes: noteRows,
                coins,
                counted,
                expectedOpening: expected.openingFloat,
                expectedSales: expected.cashSales,
                expectedRefunds: expected.cashRefunds,
                expectedKhata: expected.khataPayments,
                expected: expected.total,
                difference,
                shortage: Math.max(-difference, 0),
                excess: Math.max(difference, 0),
                retained,
                handedOver: counted - retained,
                note,
                takings,
                clientRequestId,
              },
            ],
            { session },
          );
          return count;
        }),
    );
    return { cashCount: toPublicCashCount(doc), replayed };
  } catch (error) {
    // Another count of this cashier started waiting at the same moment.
    if (isDuplicateKeyError(error, 'cashier')) {
      throw pendingError();
    }
    throw error;
  }
}

/** The waiting counts `actor` may review: a manager never their own, the owner every one. */
const reviewable = (actor, cashCountId) => ({
  _id: cashCountId,
  status: 'pending',
  ...(actor.role !== 'super_admin' && { cashier: { $ne: actor.userId } }),
});

/** 404 for a missing count, 403 for a manager's own, 409 for one already approved or rejected. */
async function reviewError(actor, cashCountId, session) {
  const count = await CashCount.findById(cashCountId, 'cashier').session(session).lean();
  if (!count) {
    return notFound('CASH_COUNT_NOT_FOUND', 'Cash count not found');
  }
  if (actor.role !== 'super_admin' && String(count.cashier) === actor.userId) {
    return forbidden('CANNOT_REVIEW_OWN_COUNT', 'Another manager or the owner reviews your own count');
  }
  return conflict('CASH_COUNT_NOT_PENDING', 'This cash count is already reviewed');
}

async function reviewBy(actor, status) {
  const reviewer = await User.findById(actor.userId, 'name').lean();
  return { status, reviewedBy: actor.userId, reviewedByName: reviewer.name, reviewedAt: new Date() };
}

/**
 * Approves a waiting count: its period is closed, the handed-over cash goes to the cash account
 * and each other method's takings to its account (Settings > Sales money). Refused while money
 * of the period has no account to go to. Only this period's money moves, never earlier postings.
 */
async function approveCashCount({ actor, cashCountId }) {
  const review = await reviewBy(actor, 'approved');
  const approved = await runInTransaction(async (session) => {
    const count = await CashCount.findOne(reviewable(actor, cashCountId))
      .session(session)
      .lean();
    if (!count) {
      throw await reviewError(actor, cashCountId, session);
    }
    const closed = await lastClosed(count.cashier, session);
    if (String(closed?._id ?? null) !== String(count.previous ?? null)) {
      throw conflict(
        'CASH_COUNT_OUTDATED',
        'Another count of this cashier closed this period first. Reject this count.',
      );
    }

    const accounts = await salesAccounts(session);
    const amounts = Object.fromEntries(
      PAYMENT_METHODS.map((method) => [
        method,
        method === 'cash' ? (count.handedOver ?? count.counted) : count.takings[method],
      ]),
    );
    const missing = PAYMENT_METHODS.filter((method) => amounts[method] !== 0 && !accounts[method]);
    if (missing.length > 0) {
      const names = listFormat.format(missing.map((method) => METHOD_NAMES[method]));
      throw conflict(
        'SALES_ACCOUNT_MISSING',
        `Choose a finance account for ${names} in Settings under Sales money first.`,
        missing.map((method) => ({ method })),
      );
    }

    const postings = [];
    for (const method of PAYMENT_METHODS.filter((key) => amounts[key] !== 0)) {
      const account = accounts[method];
      const entry = await postAccountEntry(
        {
          accountId: account._id,
          amount: amounts[method],
          type: 'sales',
          note: method === 'cash' ? 'Cash handed over' : `${METHOD_NAMES[method]} sales`,
          ref: { kind: 'cash_count', id: count._id, label: `Cash count by ${count.cashierName}` },
          userId: actor.userId,
        },
        session,
      );
      postings.push({
        method,
        account: account._id,
        accountName: account.name,
        amount: amounts[method],
        entry: entry._id,
      });
    }

    const updated = await CashCount.findOneAndUpdate(
      { _id: count._id, status: 'pending' },
      { $set: { ...review, postings } },
      { returnDocument: 'after', session, lean: true },
    );
    if (!updated) {
      throw await reviewError(actor, cashCountId, session);
    }
    await recordAudit(
      {
        actorId: actor.userId,
        action: 'cash_count.approve',
        entityType: 'cash_count',
        entityId: count._id,
        entityLabel: `Cash count by ${count.cashierName}`,
        changes: [{ field: 'handedOver', from: null, to: count.handedOver }],
      },
      { session },
    );
    return updated;
  });
  return { cashCount: toPublicCashCount(approved) };
}

/** Rejects a waiting count: nothing moves and its period stays open for the next count. */
async function rejectCashCount({ actor, cashCountId, note = '' }) {
  const review = await reviewBy(actor, 'rejected');
  const rejected = await runInTransaction(async (session) => {
    const count = await CashCount.findOneAndUpdate(
      reviewable(actor, cashCountId),
      { $set: { ...review, reviewNote: note } },
      { returnDocument: 'after', session, lean: true },
    );
    if (!count) {
      throw await reviewError(actor, cashCountId, session);
    }
    await DrawerEntry.updateMany(
      { cashCount: count._id },
      { $set: { cashCount: null } },
      { session },
    );
    await recordAudit(
      {
        actorId: actor.userId,
        action: 'cash_count.reject',
        entityType: 'cash_count',
        entityId: count._id,
        entityLabel: `Cash count by ${count.cashierName}`,
        changes: [{ field: 'status', from: 'pending', to: 'rejected' }],
      },
      { session },
    );
    return count;
  });
  return { cashCount: toPublicCashCount(rejected) };
}

/**
 * Every cashier's counts on the chosen days (today by default), newest first. Waiting counts
 * of every day come back when no day is chosen, so a close can be approved the next morning.
 */
async function listCashCounts({ page, limit, dateFrom, dateTo, status }) {
  const anyDay = status === 'pending' && !dateFrom && !dateTo;
  const filter = {
    ...(status && { status }),
    ...(!anyDay && { createdAt: await daysFilter({ dateFrom, dateTo }) }),
  };
  const { items, pagination } = await paginate(CashCount, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
  });
  return { cashCounts: items.map(toPublicCashCount), pagination };
}

module.exports = {
  getToday,
  createCashCount,
  approveCashCount,
  rejectCashCount,
  listCashCounts,
};
