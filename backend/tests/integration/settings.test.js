const request = require('supertest');
const { createApp } = require('../../src/app');
const { Settings } = require('../../src/models/Settings');
const settingsService = require('../../src/services/settings.service');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');

useTestDatabase();

const app = createApp();

const DEFAULT_SETTINGS = Object.freeze({
  shopName: 'My Grocery',
  address: '',
  phone: '',
  currencyLabel: 'Rs',
  timezone: 'Asia/Karachi',
  receiptFooter: 'Thank you for shopping!',
  maxCashierDiscountPercent: 0,
});

const CHANGES = Object.freeze({
  shopName: 'Corner Mart',
  address: '12 Main Boulevard, Lahore',
  phone: '+92 300 1234567',
  currencyLabel: 'PKR',
  timezone: 'Asia/Dubai',
  receiptFooter: 'See you again!',
  maxCashierDiscountPercent: 5,
});

const authed = (method, token) =>
  request(app)[method]('/api/settings').set('Authorization', `Bearer ${token}`);

const loginAs = (role) => createUserAndLogin(app, { role, email: `${role}@example.com` });

describe('GET /api/settings', () => {
  it('rejects requests without a token', async () => {
    const response = await request(app).get('/api/settings').expect(401);
    expect(response.body.error.code).toBe('AUTH_REQUIRED');
  });

  it.each(['super_admin', 'manager', 'cashier'])(
    'returns the defaults on the first read for the %s role',
    async (role) => {
      const { accessToken } = await loginAs(role);

      const response = await authed('get', accessToken).expect(200);

      expect(response.body.data.settings).toEqual({
        ...DEFAULT_SETTINGS,
        updatedAt: expect.any(String),
      });
      expect(await Settings.countDocuments()).toBe(1);
    },
  );

  it('does not write on later reads', async () => {
    const { accessToken } = await loginAs('cashier');

    const first = await authed('get', accessToken).expect(200);
    const second = await authed('get', accessToken).expect(200);

    expect(second.body.data.settings.updatedAt).toBe(first.body.data.settings.updatedAt);
  });

  it('creates exactly one document when first reads run concurrently', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => settingsService.getSettings()));

    results.forEach((settings) => expect(settings).toMatchObject(DEFAULT_SETTINGS));
    expect(await Settings.countDocuments()).toBe(1);
  });
});

describe('PATCH /api/settings', () => {
  it('rejects requests without a token', async () => {
    await request(app).patch('/api/settings').send({ shopName: 'Hacked' }).expect(401);
    expect(await Settings.countDocuments()).toBe(0);
  });

  it.each(['manager', 'cashier'])('rejects the %s role with 403', async (role) => {
    const { accessToken } = await loginAs(role);

    const response = await authed('patch', accessToken).send({ shopName: 'Hacked' }).expect(403);

    expect(response.body.error.code).toBe('FORBIDDEN');
    expect(await Settings.countDocuments()).toBe(0);
  });

  it('updates every field and persists the change for all roles', async () => {
    const admin = await loginAs('super_admin');

    const response = await authed('patch', admin.accessToken).send(CHANGES).expect(200);
    expect(response.body.data.settings).toEqual({ ...CHANGES, updatedAt: expect.any(String) });

    const cashier = await loginAs('cashier');
    const read = await authed('get', cashier.accessToken).expect(200);
    expect(read.body.data.settings).toEqual(response.body.data.settings);
    expect(await Settings.countDocuments()).toBe(1);
  });

  it('changes only the given fields and moves updatedAt', async () => {
    const { accessToken } = await loginAs('super_admin');
    const longAgo = new Date('2020-01-01T00:00:00.000Z');
    await settingsService.getSettings();
    await Settings.updateOne({}, { $set: { updatedAt: longAgo } }, { timestamps: false });

    const response = await authed('patch', accessToken)
      .send({ maxCashierDiscountPercent: 10 })
      .expect(200);

    const { settings } = response.body.data;
    expect(settings).toEqual({
      ...DEFAULT_SETTINGS,
      maxCashierDiscountPercent: 10,
      updatedAt: expect.any(String),
    });
    expect(new Date(settings.updatedAt).getTime()).toBeGreaterThan(longAgo.getTime());
  });

  it('trims text, clears optional text, and stores the canonical time zone name', async () => {
    const { accessToken } = await loginAs('super_admin');
    await authed('patch', accessToken).send({ address: 'Old address' }).expect(200);

    const response = await authed('patch', accessToken)
      .send({ shopName: '  Corner Mart  ', address: '', timezone: ' asia/karachi ' })
      .expect(200);

    expect(response.body.data.settings).toMatchObject({
      shopName: 'Corner Mart',
      address: '',
      timezone: 'Asia/Karachi',
    });
  });

  it.each([
    ['an empty body', {}, ''],
    ['an unknown field', { role: 'super_admin' }, ''],
    ['an empty shop name', { shopName: '   ' }, 'shopName'],
    ['a too long shop name', { shopName: 'a'.repeat(81) }, 'shopName'],
    ['a too long address', { address: 'a'.repeat(201) }, 'address'],
    ['a too long phone', { phone: '1'.repeat(31) }, 'phone'],
    ['an empty currency label', { currencyLabel: '' }, 'currencyLabel'],
    ['a too long currency label', { currencyLabel: 'RUPEES123' }, 'currencyLabel'],
    ['an unknown time zone', { timezone: 'Mars/Olympus' }, 'timezone'],
    ['a non-text time zone', { timezone: 5 }, 'timezone'],
    ['a too long receipt footer', { receiptFooter: 'a'.repeat(201) }, 'receiptFooter'],
    ['a negative discount limit', { maxCashierDiscountPercent: -1 }, 'maxCashierDiscountPercent'],
    ['a discount limit over 100', { maxCashierDiscountPercent: 101 }, 'maxCashierDiscountPercent'],
    ['a fractional discount limit', { maxCashierDiscountPercent: 2.5 }, 'maxCashierDiscountPercent'],
    ['a text discount limit', { maxCashierDiscountPercent: '5' }, 'maxCashierDiscountPercent'],
  ])('rejects %s', async (_label, body, field) => {
    const { accessToken } = await loginAs('super_admin');

    const response = await authed('patch', accessToken).send(body).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
    expect(await Settings.countDocuments()).toBe(0);
  });
});
