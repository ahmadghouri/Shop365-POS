const mongoose = require('mongoose');

const AFTER_COMMIT = Symbol('afterCommit');

/**
 * Runs `fn(session)` in a MongoDB transaction and returns its result.
 * The driver retries `fn` on transient errors (such as a write conflict), so every
 * database call inside it must pass `session` and run sequentially.
 * Work added with `afterCommit` runs, in order, once the transaction has committed.
 */
async function runInTransaction(fn) {
  let callbacks = [];
  const result = await mongoose.connection.transaction((session) => {
    // A retried attempt starts again with no callbacks.
    callbacks = [];
    session[AFTER_COMMIT] = callbacks;
    return fn(session);
  });
  for (const callback of callbacks) {
    await callback();
  }
  return result;
}

/** Queues `callback` to run after the transaction of `session` commits; nothing runs on a rollback. */
function afterCommit(session, callback) {
  session?.[AFTER_COMMIT]?.push(callback);
}

module.exports = { runInTransaction, afterCommit };
