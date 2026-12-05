const { User } = require('../../src/models/User');
const { Session } = require('../../src/models/Session');
const sessionService = require('../../src/services/session.service');
const { countPendingChanges, applyChanges } = require('../../scripts/migrate-roles');
const { useTestDatabase } = require('../helpers/db');

useTestDatabase();

const PENDING = Object.freeze({ roles: { admin: 1, user: 1 }, missingIsActive: 2 });
const NOTHING_PENDING = Object.freeze({ roles: { admin: 0, user: 0 }, missingIsActive: 0 });

/** Inserts users as the old schema stored them (raw, so the new role enum does not apply). */
async function insertLegacyUsers() {
  const { insertedIds } = await User.collection.insertMany([
    { name: 'Old Admin', email: 'old.admin@example.com', passwordHash: 'x', role: 'admin' },
    { name: 'Old User', email: 'old.user@example.com', passwordHash: 'x', role: 'user' },
    {
      name: 'Current',
      email: 'current@example.com',
      passwordHash: 'x',
      role: 'manager',
      isActive: false,
    },
  ]);
  const [adminId, userId, currentId] = Object.values(insertedIds);
  await Promise.all(
    [adminId, userId, currentId].map((id) => sessionService.createSession({ userId: id })),
  );
  return { adminId, userId, currentId };
}

describe('migrate-roles', () => {
  it('counts pending changes without writing anything', async () => {
    const { adminId } = await insertLegacyUsers();

    expect(await countPendingChanges()).toEqual(PENDING);

    const admin = await User.collection.findOne({ _id: adminId });
    expect(admin.role).toBe('admin');
    expect(await Session.countDocuments({ revokedAt: null })).toBe(3);
  });

  it('maps the old roles, marks users active, and signs out only changed users', async () => {
    const { adminId, userId, currentId } = await insertLegacyUsers();

    expect(await applyChanges()).toEqual(PENDING);

    const users = await User.find().sort({ email: 1 }).lean();
    expect(users.map(({ email, role, isActive }) => ({ email, role, isActive }))).toEqual([
      { email: 'current@example.com', role: 'manager', isActive: false },
      { email: 'old.admin@example.com', role: 'super_admin', isActive: true },
      { email: 'old.user@example.com', role: 'cashier', isActive: true },
    ]);

    const revoked = await Session.find({ revokedReason: 'role_changed' }).lean();
    expect(revoked.map((session) => String(session.user)).sort()).toEqual(
      [String(adminId), String(userId)].sort(),
    );
    expect(await Session.exists({ user: currentId, revokedAt: null })).toBeTruthy();
  });

  it('is idempotent', async () => {
    await insertLegacyUsers();
    await applyChanges();

    expect(await applyChanges()).toEqual(NOTHING_PENDING);
    expect(await countPendingChanges()).toEqual(NOTHING_PENDING);
  });
});
