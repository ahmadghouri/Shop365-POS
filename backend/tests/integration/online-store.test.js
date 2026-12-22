const http = require('node:http');
const net = require('node:net');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { AuditLog } = require('../../src/models/AuditLog');
const { OnlineConnection } = require('../../src/models/OnlineConnection');
const { pullOrders } = require('../../src/services/online-order.service');
const { createFakeShop365 } = require('../../scripts/fake-shop365');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');

useTestDatabase();

const app = createApp();

const OTHER_KEY = 's365pos_OtherKey_ZYXWVUTSRQPONMLKJIHGFEDCBA9876543210';

const NOT_CONNECTED = Object.freeze({
  status: 'not_connected',
  url: '',
  hasKey: false,
  keyHint: '',
  business: null,
  connectedAt: null,
  lastCheck: null,
  lastOrderPull: null,
  lastStockPush: null,
  moneyAccounts: { cash_on_delivery: null, jazzcash: null, meezan_bank: null },
});

let fake;
let shopUrl;

beforeAll(async () => {
  fake = createFakeShop365();
  shopUrl = await fake.listen();
});

afterAll(() => fake.close());

beforeEach(() => {
  Object.assign(fake.state, { connection: 'allowed', businessStatus: 'active', requests: [] });
});

const loginAs = (role) => createUserAndLogin(app, { role, email: `${role}@example.com` });

const call = (method, path, token) =>
  request(app)[method](`/api/online-store${path}`).set('Authorization', `Bearer ${token}`);

const connect = (token, body = { url: shopUrl, key: fake.key }) =>
  call('put', '', token).send(body);

/** A local port nothing listens on. */
async function closedPort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

describe('access', () => {
  it('needs a signed-in user', async () => {
    await request(app).get('/api/online-store').expect(401);
  });

  it.each(['manager', 'cashier'])('is closed to the %s', async (role) => {
    const { accessToken } = await loginAs(role);

    await call('get', '', accessToken).expect(403);
    await connect(accessToken).expect(403);
    await call('post', '/check', accessToken).expect(403);
    await call('delete', '', accessToken).expect(403);
    expect(await OnlineConnection.countDocuments()).toBe(0);
  });
});

describe('ONLINE_STORE_ENABLED off', () => {
  it('has no online store, link or order API at all', async () => {
    const { accessToken } = await loginAs('super_admin');
    const closed = createApp({ onlineStoreEnabled: false });
    const get = (path) =>
      request(closed).get(path).set('Authorization', `Bearer ${accessToken}`).expect(404);

    await get('/api/online-store');
    await get('/api/online-links/shop365-products');
    await get('/api/online-orders');
  });
});

describe('GET /api/online-store', () => {
  it('is not connected before anything is saved', async () => {
    const { accessToken } = await loginAs('super_admin');

    const response = await call('get', '', accessToken).expect(200);

    expect(response.body.data.connection).toEqual(NOT_CONNECTED);
  });
});

