const mongoose = require('mongoose');

/**
 * Runs `fn(session)` in a MongoDB transaction and returns its result.
 * The driver retries `fn` on transient errors (such as a write conflict), so every
 * database call inside it must pass `session` and run sequentially.
 */
function runInTransaction(fn) {
  return mongoose.connection.transaction(fn);
}

module.exports = { runInTransaction };
