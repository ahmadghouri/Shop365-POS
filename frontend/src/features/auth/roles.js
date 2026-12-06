/** Staff roles, in the same order as the backend `USER_ROLES`. */
export const ROLES = Object.freeze(['super_admin', 'manager', 'cashier']);

/** Roles that run the shop (products, stock, purchasing, reports), as in the backend. */
export const MANAGEMENT_ROLES = Object.freeze(['super_admin', 'manager']);

export const ROLE_LABELS = Object.freeze({
  super_admin: 'Super admin',
  manager: 'Manager',
  cashier: 'Cashier',
});

/** Whether `user` may use an action; `permissions` comes from the backend, already per role. */
export function can(user, key) {
  return Boolean(user?.permissions?.[key]);
}

/** Whether `user` may open an item listing `roles` (default all) and an optional `permission`. */
export function canAccess(user, { roles = ROLES, permission }) {
  return roles.includes(user?.role) && (!permission || can(user, permission));
}
