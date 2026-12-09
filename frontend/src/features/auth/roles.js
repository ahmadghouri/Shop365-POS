/** Staff roles, in the same order as the backend `USER_ROLES`. */
export const ROLES = Object.freeze(['super_admin', 'manager', 'cashier']);

/** Roles that run the shop (products, stock, purchasing, reports), as in the backend. */
export const MANAGEMENT_ROLES = Object.freeze(['super_admin', 'manager']);

export const ROLE_LABELS = Object.freeze({
  super_admin: 'Super admin',
  manager: 'Manager',
  cashier: 'Cashier',
});

/** Permissions that open each management page to a cashier; management always gets in. */
export const PAGE_ACCESS = Object.freeze({
  products: ['catalog', 'stock'],
  categories: ['catalog'],
  stock: ['stock'],
  transfers: ['transfers'],
  purchaseOrders: ['purchaseOrders', 'receivePurchaseOrders'],
  autoOrders: ['purchaseOrders'],
  suppliers: ['suppliers', 'supplierPayments'],
  accounts: ['accounts'],
  supplierPayments: ['supplierPayments', 'accounts'],
});

/** Whether `user` may use an action; `permissions` comes from the backend, already per role. */
export function can(user, key) {
  return Boolean(user?.permissions?.[key]);
}

/** Whether `user` may open a management area: always management, a cashier with any of `keys` on. */
export function hasAccess(user, keys) {
  return MANAGEMENT_ROLES.includes(user?.role) || keys.some((key) => can(user, key));
}

/**
 * Whether `user` may open an item listing `roles` (default all), an optional `permission` that
 * must be on, and optional `access` keys for `hasAccess`.
 */
export function canAccess(user, { roles = ROLES, permission, access }) {
  return (
    roles.includes(user?.role) &&
    (!permission || can(user, permission)) &&
    (!access || hasAccess(user, access))
  );
}
