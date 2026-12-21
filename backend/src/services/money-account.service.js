const { recordAudit, diffChanges } = require('../lib/audit');
const { zonedDayRange } = require('../lib/dates');
const { badRequest, conflict, notFound, isDuplicateKeyError } = require('../lib/errors');
const { withIdempotency } = require('../lib/idempotency');
const { paginate } = require('../lib/pagination');
const { runInTransaction } = require('../lib/transaction');
const { AccountEntry, toPublicEntry } = require('../models/AccountEntry');
const { nextNumber } = require('../models/Counter');
const { MoneyAccount, toPublicAccount } = require('../models/MoneyAccount');
const { linkAttachments } = require('./attachment.service');
const { getSettings } = require('./settings.service');

const MAX_ACCOUNTS = 200;
const EDITABLE_FIELDS = Object.freeze([
  'name',
  'bankName',
  'accountTitle',
  'accountNumber',
  'isActive',
]);
const VOIDABLE_TYPES = Object.freeze(['money_in', 'transfer_out', 'transfer_in']);
const TRANSFER_TYPES = Object.freeze(['transfer_out', 'transfer_in']);

const accountNotFound = () => notFound('ACCOUNT_NOT_FOUND', 'Account not found');
const nameTaken = () => conflict('ACCOUNT_NAME_TAKEN', 'An account with this name already exists');
const requestIdReused = () =>
  conflict('IDEMPOTENCY_KEY_REUSED', 'This request id was already used for another entry');

async function findAccountOrFail(accountId, session = null) {
  const account = await MoneyAccount.findById(accountId).session(session).lean();
  if (!account) {
    throw accountNotFound();
  }
  return account;
}

async function getAccount(accountId) {
  return toPublicAccount(await findAccountOrFail(accountId));
}

async function toPublicEntries(entries) {
  await AccountEntry.populate(entries, [
    { path: 'createdBy', select: 'name' },
    { path: 'attachments', select: 'contentType' },
  ]);
  return entries.map(toPublicEntry);
}

const accountRef = (account) => ({ kind: 'money_account', id: account._id, label: account.name });

/**
 * Posts one ledger entry inside the caller's transaction and moves the account balance by the
 * signed `amount`. The balance may go below zero. A reversal also posts to an inactive account,
 * so a past record can always be voided.
 */
async function postAccountEntry(
  {
    accountId,
    amount,
    type,
    occurredAt = new Date(),
    note = '',
    ref = null,
    userId,
    entryNumber,
    clientRequestId,
  },
  session,
) {
  const filter = type === 'reversal' ? { _id: accountId } : { _id: accountId, isActive: true };
  const account = await MoneyAccount.findOneAndUpdate(
    filter,
    { $inc: { balance: amount } },
    { returnDocument: 'after', session, projection: 'balance', lean: true },
  );
  if (!account) {
    const exists = await MoneyAccount.exists({ _id: accountId }).session(session);
    throw exists ? badRequest('ACCOUNT_INACTIVE', 'This account is inactive') : accountNotFound();
  }
  const [entry] = await AccountEntry.create(
    [
      {
        entryNumber,
        account: accountId,
        type,
        amount,
        balanceAfter: account.balance,
        occurredAt,
        note,
        ref,
        createdBy: userId,
        clientRequestId,
      },
    ],
    { session },
  );
  return entry;
}

/** Active accounts by name, or all of them with `status: 'all'`. */
async function listAccounts({ status }) {
  const filter = status === 'all' ? {} : { isActive: true };
  const accounts = await MoneyAccount.find(filter).sort({ name: 1 }).limit(MAX_ACCOUNTS).lean();
  return accounts.map(toPublicAccount);
}

/** Creates an account; a non-zero opening balance is posted as its first ledger entry. */
async function createAccount({ userId, openingBalance = 0, ...fields }) {
  let created;
  try {
    created = await runInTransaction(async (session) => {
      const [account] = await MoneyAccount.create([{ ...fields, openingBalance }], { session });
      if (openingBalance > 0) {
        await postAccountEntry(
          {
            accountId: account._id,
            amount: openingBalance,
            type: 'opening',
            note: 'Opening balance',
            userId,
          },
          session,
        );
      }
      await recordAudit(
        {
          actorId: userId,
          action: 'money_account.create',
          entityType: 'money_account',
          entityId: account._id,
          entityLabel: account.name,
          changes: [{ field: 'openingBalance', from: null, to: openingBalance }],
        },
        { session },
      );
      return account;
    });
  } catch (error) {
    throw isDuplicateKeyError(error, 'name') ? nameTaken() : error;
  }
  return getAccount(created._id);
}

