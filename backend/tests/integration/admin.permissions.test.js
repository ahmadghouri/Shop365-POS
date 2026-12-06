const request = require('supertest');
const { createApp } = require('../../src/app');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { ALL_PERMISSIONS, CASHIER_PERMISSIONS, createUserAndLogin } = require('../helpers/auth');

useTestDatabase();

const app = createApp();

const FAKE_ID = '0123456789abcdef01234567';

// One guarded route per permission. Without a body, an allowed write stops at validation.
const GUARDED_ROUTES = [
  ['catalog', 'post', '/api/categories'],
  ['stock', 'post', '/api/inventory/adjustments'],
  ['transfers', 'post', '/api/inventory/transfers'],
  ['suppliers', 'post', '/api/suppliers'],
  ['supplierPayments', 'post', `/api/suppliers/${FAKE_ID}/payments`],
  ['purchaseOrders', 'post', '/api/purchase-orders'],
  ['receivePurchaseOrders', 'post', `/api/purchase-orders/${FAKE_ID}/receive`],
  ['voidsAndReturns', 'post', `/api/sales/${FAKE_ID}/void`],
  ['sell', 'post', '/api/sales'],
  ['customers', 'patch', `/api/customers/${FAKE_ID}`],
  ['reports', 'get', '/api/reports/stock-value'],
];

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

const setPermissions = (token, userId, permissions) =>
  authed('put', `/api/admin/users/${userId}/permissions`, token).send({ permissions });

const permissionsOf = async (token) =>
  (await authed('get', '/api/auth/me', token).expect(200)).body.data.user.permissions;

