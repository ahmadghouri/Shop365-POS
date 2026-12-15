const { isDeepStrictEqual } = require('node:util');
const { AuditLog } = require('../models/AuditLog');
const { User } = require('../models/User');

/** `{ field, from, to }` for each of `fields` whose plain value differs between `before` and `after`. */
function diffChanges(before, after, fields) {
  return fields
    .map((field) => ({ field, from: before[field] ?? null, to: after[field] ?? null }))
    .filter(({ from, to }) => !isDeepStrictEqual(from, to));
}

/**
 * Appends one audit entry. Pass the caller's transaction `session` so the entry commits or
 * rolls back with the change. `action` must be in AUDIT_ACTIONS (models/AuditLog.js).
 * Never put passwords, hashes or tokens in `changes`.
 */
async function recordAudit(
  { actorId, action, entityType, entityId = null, entityLabel = '', changes = [] },
  { session = null } = {},
) {
  const actor = await User.findById(actorId, 'name').session(session).lean();
  await AuditLog.create(
    [{ actor: actorId, actorName: actor?.name ?? '', action, entityType, entityId, entityLabel, changes }],
    { session },
  );
}

module.exports = { recordAudit, diffChanges };
