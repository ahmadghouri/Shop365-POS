const request = require('supertest');
const { createApp } = require('../../src/app');
const { User } = require('../../src/models/User');
const { Session } = require('../../src/models/Session');
const { useTestDatabase } = require('../helpers/db');
const { VALID_USER, CASHIER_PERMISSIONS, createUserAndLogin } = require('../helpers/auth');

useTestDatabase();

const app = createApp();

const NEW_STAFF = Object.freeze({
  name: 'New Cashier',
  email: 'new.cashier@example.com',
  password: 'Cashier12345',
  role: 'cashier',
});

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const login = (credentials) => request(app).post('/api/auth/login').send(credentials);

const refresh = (cookie) => request(app).post('/api/auth/refresh').set('Cookie', cookie);

/** Inserts a deactivated cashier (without sessions) directly into the database. */
const createInactiveUser = () =>
  User.create({
    name: NEW_STAFF.name,
    email: NEW_STAFF.email,
    passwordHash: 'not-a-real-hash',
    isActive: false,
  });

function createSuperAdmin(overrides = {}) {
  return createUserAndLogin(app, {
    role: 'super_admin',
    name: 'Admin',
    email: 'admin@example.com',
    ...overrides,
  });
}

describe('admin access control', () => {
  it('rejects requests without a token', async () => {
    await request(app).get('/api/admin/stats').expect(401);
  });

  it.each(['manager', 'cashier'])('rejects the %s role with 403', async (role) => {
    const { accessToken } = await createUserAndLogin(app, { role });

    const list = await authed('get', '/api/admin/users', accessToken).expect(403);
    expect(list.body.error.code).toBe('FORBIDDEN');

    await authed('post', '/api/admin/users', accessToken).send(NEW_STAFF).expect(403);
    expect(await User.countDocuments({ email: NEW_STAFF.email })).toBe(0);
  });
});

describe('GET /api/admin/stats', () => {
  it('returns user counts per role and status, and active sessions', async () => {
    const admin = await createSuperAdmin();
    await createUserAndLogin(app, { role: 'manager', email: 'manager@example.com' });
    await createUserAndLogin(app, { role: 'cashier', email: 'cashier@example.com' });
    await createInactiveUser();

    const response = await authed('get', '/api/admin/stats', admin.accessToken).expect(200);

    expect(response.body.data.stats).toEqual({
      totalUsers: 4,
      activeUsers: 3,
      byRole: { super_admin: 1, manager: 1, cashier: 2 },
      newUsersLast7Days: 4,
      activeSessions: 3,
    });
  });
});

describe('GET /api/admin/users', () => {
  it('lists users with session counts and without password hashes', async () => {
    const admin = await createSuperAdmin();
    await createUserAndLogin(app);

    const response = await authed('get', '/api/admin/users', admin.accessToken).expect(200);
    const { users, pagination } = response.body.data;

    expect(pagination).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });
    expect(users).toHaveLength(2);
    expect(users[0]).toEqual({
      id: expect.any(String),
      name: VALID_USER.name,
      email: VALID_USER.email,
      role: 'cashier',
      isActive: true,
      permissions: CASHIER_PERMISSIONS,
      avatarVersion: null,
      shortcuts: {},
      createdAt: expect.any(String),
      activeSessions: 1,
    });
    expect(JSON.stringify(users)).not.toMatch(/passwordHash|\$2[aby]\$/);
  });

  it('searches by name or email and treats the term as plain text', async () => {
    const admin = await createSuperAdmin();
    await createUserAndLogin(app, { name: 'Sara Khan', email: 'sara@example.com' });
    await createUserAndLogin(app, { name: 'Bilal', email: 'bilal@example.com' });

    const byName = await authed('get', '/api/admin/users?search=sara', admin.accessToken);
    expect(byName.body.data.users.map((u) => u.email)).toEqual(['sara@example.com']);

    const regexLike = await authed('get', '/api/admin/users?search=.*', admin.accessToken);
    expect(regexLike.body.data.users).toEqual([]);
  });

  it('filters by role and paginates', async () => {
    const admin = await createSuperAdmin();
    await createUserAndLogin(app, { email: 'a@example.com' });
    await createUserAndLogin(app, { role: 'manager', email: 'b@example.com' });

    const managers = await authed('get', '/api/admin/users?role=manager', admin.accessToken);
    expect(managers.body.data.users.map((u) => u.email)).toEqual(['b@example.com']);

    const page2 = await authed('get', '/api/admin/users?limit=2&page=2', admin.accessToken);
    expect(page2.body.data.users).toHaveLength(1);
    expect(page2.body.data.pagination).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
  });

  it('filters by active status', async () => {
    const admin = await createSuperAdmin();
    await createInactiveUser();

    const inactive = await authed('get', '/api/admin/users?status=inactive', admin.accessToken);
    expect(inactive.body.data.users.map((u) => u.email)).toEqual([NEW_STAFF.email]);

    const active = await authed('get', '/api/admin/users?status=active', admin.accessToken);
    expect(active.body.data.users.map((u) => u.email)).toEqual(['admin@example.com']);
  });

  it('validates query parameters', async () => {
    const admin = await createSuperAdmin();

    for (const query of [
      'limit=0',
      'limit=500',
      'page=abc',
      'role=admin',
      'status=deleted',
      'unknown=1',
    ]) {
      const response = await authed('get', `/api/admin/users?${query}`, admin.accessToken);
      expect(response.status).toBe(400);
    }
  });
});

