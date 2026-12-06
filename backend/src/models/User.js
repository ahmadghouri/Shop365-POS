const { Schema, model } = require('mongoose');

const USER_ROLES = Object.freeze(['super_admin', 'manager', 'cashier']);
// Roles that manage the catalog, stock, suppliers and sales.
const MANAGEMENT_ROLES = Object.freeze(['super_admin', 'manager']);
// Shop actions the super_admin can switch off per manager.
const PERMISSIONS = Object.freeze([
  'catalog',
  'stock',
  'transfers',
  'suppliers',
  'supplierPayments',
  'purchaseOrders',
  'receivePurchaseOrders',
  'voidsAndReturns',
  'sell',
  'customers',
  'reports',
]);

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: USER_ROLES, default: 'cashier' },
    // Users are deactivated instead of deleted, because other records reference them.
    isActive: { type: Boolean, default: true },
    passwordChangedAt: { type: Date },
    // Set when a profile picture exists. Also used as a cache-busting version.
    avatarUpdatedAt: { type: Date, default: null },
    // A manager's switched-off permissions. Only OFF is stored, so new keys start ON.
    deniedPermissions: [{ type: String, enum: PERMISSIONS }],
  },
  { timestamps: true },
);

/** Effective permission: a super_admin has all, a cashier only sells, a manager all but denied. */
function hasPermission(user, key) {
  if (user.role === 'manager') {
    return !user.deniedPermissions?.includes(key);
  }
  return user.role === 'super_admin' || key === 'sell';
}

/** Public representation. Never includes the password hash. */
function toPublicUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    permissions: Object.fromEntries(PERMISSIONS.map((key) => [key, hasPermission(user, key)])),
    avatarVersion: user.avatarUpdatedAt ? new Date(user.avatarUpdatedAt).getTime() : null,
    createdAt: user.createdAt,
  };
}

const User = model('User', userSchema);

/** Checks a signed-in user's permission. A manager's switches are read fresh on every call. */
async function checkPermission({ userId, role }, key) {
  const user =
    role === 'manager' ? await User.findById(userId, 'role deniedPermissions').lean() : { role };
  return Boolean(user) && hasPermission(user, key);
}

/** Cost prices, margins and profit follow the `reports` permission; cashiers never see them. */
function canSeeCost(auth) {
  return checkPermission(auth, 'reports');
}

module.exports = {
  User,
  USER_ROLES,
  MANAGEMENT_ROLES,
  PERMISSIONS,
  toPublicUser,
  checkPermission,
  canSeeCost,
};
