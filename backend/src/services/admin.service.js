const { badRequest, conflict, notFound, isDuplicateKeyError } = require('../lib/errors');
const { paginate } = require('../lib/pagination');
const { escapeRegex } = require('../lib/search');
const { User, USER_ROLES, PERMISSIONS, toPublicUser } = require('../models/User');
const { Session } = require('../models/Session');
const sessionService = require('./session.service');
const { hashPassword } = require('./auth.service');

const DAY_MS = 24 * 60 * 60 * 1000;

function activeSessionFilter(now = new Date()) {
  return { revokedAt: null, expiresAt: { $gt: now } };
}

async function findUserOrFail(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw notFound('USER_NOT_FOUND', 'User not found');
  }
  return user;
}

/** Counts users per role, with 0 for roles nobody has. */
async function countUsersByRole() {
  const rows = await User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]);
  const counts = new Map(rows.map((row) => [row._id, row.count]));
  return Object.fromEntries(USER_ROLES.map((role) => [role, counts.get(role) ?? 0]));
}

async function getStats() {
  const weekAgo = new Date(Date.now() - 7 * DAY_MS);

  const [totalUsers, activeUsers, byRole, newUsersLast7Days, activeSessions] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ isActive: true }),
    countUsersByRole(),
    User.countDocuments({ createdAt: { $gte: weekAgo } }),
    Session.countDocuments(activeSessionFilter()),
  ]);

  return { totalUsers, activeUsers, byRole, newUsersLast7Days, activeSessions };
}

/** Counts active sessions per user for the given user ids. */
async function countActiveSessions(userIds) {
  if (userIds.length === 0) {
    return new Map();
  }

  const rows = await Session.aggregate([
    { $match: { user: { $in: userIds }, ...activeSessionFilter() } },
    { $group: { _id: '$user', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

/** Paginated user list with optional name/email search, role filter, and status filter. */
async function listUsers({ page, limit, search, role, status }) {
  const filter = {};
  if (role) {
    filter.role = role;
  }
  if (status) {
    filter.isActive = status === 'active';
  }
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: pattern }, { email: pattern }];
  }

  const { items: users, pagination } = await paginate(User, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
  });

  const sessionCounts = await countActiveSessions(users.map((user) => user._id));

  return {
    users: users.map((user) => ({
      ...toPublicUser(user),
      activeSessions: sessionCounts.get(String(user._id)) ?? 0,
    })),
    pagination,
  };
}

/** Creates a staff account with a password set by the super_admin. */
async function createUser({ name, email, password, role }) {
  const passwordHash = await hashPassword(password);

  let user;
  try {
    user = await User.create({ name, email, passwordHash, role });
  } catch (error) {
    if (isDuplicateKeyError(error, 'email')) {
      throw conflict('EMAIL_TAKEN', 'An account with this email already exists');
    }
    throw error;
  }

  return toPublicUser(user);
}

/** Renames or (de)activates a user. Deactivation signs the user out on every device. */
async function updateUser({ actorId, userId, name, isActive }) {
  if (userId === actorId && isActive === false) {
    throw badRequest('CANNOT_DEACTIVATE_SELF', 'You cannot deactivate your own account');
  }

  const user = await findUserOrFail(userId);
  if (name !== undefined) {
    user.name = name;
  }
  if (isActive !== undefined) {
    user.isActive = isActive;
  }
  await user.save();

  if (isActive === false) {
    await sessionService.revokeAllUserSessions(user._id, 'user_disabled');
  }

  return toPublicUser(user);
}

/** Sets a new password for a user and signs them out on every device. */
async function setUserPassword({ userId, password }) {
  const user = await findUserOrFail(userId);
  user.passwordHash = await hashPassword(password);
  user.passwordChangedAt = new Date();
  await user.save();

  await sessionService.revokeAllUserSessions(user._id, 'password_set_by_admin');
}

/**
 * Changes another user's role. The role is stored in access tokens, so the
 * user's sessions are revoked to make the change take effect immediately.
 */
async function updateUserRole({ actorId, userId, role }) {
  if (userId === actorId) {
    throw badRequest('CANNOT_CHANGE_OWN_ROLE', 'You cannot change your own role');
  }

  const user = await findUserOrFail(userId);

  if (user.role !== role) {
    user.role = role;
    // A new role starts with every permission switch ON.
    user.deniedPermissions = [];
    await user.save();
    await sessionService.revokeAllUserSessions(user._id, 'role_changed');
  }

  return toPublicUser(user);
}

/** Sets a manager's permission switches. They apply on the next request, without sign-out. */
async function updateUserPermissions({ userId, permissions }) {
  const user = await findUserOrFail(userId);
  if (user.role !== 'manager') {
    throw conflict('NOT_A_MANAGER', 'Permissions can only be changed for managers');
  }

  user.deniedPermissions = PERMISSIONS.filter((key) => !permissions[key]);
  await user.save();
  return toPublicUser(user);
}

/** Signs a user out on every device. */
async function revokeUserSessions({ actorId, userId }) {
  if (userId === actorId) {
    throw badRequest(
      'CANNOT_REVOKE_OWN_SESSIONS',
      'Use "Sign out everywhere" on your dashboard to sign yourself out',
    );
  }

  const exists = await User.exists({ _id: userId });
  if (!exists) {
    throw notFound('USER_NOT_FOUND', 'User not found');
  }

  await sessionService.revokeAllUserSessions(userId, 'admin_revoked');
}

module.exports = {
  getStats,
  listUsers,
  createUser,
  updateUser,
  setUserPassword,
  updateUserRole,
  updateUserPermissions,
  revokeUserSessions,
};
