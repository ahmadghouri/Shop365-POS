const { recordAudit, diffChanges } = require('../lib/audit');
const { badRequest, conflict } = require('../lib/errors');
const { MoneyAccount } = require('../models/MoneyAccount');
const { Product } = require('../models/Product');
const { Settings, SETTINGS_KEY, toPublicSettings } = require('../models/Settings');

const SINGLETON = Object.freeze({ key: SETTINGS_KEY });

/**
 * Returns the shop settings, creating them with defaults on the first read.
 * Concurrent first reads are safe: the unique `key` index makes MongoDB retry
 * the losing upsert as a plain read.
 */
async function getSettings() {
  const now = new Date();
  const settings = await Settings.findOneAndUpdate(
    SINGLETON,
    // Writes only when inserting, so reads never move `updatedAt`.
    { $setOnInsert: { createdAt: now, updatedAt: now } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, timestamps: false, lean: true },
  );
  return toPublicSettings(settings);
}

/** A scale code longer than the label's code field could never be scanned. */
async function assertScaleCodesFit(codeDigits) {
  const count = await Product.countDocuments({ scaleCode: { $gte: 10 ** codeDigits } });
  if (count > 0) {
    throw conflict(
      'SCALE_CODES_TOO_LONG',
      `${count} product(s) have a scale code longer than ${codeDigits} digits`,
      [{ field: 'scaleBarcode.codeDigits', count }],
    );
  }
}

/** Each newly chosen sales account must exist and be active; unchanged ones may have closed since. */
async function assertSalesAccounts(salesAccounts, current) {
  const ids = [
    ...new Set(
      Object.entries(salesAccounts)
        .filter(([method, id]) => id && id !== current[method])
        .map(([, id]) => id),
    ),
  ];
  const active = await MoneyAccount.countDocuments({ _id: { $in: ids }, isActive: true });
  if (active !== ids.length) {
    const message = 'Choose active accounts for sales money';
    throw badRequest('ACCOUNT_INVALID', message, [{ field: 'salesAccounts', message }]);
  }
}

/** Applies a validated partial update and audits it. Unset fields keep their value (or default). */
async function updateSettings(changes, actorId) {
  if (changes.scaleBarcode) {
    await assertScaleCodesFit(changes.scaleBarcode.codeDigits);
  }
  const before = await getSettings();
  if (changes.salesAccounts) {
    await assertSalesAccounts(changes.salesAccounts, before.salesAccounts);
  }
  const settings = await Settings.findOneAndUpdate(SINGLETON, { $set: changes }, {
    upsert: true,
    returnDocument: 'after',
    setDefaultsOnInsert: true,
    runValidators: true,
    lean: true,
  });
  const after = toPublicSettings(settings);
  await recordAudit({
    actorId,
    action: 'settings.update',
    entityType: 'settings',
    entityLabel: 'Shop settings',
    changes: diffChanges(before, after, Object.keys(changes)),
  });
  return after;
}

module.exports = { getSettings, updateSettings };
