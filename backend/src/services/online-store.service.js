const { config } = require('../config/env');
const { recordAudit, diffChanges } = require('../lib/audit');
const { badRequest, conflict } = require('../lib/errors');
const { seal, open } = require('../lib/secret-box');
const { Shop365Error, SHOP365_ERROR_MESSAGES, getMe } = require('../lib/shop365-client');
const {
  OnlineConnection,
  CONNECTION_KEY,
  toPublicConnection,
} = require('../models/OnlineConnection');
const { MoneyAccount } = require('../models/MoneyAccount');
const { OnlineLink } = require('../models/OnlineLink');
const { ONLINE_PAYMENT_METHODS } = require('../models/OnlineOrder');
const { createAccount } = require('./money-account.service');

const SINGLETON = Object.freeze({ key: CONNECTION_KEY });
const SEAL_OPTIONS = Object.freeze({ secret: config.onlineStore.keySecret, purpose: 'shop365-key' });

const CHECK_MESSAGES = Object.freeze({
  ...SHOP365_ERROR_MESSAGES,
  KEY_UNREADABLE: 'The saved key can no longer be read. Enter the Shop365 key again.',
});

const toPublic = (connection) => toPublicConnection(connection, { messages: CHECK_MESSAGES });

/** The saved connection with its encrypted key (backend use only), or null. */
const loadConnection = () =>
  OnlineConnection.findOne(SINGLETON).select('+encryptedKey').lean();

/** "s365pos_Ab3dE6gH": names the key without its secret part. */
const keyHintOf = (key) => key.split('_').slice(0, 2).join('_');

/** The connection as the owner sees it. Never includes the key. */
async function getConnection() {
  return toPublic(await OnlineConnection.findOne(SINGLETON).lean());
}

/** What GET /me says about the saved key, as fields to store. */
async function checkWithShop365(connection) {
  const at = new Date();
  const key = open(connection.encryptedKey, SEAL_OPTIONS);
  if (key === null) {
    return { lastCheck: { at, ok: false, code: 'KEY_UNREADABLE' } };
  }
  try {
    const me = await getMe({ baseUrl: connection.url, key, timeoutMs: config.onlineStore.timeoutMs });
    return {
      business: me.business,
      connectedAt: connection.connectedAt ?? at,
      lastCheck: { at, ok: true, code: null },
    };
  } catch (error) {
    if (!(error instanceof Shop365Error)) {
      throw error;
    }
    return { lastCheck: { at, ok: false, code: error.code } };
  }
}

/**
 * Asks Shop365 whether the saved key works and stores the answer. The answer is dropped
 * when the key or address changed while Shop365 was answering.
 */
async function runCheck(connection) {
  const changes = await checkWithShop365(connection);
  const saved = await OnlineConnection.findOneAndUpdate(
    { ...SINGLETON, encryptedKey: connection.encryptedKey, url: connection.url },
    { $set: changes },
    { returnDocument: 'after', lean: true },
  );
  return saved ? toPublic(saved) : getConnection();
}

/**
 * Saves the Shop365 address and, when given, a new key, then checks them with Shop365.
 * A new key starts a new connection: the business and check of the old key are cleared.
 */
async function saveConnection({ url, key }, actorId) {
  const current = await loadConnection();
  if (!key && !current?.encryptedKey) {
    const message = 'Enter the Shop365 key';
    throw badRequest('KEY_REQUIRED', message, [{ field: 'key', message }]);
  }

  const changes = { url };
  if (key) {
    Object.assign(changes, {
      encryptedKey: seal(key, SEAL_OPTIONS),
      keyHint: keyHintOf(key),
      business: null,
      connectedAt: null,
      lastCheck: null,
      lastStockPush: null,
      // Another key may belong to another shop: pull its orders from the start.
      orderCursor: null,
      lastOrderPull: null,
    });
    // Another key may belong to another Shop365 shop: send every linked item again.
    await OnlineLink.updateMany({}, { $set: { sentQuantity: null, sentAt: null, syncError: null } });
  }
  const saved = await OnlineConnection.findOneAndUpdate(SINGLETON, { $set: changes }, {
    upsert: true,
    returnDocument: 'after',
    setDefaultsOnInsert: true,
    runValidators: true,
  })
    .select('+encryptedKey')
    .lean();

  await recordAudit({
    actorId,
    action: 'online_store.connect',
    entityType: 'online_store',
    entityLabel: 'Shop365',
    changes: diffChanges(toPublic(current), toPublic(saved), ['url', 'keyHint']),
  });
  return runCheck(saved);
}

/** Checks the saved key again, e.g. after the Shop365 admin switched POS on again. */
async function checkConnection() {
  const current = await loadConnection();
  if (!current?.encryptedKey) {
    throw conflict('NOT_CONNECTED', 'Save a Shop365 key first');
  }
  return runCheck(current);
}