describe('POST /api/admin/users', () => {
  const createStaff = (token, body) => authed('post', '/api/admin/users', token).send(body);

  it('creates a staff account that can sign in', async () => {
    const admin = await createSuperAdmin();

    const response = await createStaff(admin.accessToken, {
      ...NEW_STAFF,
      email: '  New.Cashier@Example.COM ',
    }).expect(201);

    expect(response.body.data.user).toEqual({
      id: expect.any(String),
      name: NEW_STAFF.name,
      email: NEW_STAFF.email,
      role: 'cashier',
      isActive: true,
      permissions: CASHIER_PERMISSIONS,
      avatarVersion: null,
      shortcuts: {},
      createdAt: expect.any(String),
    });

    const stored = await User.findOne({ email: NEW_STAFF.email }).select('+passwordHash');
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$/);

    const signIn = await login({ email: NEW_STAFF.email, password: NEW_STAFF.password }).expect(200);
    expect(signIn.body.data.user.role).toBe('cashier');
  });

  it('rejects a duplicate email with 409', async () => {
    const admin = await createSuperAdmin();

    const response = await createStaff(admin.accessToken, {
      ...NEW_STAFF,
      email: 'ADMIN@example.com',
    }).expect(409);

    expect(response.body.error.code).toBe('EMAIL_TAKEN');
  });

  it.each([
    ['missing name', { name: '' }, 'name'],
    ['invalid email', { email: 'not-an-email' }, 'email'],
    ['short password', { password: 'abc1' }, 'password'],
    ['password without number', { password: 'onlyletters' }, 'password'],
    ['password over 72 bytes', { password: `${'a'.repeat(72)}1` }, 'password'],
    ['unknown role', { role: 'admin' }, 'role'],
    ['unknown field', { isActive: false }, ''],
  ])('rejects %s with field details', async (_label, change, field) => {
    const admin = await createSuperAdmin();

    const response = await createStaff(admin.accessToken, { ...NEW_STAFF, ...change }).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
    expect(await User.countDocuments({ email: NEW_STAFF.email })).toBe(0);
  });
});

describe('PATCH /api/admin/users/:userId', () => {
  const updateUser = (token, userId, body) =>
    authed('patch', `/api/admin/users/${userId}`, token).send(body);

  it('renames a user', async () => {
    const admin = await createSuperAdmin();
    const target = await createUserAndLogin(app);

    const response = await updateUser(admin.accessToken, target.user.id, {
      name: '  Renamed  ',
    }).expect(200);

    expect(response.body.data.user).toMatchObject({ name: 'Renamed', isActive: true });
    await authed('get', '/api/auth/me', target.accessToken).expect(200);
  });

  it('deactivates a user, signs them out everywhere, and blocks sign-in', async () => {
    const admin = await createSuperAdmin();
    const target = await createUserAndLogin(app);

    const response = await updateUser(admin.accessToken, target.user.id, {
      isActive: false,
    }).expect(200);

    expect(response.body.data.user.isActive).toBe(false);
    await authed('get', '/api/auth/me', target.accessToken).expect(401);
    await refresh(target.refreshCookie).expect(401);
    const session = await Session.findOne({ user: target.user.id });
    expect(session.revokedReason).toBe('user_disabled');

    const signIn = await login(target.credentials).expect(403);
    expect(signIn.body.error.code).toBe('ACCOUNT_DISABLED');
  });

  it('reactivates a user so they can sign in again', async () => {
    const admin = await createSuperAdmin();
    const target = await createUserAndLogin(app);
    await updateUser(admin.accessToken, target.user.id, { isActive: false }).expect(200);

    await updateUser(admin.accessToken, target.user.id, { isActive: true }).expect(200);

    await login(target.credentials).expect(200);
  });

  it('blocks super_admins from deactivating themselves', async () => {
    const admin = await createSuperAdmin();

    const response = await updateUser(admin.accessToken, admin.user.id, {
      isActive: false,
    }).expect(400);

    expect(response.body.error.code).toBe('CANNOT_DEACTIVATE_SELF');
    await authed('get', '/api/auth/me', admin.accessToken).expect(200);
  });

  it('returns 404 for unknown users and 400 for bad input', async () => {
    const admin = await createSuperAdmin();
    const target = await createUserAndLogin(app);

    const missing = await updateUser(admin.accessToken, 'aaaaaaaaaaaaaaaaaaaaaaaa', {
      name: 'X',
    }).expect(404);
    expect(missing.body.error.code).toBe('USER_NOT_FOUND');

    for (const body of [{}, { name: ' ' }, { isActive: 'no' }, { role: 'manager' }]) {
      await updateUser(admin.accessToken, target.user.id, body).expect(400);
    }
    await updateUser(admin.accessToken, 'not-an-id', { name: 'X' }).expect(400);
  });
});

