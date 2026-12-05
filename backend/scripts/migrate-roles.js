/**
 * Moves existing users from the old roles to the staff roles.
 *
 *   pnpm --filter backend migrate:roles          (dry run: prints counts only)
 *   pnpm --filter backend migrate:roles --apply  (changes the database)
 *
 * - admin -> super_admin and user -> cashier. Changed users are signed out,
 *   because the role is part of their access token.
 * - Users created before `isActive` existed are marked active.
 * - Idempotent: a second run finds nothing to change.
 */
const mongoose = require('mongoose');
const { config } = require('../src/config/env');
const { User } = require('../src/models/User');
const sessionService = require('../src/services/session.service');

const ROLE_CHANGES = Object.freeze([
  { from: 'admin', to: 'super_admin' },
  { from: 'user', to: 'cashier' },
]);
const MISSING_IS_ACTIVE = Object.freeze({ isActive: { $exists: false } });

// The raw collection is used because the schema enum no longer accepts the old roles.
const users = User.collection;

/** Counts the users each change would touch, without writing anything. */
async function countPendingChanges() {
  const roles = {};
  for (const { from } of ROLE_CHANGES) {
    roles[from] = await users.countDocuments({ role: from });
  }
  const missingIsActive = await users.countDocuments(MISSING_IS_ACTIVE);
  return { roles, missingIsActive };
}

/** Applies every change and returns how many users each one touched. */
async function applyChanges() {
  const roles = {};
  for (const { from, to } of ROLE_CHANGES) {
    const userIds = await users.distinct('_id', { role: from });
    await users.updateMany({ _id: { $in: userIds } }, { $set: { role: to } });
    for (const userId of userIds) {
      await sessionService.revokeAllUserSessions(userId, 'role_changed');
    }
    roles[from] = userIds.length;
  }
  const { modifiedCount: missingIsActive } = await users.updateMany(MISSING_IS_ACTIVE, {
    $set: { isActive: true },
  });
  return { roles, missingIsActive };
}

function printCounts({ roles, missingIsActive }) {
  for (const { from, to } of ROLE_CHANGES) {
    console.log(`[migrate-roles] ${from} -> ${to}: ${roles[from]} user(s)`);
  }
  console.log(`[migrate-roles] missing isActive -> true: ${missingIsActive} user(s)`);
}

async function main() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(config.mongodbUri, { serverSelectionTimeoutMS: 10_000 });

  try {
    printCounts(apply ? await applyChanges() : await countPendingChanges());
    console.log(
      apply
        ? '[migrate-roles] Done.'
        : '[migrate-roles] Dry run, nothing changed. Run again with --apply to migrate.',
    );
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`[migrate-roles] Failed: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { countPendingChanges, applyChanges };
