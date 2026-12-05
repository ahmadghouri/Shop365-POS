/** Staff roles, in the same order as the backend `USER_ROLES`. */
export const ROLES = Object.freeze(['super_admin', 'manager', 'cashier']);

/** Roles that run the shop (products, stock, purchasing, reports), as in the backend. */
export const MANAGEMENT_ROLES = Object.freeze(['super_admin', 'manager']);

export const ROLE_LABELS = Object.freeze({
  super_admin: 'Super admin',
  manager: 'Manager',
  cashier: 'Cashier',
});