describe('PUT /api/online-store', () => {
  it('saves the key encrypted, checks it with Shop365 and never returns it', async () => {
    const { accessToken } = await loginAs('super_admin');

    const response = await connect(accessToken, { url: `${shopUrl}/`, key: fake.key }).expect(200);

    const { connection } = response.body.data;
    expect(connection).toEqual({
      status: 'connected',
      url: shopUrl,
      hasKey: true,
      keyHint: 's365pos_FakeShop',
      business: { id: fake.business.id, name: 'Madina Super Store', status: 'active' },
      connectedAt: expect.any(String),
      lastCheck: { at: expect.any(String), ok: true, code: null, message: null },
      lastOrderPull: null,
      lastStockPush: null,
      moneyAccounts: { cash_on_delivery: null, jazzcash: null, meezan_bank: null },
    });
    expect(JSON.stringify(response.body)).not.toContain(fake.key);
    expect(fake.state.requests).toEqual([{ method: 'GET', path: '/api/pos/v1/me', key: fake.key }]);

    const stored = await OnlineConnection.findOne().select('+encryptedKey').lean();
    expect(stored.encryptedKey).toMatch(/^v1\./);
    expect(stored.encryptedKey).not.toContain(fake.key.slice(17));
  });

  it('keeps the saved key when only the address is sent', async () => {
    const { accessToken } = await loginAs('super_admin');
    await connect(accessToken).expect(200);
    const first = await OnlineConnection.findOne().select('+encryptedKey').lean();

    const response = await connect(accessToken, { url: shopUrl }).expect(200);

    expect(response.body.data.connection.status).toBe('connected');
    expect(response.body.data.connection.connectedAt).toBe(first.connectedAt.toISOString());
    const after = await OnlineConnection.findOne().select('+encryptedKey').lean();
    expect(after.encryptedKey).toBe(first.encryptedKey);
  });

  it('needs a key the first time', async () => {
    const { accessToken } = await loginAs('super_admin');

    const response = await connect(accessToken, { url: shopUrl }).expect(400);

    expect(response.body.error.code).toBe('KEY_REQUIRED');
    expect(response.body.error.details).toEqual([{ field: 'key', message: 'Enter the Shop365 key' }]);
  });

  it.each([
    ['a key in the wrong format', { key: 'abc123' }, 'key'],
    ['a key with a missing secret part', { key: 's365pos_FakeShop_short' }, 'key'],
    ['an address that is not a web address', { url: 'shop365' }, 'url'],
    ['an ftp address', { url: 'ftp://shop365.pk' }, 'url'],
    ['an address with a password', { url: 'https://me:pw@shop365.pk' }, 'url'],
    ['an address with a query', { url: 'https://shop365.pk/?a=1' }, 'url'],
    ['an unknown field', { extra: true }, ''],
  ])('rejects %s', async (_, change, field) => {
    const { accessToken } = await loginAs('super_admin');

    const response = await connect(accessToken, { url: shopUrl, key: fake.key, ...change }).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details[0].field).toBe(field);
    expect(fake.state.requests).toHaveLength(0);
  });

  it('saves a key Shop365 rejects, and says why', async () => {
    const { accessToken } = await loginAs('super_admin');

    const response = await connect(accessToken, { url: shopUrl, key: OTHER_KEY }).expect(200);

    expect(response.body.data.connection).toMatchObject({
      status: 'error',
      hasKey: true,
      keyHint: 's365pos_OtherKey',
      business: null,
      connectedAt: null,
      lastCheck: {
        ok: false,
        code: 'POS_KEY_INVALID',
        message: 'Shop365 did not accept this key. Make a new key on your Shop365 dashboard, under POS Connection.',
      },
    });
  });

  it.each([
    ['with POS switched off by the admin', { connection: 'paused' }, 'POS_CONNECTION_PAUSED'],
    ['whose key was replaced or disconnected', { connection: 'revoked' }, 'POS_KEY_INVALID'],
    ['of a business switched off', { businessStatus: 'inactive' }, 'BUSINESS_INACTIVE'],
  ])('reports a connection %s', async (_, state, code) => {
    const { accessToken } = await loginAs('super_admin');
    Object.assign(fake.state, state);

    const response = await connect(accessToken).expect(200);

    expect(response.body.data.connection.status).toBe('error');
    expect(response.body.data.connection.lastCheck.code).toBe(code);
  });

  it('reports an address where nothing answers', async () => {
    const { accessToken } = await loginAs('super_admin');
    const url = `http://127.0.0.1:${await closedPort()}`;

    const response = await connect(accessToken, { url, key: fake.key }).expect(200);

    expect(response.body.data.connection.lastCheck).toMatchObject({
      ok: false,
      code: 'SHOP365_UNREACHABLE',
    });
  });

  it('reports an address without the Shop365 POS API', async () => {
    const { accessToken } = await loginAs('super_admin');

    const response = await connect(accessToken, { url: `${shopUrl}/elsewhere`, key: fake.key })
      .expect(200);

    expect(response.body.data.connection.lastCheck.code).toBe('SHOP365_NOT_FOUND');
    expect(fake.state.requests[0].path).toBe('/elsewhere/api/pos/v1/me');
  });

  it('reports an address that does not answer like Shop365', async () => {
    const { accessToken } = await loginAs('super_admin');
    const other = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html>Welcome</html>');
    });
    await new Promise((resolve) => other.listen(0, '127.0.0.1', resolve));

    try {
      const url = `http://127.0.0.1:${other.address().port}`;
      const response = await connect(accessToken, { url, key: fake.key }).expect(200);

      expect(response.body.data.connection.lastCheck.code).toBe('SHOP365_BAD_RESPONSE');
    } finally {
      await new Promise((resolve) => other.close(resolve));
    }
  });

  it('starts over with a new key and records who changed it', async () => {
    const { accessToken, user } = await loginAs('super_admin');
    await connect(accessToken, { url: shopUrl, key: OTHER_KEY }).expect(200);

    await connect(accessToken).expect(200);

    const entries = await AuditLog.find({ action: 'online_store.connect' })
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    expect(entries.map((entry) => entry.changes)).toEqual([
      [
        { field: 'url', from: '', to: shopUrl },
        { field: 'keyHint', from: '', to: 's365pos_OtherKey' },
      ],
      [{ field: 'keyHint', from: 's365pos_OtherKey', to: 's365pos_FakeShop' }],
    ]);
    expect(String(entries[0].actor)).toBe(user.id);
    expect(JSON.stringify(entries)).not.toContain(fake.key);
  });

  it('cannot read a key sealed with another secret', async () => {
    const { accessToken } = await loginAs('super_admin');
    await connect(accessToken).expect(200);
    await OnlineConnection.updateOne({}, { $set: { encryptedKey: 'v1.AAAA.BBBB.CCCC' } });

    const response = await call('post', '/check', accessToken).expect(200);

    expect(response.body.data.connection.lastCheck).toMatchObject({
      ok: false,
      code: 'KEY_UNREADABLE',
      message: 'The saved key can no longer be read. Enter the Shop365 key again.',
    });
    expect(fake.state.requests).toHaveLength(1);
  });
});