describe('PUT /api/admin/users/:userId/password', () => {
  const setPassword = (token, userId, password) =>
    authed('put', `/api/admin/users/${userId}/password`, token).send({ password });

  it('sets a new password and signs the user out everywhere', async () => {
    const admin = await createSuperAdmin();
    const target = await createUserAndLogin(app);

    await setPassword(admin.accessToken, target.user.id, 'BrandNew123').expect(204);

    await authed('get', '/api/auth/me', target.accessToken).expect(401);
    const session = await Session.findOne({ user: target.user.id });
    expect(session.revokedReason).toBe('password_set_by_admin');
    const stored = await User.findById(target.user.id);
    expect(stored.passwordChangedAt).toEqual(expect.any(Date));

    await login(target.credentials).expect(401);
    await login({ email: target.credentials.email, password: 'BrandNew123' }).expect(200);
  });

  it('enforces the password policy and returns 404 for unknown users', async () => {
    const admin = await createSuperAdmin();
    const target = await createUserAndLogin(app);

    const weak = await setPassword(admin.accessToken, target.user.id, 'short').expect(400);
    expect(weak.body.error.code).toBe('VALIDATION_ERROR');

    await setPassword(admin.accessToken, 'aaaaaaaaaaaaaaaaaaaaaaaa', 'BrandNew123').expect(404);
  });
});

describe('PATCH /api/admin/users/:userId/role', () => {
  const changeRole = (token, userId, role) =>
    authed('patch', `/api/admin/users/${userId}/role`, token).send({ role });

  it('changes the role and signs the user out so the new role applies', async () => {
    const admin = await createSuperAdmin();
    const target = await createUserAndLogin(app);

    const response = await changeRole(admin.accessToken, target.user.id, 'manager').expect(200);

    expect(response.body.data.user.role).toBe('manager');
    await authed('get', '/api/auth/me', target.accessToken).expect(401);

    const revoked = await Session.findOne({ user: target.user.id });
    expect(revoked.revokedReason).toBe('role_changed');
  });

  it('demoted super_admins lose access immediately', async () => {
    const admin = await createSuperAdmin();
    const other = await createSuperAdmin({ email: 'second.admin@example.com' });

    await changeRole(admin.accessToken, other.user.id, 'manager').expect(200);

    await authed('get', '/api/admin/stats', other.accessToken).expect(401);
  });

  it('does not revoke sessions when the role is unchanged', async () => {
    const admin = await createSuperAdmin();
    const target = await createUserAndLogin(app);

    await changeRole(admin.accessToken, target.user.id, 'cashier').expect(200);

    await authed('get', '/api/auth/me', target.accessToken).expect(200);
  });

  it('blocks super_admins from changing their own role', async () => {
    const admin = await createSuperAdmin();

    const response = await changeRole(admin.accessToken, admin.user.id, 'cashier').expect(400);

    expect(response.body.error.code).toBe('CANNOT_CHANGE_OWN_ROLE');
  });

  it('returns 404 for unknown users and 400 for bad input', async () => {
    const admin = await createSuperAdmin();

    await changeRole(admin.accessToken, 'aaaaaaaaaaaaaaaaaaaaaaaa', 'manager').expect(404);
    await changeRole(admin.accessToken, 'not-an-id', 'manager').expect(400);
    await changeRole(admin.accessToken, admin.user.id, 'admin').expect(400);
  });
});

describe('DELETE /api/admin/users/:userId/sessions', () => {
  const revokeAll = (token, userId) => authed('delete', `/api/admin/users/${userId}/sessions`, token);

  it('signs a user out on every device', async () => {
    const admin = await createSuperAdmin();
    const target = await createUserAndLogin(app);

    await revokeAll(admin.accessToken, target.user.id).expect(204);

    await authed('get', '/api/auth/me', target.accessToken).expect(401);
    await refresh(target.refreshCookie).expect(401);
  });

  it('blocks super_admins from revoking their own sessions here', async () => {
    const admin = await createSuperAdmin();

    await revokeAll(admin.accessToken, admin.user.id).expect(400);
  });

  it('returns 404 for unknown users', async () => {
    const admin = await createSuperAdmin();

    await revokeAll(admin.accessToken, 'aaaaaaaaaaaaaaaaaaaaaaaa').expect(404);
  });
});
