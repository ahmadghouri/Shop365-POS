const { Schema, model } = require('mongoose');
const { ONLINE_PAYMENT_METHODS } = require('./OnlineOrder');

// The only allowed `key`: the unique index keeps the collection to one document.
const CONNECTION_KEY = 'shop365';

/**
 * The POS link to its Shop365 business (docs/ONLINE-STORE-FLOW.md). The Shop365 key is
 * stored only encrypted (lib/secret-box.js) and never leaves the backend.
 */
const onlineConnectionSchema = new Schema(
  {
    key: { type: String, enum: [CONNECTION_KEY], required: true, unique: true },
    // Shop365 address, e.g. https://api.shop365.pk (the contract paths are added to it).
    url: { type: String, trim: true, maxlength: 300, default: '' },
    encryptedKey: { type: String, default: null, select: false },
    // "s365pos_<prefix>", safe to show: it tells the owner which key is saved.
    keyHint: { type: String, default: '' },
    // The business the key belongs to, from the last successful check.
    business: {
      type: new Schema(
        { id: String, name: String, status: String },
        { _id: false },
      ),
      default: null,
    },
    connectedAt: { type: Date, default: null },
    lastCheck: {
      type: new Schema(
        { at: Date, ok: Boolean, code: { type: String, default: null } },
        { _id: false },
      ),
      default: null,
    },
    // Where the next GET /orders starts: Shop365's own `next_cursor`, kept as sent.
    orderCursor: {
      type: new Schema({ updatedSince: String, afterId: String }, { _id: false }),
      default: null,
    },
    // The last order pull from Shop365.
    lastOrderPull: {
      type: new Schema(
        { at: Date, ok: Boolean, code: { type: String, default: null } },
        { _id: false },
      ),
      default: null,
    },
    // The money account each Shop365 payment method's sales go into; null: "Shop365 online".
    moneyAccounts: Object.fromEntries(
      ONLINE_PAYMENT_METHODS.map((method) => [
        method,
        { type: Schema.Types.ObjectId, ref: 'MoneyAccount', default: null },
      ]),
    ),
    // The last stock push to Shop365 (services/online-sync.service.js).
    lastStockPush: {
      type: new Schema(
        { at: Date, ok: Boolean, code: { type: String, default: null }, sent: Number },
        { _id: false },
      ),
      default: null,
    },
  },
  { timestamps: true },
);

/** Public shape: the key itself is never included. */
function toPublicConnection(connection, { messages = {} } = {}) {
  const hasKey = Boolean(connection?.keyHint);
  const lastCheck = connection?.lastCheck ?? null;
  const push = connection?.lastStockPush ?? null;
  const pull = connection?.lastOrderPull ?? null;
  let status = 'not_connected';
  if (hasKey) {
    // The newer of the last check and the last order pull (every sync cycle) decides, so a
    // key Shop365 stopped accepting shows as an error without pressing Check.
    const pullIsNewer = pull && (!lastCheck || pull.at > lastCheck.at);
    status = (pullIsNewer ? pull : lastCheck)?.ok ? 'connected' : 'error';
  }
  return {
    status,
    url: connection?.url ?? '',
    hasKey,
    keyHint: connection?.keyHint ?? '',
    business: connection?.business ?? null,
    connectedAt: connection?.connectedAt ?? null,
    lastCheck: lastCheck && {
      at: lastCheck.at,
      ok: lastCheck.ok,
      code: lastCheck.code ?? null,
      message: lastCheck.code ? (messages[lastCheck.code] ?? null) : null,
    },
    lastOrderPull: pull && {
      at: pull.at,
      ok: pull.ok,
      code: pull.code ?? null,
      message: pull.code ? (messages[pull.code] ?? null) : null,
    },
    lastStockPush: push && {
      at: push.at,
      ok: push.ok,
      code: push.code ?? null,
      message: push.code ? (messages[push.code] ?? null) : null,
      sent: push.sent ?? 0,
    },
    moneyAccounts: Object.fromEntries(
      ONLINE_PAYMENT_METHODS.map((method) => {
        const accountId = connection?.moneyAccounts?.[method];
        return [method, accountId ? String(accountId) : null];
      }),
    ),
  };
}

const OnlineConnection = model('OnlineConnection', onlineConnectionSchema);

module.exports = { OnlineConnection, CONNECTION_KEY, toPublicConnection };
