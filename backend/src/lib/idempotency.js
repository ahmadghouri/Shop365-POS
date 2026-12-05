const { conflict, isDuplicateKeyError } = require('./errors');

/** Finds the document created for `clientRequestId`; another user's document is a 409. */
async function findExisting(Model, { clientRequestId, userId, userField }) {
  const doc = await Model.findOne({ clientRequestId });
  if (doc && String(doc[userField]) !== String(userId)) {
    throw conflict('IDEMPOTENCY_KEY_REUSED', 'This request id was already used by another user');
  }
  return doc;
}

/**
 * Creates a document at most once per `clientRequestId` (unique index on the model).
 * A replay by the same user returns the existing document. Call it outside the
 * transaction: `create` runs the transaction and resolves to the new document.
 */
async function withIdempotency(
  Model,
  { clientRequestId, userId, userField = 'createdBy' },
  create,
) {
  const key = { clientRequestId, userId, userField };
  const existing = await findExisting(Model, key);
  if (existing) {
    return { doc: existing, replayed: true };
  }

  try {
    return { doc: await create(), replayed: false };
  } catch (error) {
    // A concurrent request with the same id won the race.
    if (!isDuplicateKeyError(error, 'clientRequestId')) {
      throw error;
    }
    const winner = await findExisting(Model, key);
    if (!winner) {
      throw error;
    }
    return { doc: winner, replayed: true };
  }
}

module.exports = { withIdempotency };
