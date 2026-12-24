const request = require('supertest');
const { createApp } = require('../../src/app');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const {
  VALID_USER,
  CASHIER_PERMISSIONS,
  getRefreshCookie,
  createUserAndLogin,
} = require('../helpers/auth');

useTestDatabase();

const app = createApp();

const CREDENTIALS = Object.freeze({ email: VALID_USER.email, password: VALID_USER.password });

const login = (overrides = {}) =>
  request(app).post('/api/auth/login').send({ ...CREDENTIALS, ...overrides });

describe('public registration', () => {
  it('does not exist: staff accounts are created by a super_admin', async () => {
    const response = await request(app).post('/api/auth/register').send(VALID_USER).expect(404);

    expect(response.body.error.code).toBe('ROUTE_NOT_FOUND');
    expect(await User.countDocuments()).toBe(0);
  });
});

describe('POST /api/auth/login', () => {
  it('returns the user, an access token, and a secure refresh cookie', async () => {
    await createUserAndLogin(app);
    const response = await login().expect(200);

    expect(response.body.data.user).toEqual({
      id: expect.any(String),
      name: VALID_USER.name,
      email: VALID_USER.email,
      role: 'cashier',
      isActive: true,
      permissions: CASHIER_PERMISSIONS,
      avatarVersion: null,
      shortcuts: {},
      createdAt: expect.any(String),
    });
    expect(response.body.data.accessToken).toEqual(expect.any(String));
    expect(response.body.data.expiresIn).toBe(900);

    const setCookie = response.headers['set-cookie'].join(';');
    expect(getRefreshCookie(response)).toBeTruthy();
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);
    expect(setCookie).toMatch(/Path=\/api\/auth/);
  });

  it('normalizes the email before looking it up', async () => {
    await createUserAndLogin(app);

    await login({ email: '  Test.User@Example.COM ' }).expect(200);
  });

  it('returns the same generic error for wrong password and unknown email', async () => {
    await createUserAndLogin(app);

    const wrongPassword = await login({ password: 'WrongPassword1' }).expect(401);
    const unknownEmail = await login({ email: 'nobody@example.com' }).expect(401);

    expect(wrongPassword.body.error).toEqual(unknownEmail.body.error);
    expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('rejects a deactivated account with 403, but only after a correct password', async () => {
    const { user } = await createUserAndLogin(app);
    await User.updateOne({ _id: user.id }, { $set: { isActive: false } });

    const disabled = await login().expect(403);
    expect(disabled.body.error.code).toBe('ACCOUNT_DISABLED');
    expect(getRefreshCookie(disabled)).toBeNull();

    const wrongPassword = await login({ password: 'WrongPassword1' }).expect(401);
    expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('never returns the password hash', async () => {
    await createUserAndLogin(app);
    const response = await login();

    expect(JSON.stringify(response.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
  });

  it('rejects non-string values (NoSQL injection attempt)', async () => {
    const response = await login({ email: { $gt: '' }, password: 'x' }).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('rate limiting', () => {
  it('returns 429 after too many auth attempts', async () => {
    const limitedApp = createApp({ rateLimit: { apiMax: 1000, authMax: 2, refreshMax: 1000 } });
    const attempt = () =>
      request(limitedApp).post('/api/auth/login').send({ email: 'a@example.com', password: 'x' });

    await attempt().expect(401);
    await attempt().expect(401);
    const response = await attempt().expect(429);

    expect(response.body.error.code).toBe('RATE_LIMITED');
  });

  it('keeps sign-in and refresh working when the general API limit is used up', async () => {
    const limitedApp = createApp({ rateLimit: { apiMax: 2, authMax: 1000, refreshMax: 1000 } });
    await createUserAndLogin(app);

    await request(limitedApp).get('/api/products').expect(401);
    await request(limitedApp).get('/api/products').expect(401);
    const limited = await request(limitedApp).get('/api/products').expect(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');

    const login = await request(limitedApp).post('/api/auth/login').send(CREDENTIALS).expect(200);
    const cookie = login.headers['set-cookie'];
    await request(limitedApp)
      .post('/api/auth/refresh')
      .set('Cookie', cookie)
      .set('Origin', 'http://localhost:5173')
      .expect(200);
  });

  it('does not count successful sign-ins', async () => {
    const limitedApp = createApp({ rateLimit: { apiMax: 1000, authMax: 2, refreshMax: 1000 } });
    await createUserAndLogin(app);

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await request(limitedApp).post('/api/auth/login').send(CREDENTIALS).expect(200);
    }
  });
});
