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
    { upsert: true, new: true, setDefaultsOnInsert: true, timestamps: false, lean: true },
  );
  return toPublicSettings(settings);
}

/** Applies a validated partial update. Unset fields keep their value (or default). */
async function updateSettings(changes) {
  const settings = await Settings.findOneAndUpdate(SINGLETON, { $set: changes }, {
    upsert: true,
    new: true,
    setDefaultsOnInsert: true,
    runValidators: true,
    lean: true,
  });
  return toPublicSettings(settings);
}

module.exports = { getSettings, updateSettings };
