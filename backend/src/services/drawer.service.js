const { DrawerEntry } = require('../models/DrawerEntry');

/**
 * Adds money `cashier` took (or paid back, below zero) to their drawer, inside the caller's
 * transaction, so the next cash count counts it. Nothing is recorded for zero.
 */
async function recordDrawerEntry({ cashier, method, amount, kind, ref }, session) {
  if (amount === 0) {
    return;
  }
  await DrawerEntry.create([{ cashier, method, amount, kind, ref }], { session });
}

module.exports = { recordDrawerEntry };
