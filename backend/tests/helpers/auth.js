const request = require('supertest');
const { REFRESH_COOKIE_NAME } = require('../../src/lib/cookies');
const { User } = require('../../src/models/User');
const { hashPassword } = require('../../src/services/auth.service');

const VALID_USER = Object.freeze({
  name: 'Test User',
  email: 'test.user@example.com',
  password: 'Password123',
});

// Effective permissions in the public user, written out to pin the API shape.
const ALL_PERMISSIONS = Object.freeze({
  catalog: true,
  stock: true,
  transfers: true,
  suppliers: true,
  supplierPayments: true,
  voidSupplierPayments: true,
  purchaseOrders: true,
  receivePurchaseOrders: true,
  voidsAndReturns: true,
  sell: true,
  tillCost: true,
  customers: true,
  reports: true,
  accounts: true,
  onlineOrders: true,
});
const MANAGER_PERMISSIONS = Object.freeze({
  ...ALL_PERMISSIONS,
  voidSupplierPayments: false,
  tillCost: false,
  onlineOrders: false,
});
const CASHIER_PERMISSIONS = Object.freeze({
  catalog: false,
  stock: false,
  transfers: false,
  suppliers: false,
  supplierPayments: false,
  voidSupplierPayments: false,
  purchaseOrders: false,
  receivePurchaseOrders: false,
  voidsAndReturns: false,
  sell: true,
  tillCost: false,
  customers: false,
  reports: false,
  accounts: false,
  onlineOrders: false,
});

/** Returns the raw `name=value` pair of the refresh cookie, if set. */
function getRefreshCookie(response) {
  const cookies = response.headers['set-cookie'] ?? [];
  const cookie = cookies.find((value) => value.startsWith(`${REFRESH_COOKIE_NAME}=`));
  return cookie ? cookie.split(';')[0] : null;
}

/** Creates a user in the database (as a super_admin would), then signs in through the API. */
async function createUserAndLogin(app, { role = 'cashier', ...overrides } = {}) {
  const { name, email, password } = { ...VALID_USER, ...overrides };
  await User.create({ name, email, role, passwordHash: await hashPassword(password) });

  const response = await request(app).post('/api/auth/login').send({ email, password }).expect(200);
  return {
    user: response.body.data.user,
    accessToken: response.body.data.accessToken,
    refreshCookie: getRefreshCookie(response),
    credentials: { email, password },
  };
}

module.exports = {
  VALID_USER,
  ALL_PERMISSIONS,
  MANAGER_PERMISSIONS,
  CASHIER_PERMISSIONS,
  getRefreshCookie,
  createUserAndLogin,
};
