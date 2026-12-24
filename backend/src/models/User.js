const { Schema, model } = require('mongoose');

const USER_ROLES = Object.freeze(['super_admin', 'manager', 'cashier']);
// Roles that manage the catalog, stock, suppliers and sales.
const MANAGEMENT_ROLES = Object.freeze(['super_admin', 'manager']);
// Shop actions the super_admin can switch on or off per manager and per cashier.
const PERMISSIONS = Object.freeze([
  'catalog',
  'stock',
  'transfers',
  'suppliers',
  'supplierPayments',
  'voidSupplierPayments',
  'purchaseOrders',
  'receivePurchaseOrders',
  'voidsAndReturns',
  'sell',
  'tillCost',
  'customers',
  'reports',
  'accounts',
  'onlineOrders',
]);
// Off for every manager until the owner turns them on.
const OWNER_GRANTED = Object.freeze(['voidSupplierPayments', 'tillCost', 'onlineOrders']);
// Each switchable role's permissions before any switch. A super_admin always has all.
const ROLE_PERMISSIONS = Object.freeze({
  manager: Object.freeze(PERMISSIONS.filter((key) => !OWNER_GRANTED.includes(key))),
  cashier: Object.freeze(['sell']),
});

// Till and receipt shortcuts a user may move to other keys. Same ids as `SHORTCUTS` in the
// frontend (features/shortcuts/shortcuts.js); F7 (hold to see the cost) stays fixed.
const CUSTOM_SHORTCUT_IDS = Object.freeze([
  'search',
  'cash',
  'priceCheck',
  'productList',
  'completePrint',
  'complete',
  'quantity',
  'previousBill',
  'clear',
  'hold',
  'heldBills',
  'customer',
  'tillReturn',
  'discount',
  'khata',
  'exactCash',
  'otherPayment',
  'tillSales',
  'backToApp',
  'printReceipt',
]);
// Keys a shortcut may use. Plain letters and digits are what a barcode scanner types. F5, F11
// and F12 and Ctrl+N, T and W belong to the browser; Ctrl+A, C, V, X, Y and Z edit text.
const SHORTCUT_KEY_PATTERN =
  /^(?:F[1-46-9]|F10|Escape|Alt\+(?:[A-Z0-9]|Enter)|Ctrl\+[BDEFGHIJKLMOPQRSU])$/;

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
    // Only changes from the role defaults are stored, so a new key starts at its default.
    deniedPermissions: [{ type: String, enum: PERMISSIONS }],
    grantedPermissions: [{ type: String, enum: PERMISSIONS }],
    // The user's own keys, `{ shortcutId: keys }`. Only changes from the defaults are stored.
    shortcuts: { type: Map, of: String, default: undefined },
  },
  { timestamps: true },
);

/** Effective permission: the role defaults plus granted, minus denied. A super_admin has all. */
function hasPermission(user, key) {
  if (user.role === 'super_admin') {
    return true;
  }
  if (user.deniedPermissions?.includes(key)) {
    return false;
  }
  return ROLE_PERMISSIONS[user.role].includes(key) || Boolean(user.grantedPermissions?.includes(key));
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
    // A document holds a Map, a lean read a plain object.
    shortcuts: Object.fromEntries(
      user.shortcuts instanceof Map ? user.shortcuts : Object.entries(user.shortcuts ?? {}),
    ),
    createdAt: user.createdAt,
  };
}

const User = model('User', userSchema);

/** A signed-in user's switches, read fresh so a change applies on the next request. */
function loadSwitches({ userId, role }) {
  return role === 'super_admin'
    ? { role }
    : User.findById(userId, 'role deniedPermissions grantedPermissions').lean();
}

/** Checks a signed-in user's permission. */
async function checkPermission(auth, key) {
  const user = await loadSwitches(auth);
  return Boolean(user) && hasPermission(user, key);
}

/** Opens a management area: always to management, to a cashier with any of `keys` on. */
async function hasAccess(auth, keys) {
  if (MANAGEMENT_ROLES.includes(auth.role)) {
    return true;
  }
  const user = await loadSwitches(auth);
  return Boolean(user) && keys.some((key) => hasPermission(user, key));
}

/** Cost prices, margins and profit follow the `reports` permission. */
function canSeeCost(auth) {
  return checkPermission(auth, 'reports');
}

module.exports = {
  User,
  USER_ROLES,
  MANAGEMENT_ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  CUSTOM_SHORTCUT_IDS,
  SHORTCUT_KEY_PATTERN,
  toPublicUser,
  checkPermission,
  hasAccess,
  canSeeCost,
};
