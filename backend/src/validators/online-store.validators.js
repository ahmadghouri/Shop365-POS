const { z } = require('zod');
const { config } = require('../config/env');
const { ONLINE_PAYMENT_METHODS } = require('../models/OnlineOrder');
const { objectId } = require('./common.validators');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

// docs/SHOP365-AGENT-GUIDE.md 5.1: "s365pos_<8 base62>_<32+ base62>".
const SHOP365_KEY = /^s365pos_[0-9A-Za-z]{8}_[0-9A-Za-z]{32,200}$/;

function parseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/** Why an address cannot be used, or null. Production needs HTTPS, except on this computer. */
function addressProblem(value) {
  const url = parseUrl(value);
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    return 'Enter the Shop365 address, for example https://api.shop365.pk';
  }
  if (url.username || url.password || url.search || url.hash) {
    return 'Enter the address only, without a user name, ? or #';
  }
  if (config.isProduction && url.protocol === 'http:' && !LOCAL_HOSTS.has(url.hostname)) {
    return 'The Shop365 address must start with https://';
  }
  return null;
}

const shop365Url = z
  .string({ error: 'Shop365 address must be text' })
  .trim()
  .max(300, 'Shop365 address must be at most 300 characters')
  .superRefine((value, ctx) => {
    const problem = addressProblem(value);
    if (problem) {
      ctx.addIssue({ code: 'custom', message: problem });
    }
  })
  // One spelling: no trailing slash.
  .transform((value) => parseUrl(value).href.replace(/\/+$/, ''));

const shop365Key = z
  .string({ error: 'Shop365 key must be text' })
  .trim()
  .regex(SHOP365_KEY, 'This is not a Shop365 POS key. It starts with s365pos_');

/** Saving the connection. The key may be left out to keep the saved one. */
const saveOnlineStoreBody = z.strictObject({
  url: shop365Url,
  key: shop365Key.optional(),
});

/** Every Shop365 payment method with its account id, or null for "Shop365 online". */
const saveMoneyAccountsBody = z.strictObject(
  Object.fromEntries(
    ONLINE_PAYMENT_METHODS.map((method) => [method, objectId('account id').nullable()]),
  ),
);

module.exports = { saveOnlineStoreBody, saveMoneyAccountsBody, SHOP365_KEY };