describe('manager permissions', () => {
  it('gives managers and super_admins every permission and cashiers only sell', async () => {
    const manager = await loginAs('manager');
    const admin = await loginAs('super_admin');
    const cashier = await loginAs('cashier');

    expect(await permissionsOf(manager.accessToken)).toEqual(ALL_PERMISSIONS);
    expect(await permissionsOf(admin.accessToken)).toEqual(ALL_PERMISSIONS);
    expect(await permissionsOf(cashier.accessToken)).toEqual(CASHIER_PERMISSIONS);
  });

  it('treats a manager stored before permissions existed as all ON', async () => {
    const admin = await loginAs('super_admin');
    const manager = await loginAs('manager');
    await User.collection.updateOne({ role: 'manager' }, { $unset: { deniedPermissions: 1 } });

    expect(await permissionsOf(manager.accessToken)).toEqual(ALL_PERMISSIONS);
    const { body } = await authed('get', '/api/admin/users?role=manager', admin.accessToken);
    expect(body.data.users[0].permissions).toEqual(ALL_PERMISSIONS);
    await authed('post', '/api/categories', manager.accessToken).send({ name: 'Ghee' }).expect(201);
  });

  it.each(GUARDED_ROUTES)('turning off %s blocks only that manager', async (key, method, path) => {
    const admin = await loginAs('super_admin');
    const manager = await loginAs('manager');
    const other = await loginAs('manager', 'other.manager@example.com');
    await setPermissions(admin.accessToken, manager.user.id, { ...ALL_PERMISSIONS, [key]: false })
      .expect(200);

    const denied = await authed(method, path, manager.accessToken).send({}).expect(403);

    expect(denied.body.error).toEqual({
      code: 'PERMISSION_DENIED',
      message: 'The owner has turned this off for your account.',
    });
    for (const token of [other.accessToken, admin.accessToken]) {
      const response = await authed(method, path, token).send({});
      expect(response.status).not.toBe(403);
    }
  });

  it('keeps cashiers selling when a manager may not sell', async () => {
    const admin = await loginAs('super_admin');
    const manager = await loginAs('manager');
    const cashier = await loginAs('cashier');
    await setPermissions(admin.accessToken, manager.user.id, { ...ALL_PERMISSIONS, sell: false })
      .expect(200);

    await authed('post', '/api/sales', manager.accessToken).send({}).expect(403);
    const response = await authed('post', '/api/sales', cashier.accessToken).send({}).expect(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('applies a change on the next request, without signing in again', async () => {
    const admin = await loginAs('super_admin');
    const manager = await loginAs('manager');
    const addCategory = () =>
      authed('post', '/api/categories', manager.accessToken).send({ name: 'Ghee' });

    await setPermissions(admin.accessToken, manager.user.id, { ...ALL_PERMISSIONS, catalog: false })
      .expect(200);
    await addCategory().expect(403);
    expect((await permissionsOf(manager.accessToken)).catalog).toBe(false);

    await setPermissions(admin.accessToken, manager.user.id, ALL_PERMISSIONS).expect(200);
    await addCategory().expect(201);
    expect((await permissionsOf(manager.accessToken)).catalog).toBe(true);
  });
});

describe('PUT /api/admin/users/:userId/permissions', () => {
  it('stores only the switched-off permissions and returns the user', async () => {
    const admin = await loginAs('super_admin');
    const manager = await loginAs('manager');

    const response = await setPermissions(admin.accessToken, manager.user.id, {
      ...ALL_PERMISSIONS,
      stock: false,
      reports: false,
    }).expect(200);

    expect(response.body.data.user).toEqual({
      ...manager.user,
      permissions: { ...ALL_PERMISSIONS, stock: false, reports: false },
    });
    const stored = await User.findById(manager.user.id).lean();
    expect(stored.deniedPermissions).toEqual(['stock', 'reports']);
  });

  it('rejects a missing, unknown or non-boolean key with 400', async () => {
    const admin = await loginAs('super_admin');
    const manager = await loginAs('manager');

    for (const permissions of [
      undefined,
      // JSON drops undefined values, so this omits the key.
      { ...ALL_PERMISSIONS, catalog: undefined },
      { ...ALL_PERMISSIONS, discounts: true },
      { ...ALL_PERMISSIONS, catalog: 'yes' },
    ]) {
      const response = await setPermissions(admin.accessToken, manager.user.id, permissions);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it.each(['cashier', 'super_admin'])('refuses a %s target with 409', async (role) => {
    const admin = await loginAs('super_admin', 'owner@example.com');
    const target = await loginAs(role);

    const response = await setPermissions(admin.accessToken, target.user.id, ALL_PERMISSIONS)
      .expect(409);

    expect(response.body.error.code).toBe('NOT_A_MANAGER');
  });

  it.each(['manager', 'cashier'])('rejects a %s caller with 403', async (role) => {
    const caller = await loginAs(role, `caller.${role}@example.com`);
    const manager = await loginAs('manager');

    const response = await setPermissions(caller.accessToken, manager.user.id, {
      ...ALL_PERMISSIONS,
      sell: false,
    }).expect(403);

    expect(response.body.error.code).toBe('FORBIDDEN');
    expect(await permissionsOf(manager.accessToken)).toEqual(ALL_PERMISSIONS);
  });

  it('returns 404 for an unknown user and 400 for an invalid id', async () => {
    const admin = await loginAs('super_admin');

    const missing = await setPermissions(admin.accessToken, FAKE_ID, ALL_PERMISSIONS).expect(404);
    expect(missing.body.error.code).toBe('USER_NOT_FOUND');
    await setPermissions(admin.accessToken, 'not-an-id', ALL_PERMISSIONS).expect(400);
  });

  it('starts a cashier promoted to manager with every permission ON', async () => {
    const admin = await loginAs('super_admin');
    const manager = await loginAs('manager');
    const changeRole = (role) =>
      authed('patch', `/api/admin/users/${manager.user.id}/role`, admin.accessToken)
        .send({ role })
        .expect(200);
    await setPermissions(admin.accessToken, manager.user.id, { ...ALL_PERMISSIONS, sell: false })
      .expect(200);

    expect((await changeRole('cashier')).body.data.user.permissions).toEqual(CASHIER_PERMISSIONS);
    expect((await changeRole('manager')).body.data.user.permissions).toEqual(ALL_PERMISSIONS);
  });
});