/** Changes the name, bank details or status. The type and opening balance stay as created. */
async function updateAccount(accountId, { userId, ...changes }) {
  const account = await MoneyAccount.findById(accountId);
  if (!account) {
    throw accountNotFound();
  }
  const before = account.toObject();
  account.set(changes);
  try {
    await account.save();
  } catch (error) {
    throw isDuplicateKeyError(error, 'name') ? nameTaken() : error;
  }
  await recordAudit({
    actorId: userId,
    action: 'money_account.update',
    entityType: 'money_account',
    entityId: account._id,
    entityLabel: account.name,
    changes: diffChanges(before, account, EDITABLE_FIELDS),
  });
  return toPublicAccount(account);
}

async function sumAmounts(match, stages = []) {
  const [row] = await AccountEntry.aggregate([
    { $match: match },
    ...stages,
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  return row?.total ?? 0;
}

/**
 * One page of an account's entries in shop-timezone days, oldest first, with the balance before
 * the range, the running balance after each entry and the balance at the end of the range.
 */
async function getLedger({ accountId, dateFrom, dateTo, page, limit }) {
  const [account, settings] = await Promise.all([findAccountOrFail(accountId), getSettings()]);
  const { start, end } = zonedDayRange({ dateFrom, dateTo, timeZone: settings.timezone });
  const inRange = { account: account._id, occurredAt: { $gte: start, $lt: end } };
  const sort = { occurredAt: 1, _id: 1 };
  const skipped = (page - 1) * limit;

  const [openingBalance, rangeTotal, beforePage, { items, pagination }] = await Promise.all([
    sumAmounts({ account: account._id, occurredAt: { $lt: start } }),
    sumAmounts(inRange),
    skipped ? sumAmounts(inRange, [{ $sort: sort }, { $limit: skipped }]) : 0,
    paginate(AccountEntry, inRange, { page, limit, sort }),
  ]);

  let balance = openingBalance + beforePage;
  const entries = (await toPublicEntries(items)).map((entry) => {
    balance += entry.amount;
    return { ...entry, balance };
  });

  return {
    account: toPublicAccount(account),
    openingBalance,
    entries,
    closingBalance: openingBalance + rangeTotal,
    pagination,
  };
}

/** Money added to an account, e.g. sales banked or the owner's investment, with photos. Idempotent. */
async function addMoneyIn({
  userId,
  accountId,
  clientRequestId,
  amount,
  occurredAt,
  note,
  attachmentIds = [],
}) {
  const { doc, replayed } = await withIdempotency(AccountEntry, { clientRequestId, userId }, () =>
    runInTransaction(async (session) => {
      const account = await findAccountOrFail(accountId, session);
      const entryNumber = await nextNumber('money_in', 'IN', { session });
      const entry = await postAccountEntry(
        {
          accountId,
          amount,
          type: 'money_in',
          occurredAt,
          note,
          userId,
          entryNumber,
          clientRequestId,
        },
        session,
      );
      if (attachmentIds.length) {
        entry.attachments = await linkAttachments(
          { attachmentIds, userId, owner: { kind: 'account_entry', id: entry._id } },
          session,
        );
        await entry.save({ session });
      }
      await recordAudit(
        {
          actorId: userId,
          action: 'money_in.create',
          entityType: 'account_entry',
          entityId: entry._id,
          entityLabel: `${entryNumber} (${account.name})`,
          changes: [{ field: 'amount', from: null, to: amount }],
        },
        { session },
      );
      return entry;
    }),
  );

  if (doc.type !== 'money_in' || String(doc.account) !== accountId) {
    throw requestIdReused();
  }
  const [[entry], account] = await Promise.all([toPublicEntries([doc]), getAccount(accountId)]);
  return { entry, account, replayed };
}

/** Both sides of a move, money out first, with their accounts. */
async function loadTransfer(entryNumber) {
  const entries = await AccountEntry.find({ entryNumber, type: { $in: TRANSFER_TYPES } })
    .sort({ amount: 1 })
    .lean();
  const [publicEntries, accounts] = await Promise.all([
    toPublicEntries(entries),
    Promise.all(entries.map((entry) => getAccount(entry.account))),
  ]);
  return { entries: publicEntries, accounts };
}

/** Moves money between two accounts (e.g. cash deposited in the bank) in one transaction. Idempotent. */
async function createTransfer({
  userId,
  clientRequestId,
  fromAccountId,
  toAccountId,
  amount,
  occurredAt,
  note,
}) {
  const { doc, replayed } = await withIdempotency(AccountEntry, { clientRequestId, userId }, () =>
    runInTransaction(async (session) => {
      const from = await findAccountOrFail(fromAccountId, session);
      const to = await findAccountOrFail(toAccountId, session);
      const entryNumber = await nextNumber('money_transfer', 'MOV', { session });
      const shared = { occurredAt: occurredAt ?? new Date(), note, userId, entryNumber };
      const out = await postAccountEntry(
        {
          ...shared,
          accountId: fromAccountId,
          amount: -amount,
          type: 'transfer_out',
          ref: accountRef(to),
          clientRequestId,
        },
        session,
      );
      await postAccountEntry(
        { ...shared, accountId: toAccountId, amount, type: 'transfer_in', ref: accountRef(from) },
        session,
      );
      await recordAudit(
        {
          actorId: userId,
          action: 'money_transfer.create',
          entityType: 'account_entry',
          entityId: out._id,
          entityLabel: `${entryNumber} (${from.name} to ${to.name})`,
          changes: [{ field: 'amount', from: null, to: amount }],
        },
        { session },
      );
      return out;
    }),
  );

  if (doc.type !== 'transfer_out' || String(doc.account) !== fromAccountId) {
    throw requestIdReused();
  }
  return { ...(await loadTransfer(doc.entryNumber)), replayed };
}

/**
 * Voids money in or a move (both sides) and posts a reversal entry for each, dated now.
 * Supplier payments and expenses are voided through their own records.
 */
async function voidEntry({ userId, entryId, reason }) {
  const voided = await runInTransaction(async (session) => {
    const entry = await AccountEntry.findById(entryId).session(session).lean();
    if (!entry) {
      throw notFound('ENTRY_NOT_FOUND', 'Entry not found');
    }
    if (!VOIDABLE_TYPES.includes(entry.type)) {
      throw badRequest('ENTRY_NOT_VOIDABLE', 'Only money in and moves can be voided here');
    }
    const filter =
      entry.type === 'money_in'
        ? { _id: entry._id }
        : { entryNumber: entry.entryNumber, type: { $in: TRANSFER_TYPES } };
    const { modifiedCount } = await AccountEntry.updateMany(
      { ...filter, status: 'completed' },
      { $set: { status: 'voided', voidedAt: new Date(), voidedBy: userId, voidReason: reason } },
      { session },
    );
    if (!modifiedCount) {
      throw conflict('ENTRY_ALREADY_VOIDED', 'This entry is already voided');
    }

    const originals = await AccountEntry.find(filter).sort({ amount: 1 }).session(session).lean();
    for (const original of originals) {
      await postAccountEntry(
        {
          accountId: original.account,
          amount: -original.amount,
          type: 'reversal',
          note: reason,
          ref: { kind: 'account_entry', id: original._id, label: original.entryNumber },
          userId,
        },
        session,
      );
    }
    await recordAudit(
      {
        actorId: userId,
        action: 'account_entry.void',
        entityType: 'account_entry',
        entityId: entry._id,
        entityLabel: entry.entryNumber,
        changes: [{ field: 'status', from: 'completed', to: 'voided' }],
      },
      { session },
    );
    return originals;
  });

  return { entries: await toPublicEntries(voided) };
}

module.exports = {
  postAccountEntry,
  listAccounts,
  createAccount,
  updateAccount,
  getLedger,
  addMoneyIn,
  createTransfer,
  voidEntry,
};