/** Forgets the key on this POS. The shop owner removes it on Shop365 with Disconnect. */
async function disconnect(actorId) {
  const current = await loadConnection();
  if (!current?.encryptedKey) {
    return toPublic(current);
  }
  const saved = await OnlineConnection.findOneAndUpdate(
    SINGLETON,
    {
      $set: {
        encryptedKey: null,
        keyHint: '',
        business: null,
        connectedAt: null,
        lastCheck: null,
        lastStockPush: null,
      },
    },
    { returnDocument: 'after', lean: true },
  );
  await recordAudit({
    actorId,
    action: 'online_store.disconnect',
    entityType: 'online_store',
    entityLabel: 'Shop365',
    changes: diffChanges(toPublic(current), toPublic(saved), ['keyHint']),
  });
  return toPublic(saved);
}

/**
 * What a call to Shop365 needs: `{ baseUrl, key, timeoutMs }`, or null when this POS has
 * no readable key. Backend use only: the key never leaves the backend.
 */
async function shop365Options() {
  const connection = await loadConnection();
  if (!connection?.encryptedKey) {
    return null;
  }
  const key = open(connection.encryptedKey, SEAL_OPTIONS);
  return key === null ? null : { baseUrl: connection.url, key, timeoutMs: config.onlineStore.timeoutMs };
}

/** Like shop365Options, but throws 409 NOT_CONNECTED for a person asking. */
async function requireShop365Options() {
  const options = await shop365Options();
  if (!options) {
    throw conflict('NOT_CONNECTED', 'Connect this POS to Shop365 first (Settings, Online store)');
  }
  return options;
}

/** Records the result of a stock push for the owner to see. */
async function recordStockPush(lastStockPush) {
  await OnlineConnection.updateOne(
    { ...SINGLETON, encryptedKey: { $ne: null } },
    { $set: { lastStockPush } },
  );
}

// ---- Online money accounts (docs/ONLINE-STORE-FLOW.md 4.6) ----

// The wallet account the POS creates for online money when no other account is chosen.
const DEFAULT_ONLINE_ACCOUNT = 'Shop365 online';
const ONLINE_METHOD_NAMES = Object.freeze({
  cash_on_delivery: 'Cash on delivery',
  jazzcash: 'JazzCash',
  meezan_bank: 'Meezan Bank',
});
const methodName = (method) => ONLINE_METHOD_NAMES[method] ?? method;

/**
 * Chooses the money account of each Shop365 payment method (null: "Shop365 online").
 * A newly chosen account must be active; an unchanged one may have closed since.
 */
async function saveMoneyAccounts(moneyAccounts, actorId) {
  const current = await OnlineConnection.findOne(SINGLETON).lean();
  const before = toPublic(current).moneyAccounts;
  const ids = [
    ...new Set(
      Object.entries(moneyAccounts)
        .filter(([method, id]) => id && id !== before[method])
        .map(([, id]) => id),
    ),
  ];
  const active = await MoneyAccount.countDocuments({ _id: { $in: ids }, isActive: true });
  if (active !== ids.length) {
    const message = 'Choose active accounts for online money';
    throw badRequest('ACCOUNT_INVALID', message, [{ field: 'moneyAccounts', message }]);
  }

  const changes = Object.fromEntries(
    Object.entries(moneyAccounts).map(([method, id]) => [`moneyAccounts.${method}`, id]),
  );
  const saved = await OnlineConnection.findOneAndUpdate(SINGLETON, { $set: changes }, {
    upsert: true,
    returnDocument: 'after',
    setDefaultsOnInsert: true,
    lean: true,
  });
  const after = toPublic(saved).moneyAccounts;
  await recordAudit({
    actorId,
    action: 'online_store.money_accounts',
    entityType: 'online_store',
    entityLabel: 'Shop365',
    changes: diffChanges(before, after, ONLINE_PAYMENT_METHODS),
  });
  return toPublic(saved);
}

const accountInactive = (method) =>
  conflict(
    'ONLINE_ACCOUNT_INACTIVE',
    `The money account for ${methodName(method)} is inactive. Choose another in Settings, Online store.`,
    { method },
  );

/**
 * The active money account a delivered order paid by `method` goes into: the chosen one, or
 * "Shop365 online", created as a wallet account the first time it is needed.
 */
async function onlineMoneyAccount(method, userId) {
  const connection = await OnlineConnection.findOne(SINGLETON).select('moneyAccounts').lean();
  const chosen = connection?.moneyAccounts?.[method] ?? null;
  if (chosen) {
    const account = await MoneyAccount.findById(chosen, 'name isActive').lean();
    if (!account?.isActive) {
      throw accountInactive(method);
    }
    return account;
  }

  const findDefault = () =>
    MoneyAccount.findOne({ name: DEFAULT_ONLINE_ACCOUNT }, 'name isActive').lean();
  let account = await findDefault();
  if (!account) {
    try {
      await createAccount({ userId, name: DEFAULT_ONLINE_ACCOUNT, type: 'wallet' });
    } catch (error) {
      // Made at the same moment by another request: use that one.
      if (!(await findDefault())) {
        throw error;
      }
    }
    account = await findDefault();
  }
  if (!account.isActive) {
    throw accountInactive(method);
  }
  return account;
}

module.exports = {
  CHECK_MESSAGES,
  DEFAULT_ONLINE_ACCOUNT,
  ONLINE_METHOD_NAMES,
  saveMoneyAccounts,
  onlineMoneyAccount,
  getConnection,
  saveConnection,
  checkConnection,
  disconnect,
  shop365Options,
  requireShop365Options,
  recordStockPush,
};