describe('POST /api/online-store/check', () => {
  it('needs a saved key', async () => {
    const { accessToken } = await loginAs('super_admin');

    const response = await call('post', '/check', accessToken).expect(409);

    expect(response.body.error.code).toBe('NOT_CONNECTED');
  });

  it('sees the admin pause and resume the connection', async () => {
    const { accessToken } = await loginAs('super_admin');
    await connect(accessToken).expect(200);

    fake.state.connection = 'paused';
    const paused = await call('post', '/check', accessToken).expect(200);
    fake.state.connection = 'allowed';
    const resumed = await call('post', '/check', accessToken).expect(200);

    expect(paused.body.data.connection).toMatchObject({
      status: 'error',
      business: { name: 'Madina Super Store' },
      lastCheck: { code: 'POS_CONNECTION_PAUSED' },
    });
    expect(resumed.body.data.connection.status).toBe('connected');
  });

  it('shows an error when the order pull after the check fails, until one works', async () => {
    const { accessToken } = await loginAs('super_admin');
    await connect(accessToken).expect(200);

    fake.state.connection = 'paused';
    await pullOrders();
    const failing = await call('get', '', accessToken).expect(200);
    fake.state.connection = 'allowed';
    await pullOrders();
    const working = await call('get', '', accessToken).expect(200);

    expect(failing.body.data.connection).toMatchObject({
      status: 'error',
      lastCheck: { ok: true },
      lastOrderPull: { ok: false, code: 'POS_CONNECTION_PAUSED', message: expect.any(String) },
    });
    expect(working.body.data.connection).toMatchObject({
      status: 'connected',
      lastOrderPull: { ok: true },
    });
  });
});

describe('DELETE /api/online-store', () => {
  it('forgets the key but keeps the address', async () => {
    const { accessToken } = await loginAs('super_admin');
    await connect(accessToken).expect(200);

    const response = await call('delete', '', accessToken).expect(200);

    expect(response.body.data.connection).toEqual({ ...NOT_CONNECTED, url: shopUrl });
    const stored = await OnlineConnection.findOne().select('+encryptedKey').lean();
    expect(stored.encryptedKey).toBeNull();
    const entry = await AuditLog.findOne({ action: 'online_store.disconnect' }).lean();
    expect(entry.changes).toEqual([{ field: 'keyHint', from: 's365pos_FakeShop', to: '' }]);
  });

  it('does nothing when not connected', async () => {
    const { accessToken } = await loginAs('super_admin');

    const response = await call('delete', '', accessToken).expect(200);

    expect(response.body.data.connection).toEqual(NOT_CONNECTED);
    expect(await AuditLog.countDocuments()).toBe(0);
  });
});
