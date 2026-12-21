const request = require('supertest');
const { createApp } = require('../../src/app');
const { MoneyAccount } = require('../../src/models/MoneyAccount');
const { Settings } = require('../../src/models/Settings');
const settingsService = require('../../src/services/settings.service');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const DEFAULT_SETTINGS = Object.freeze({
  shopName: 'My Grocery',
  address: '',
  phone: '',
  currencyLabel: 'Rs',
  timezone: 'Asia/Karachi',
  receiptFooter: 'Thank you for shopping!',
  receiptTerms: '',
  maxCashierDiscountPercent: 0,
  reorderExtraPercent: 20,
  scaleBarcode: { enabled: false, prefix: '27', codeDigits: 5, valueType: 'weight' },
  expenseCategories: ['Office', 'Staff', 'Rent', 'Electricity and bills', 'Transport', 'Other'],
  salesAccounts: { cash: null, jazzcash: null, easypaisa: null, bank: null, card: null },
});

const CHANGES = Object.freeze({
  shopName: 'Corner Mart',
  address: '12 Main Boulevard, Lahore',
  phone: '+92 300 1234567',
  currencyLabel: 'PKR',
  timezone: 'Asia/Dubai',
  receiptFooter: 'See you again!',
  receiptTerms: 'Exchange within 3 days\nBring this receipt',
  maxCashierDiscountPercent: 5,
  scaleBarcode: { enabled: true, prefix: '28', codeDigits: 4, valueType: 'weight' },
  expenseCategories: ['Office', 'Salaries'],
});

const scale = Object.freeze({ enabled: true, prefix: '27', codeDigits: 5 });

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

  it('fills in the reorder extra percent for older documents', async () => {
    await settingsService.getSettings();
    await Settings.updateOne({}, { $unset: { reorderExtraPercent: 1 } });

    expect((await settingsService.getSettings()).reorderExtraPercent).toBe(20);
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
    expect(response.body.data.settings).toEqual({
      ...CHANGES,
      reorderExtraPercent: DEFAULT_SETTINGS.reorderExtraPercent,
      salesAccounts: DEFAULT_SETTINGS.salesAccounts,
      updatedAt: expect.any(String),
    });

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

  it('saves the scale barcode settings, and fills them in for older documents', async () => {
    const { accessToken } = await loginAs('super_admin');
    await settingsService.getSettings();
    await Settings.updateOne({}, { $unset: { scaleBarcode: 1 } });
    expect((await settingsService.getSettings()).scaleBarcode).toEqual(DEFAULT_SETTINGS.scaleBarcode);

    const response = await authed('patch', accessToken).send({ scaleBarcode: scale }).expect(200);

    expect(response.body.data.settings.scaleBarcode).toEqual({ ...scale, valueType: 'weight' });
  });

  it('refuses fewer code digits while a product has a longer scale code', async () => {
    const { accessToken } = await loginAs('super_admin');
    await createProduct({ name: 'Mutton', scaleCode: 12_345 });
    await createProduct({ name: 'Beef', scaleCode: 999 });

    const response = await authed('patch', accessToken)
      .send({ scaleBarcode: { ...scale, codeDigits: 4 } })
      .expect(409);

    expect(response.body.error).toMatchObject({
      code: 'SCALE_CODES_TOO_LONG',
      message: '1 product(s) have a scale code longer than 4 digits',
      details: [{ field: 'scaleBarcode.codeDigits', count: 1 }],
    });
    expect((await settingsService.getSettings()).scaleBarcode.codeDigits).toBe(5);

    await authed('patch', accessToken).send({ scaleBarcode: scale }).expect(200);
  });

  it('saves trimmed expense categories, and fills in the defaults for older documents', async () => {
    const { accessToken } = await loginAs('super_admin');
    await settingsService.getSettings();
    await Settings.updateOne({}, { $unset: { expenseCategories: 1 } });
    expect((await settingsService.getSettings()).expenseCategories).toEqual(
      DEFAULT_SETTINGS.expenseCategories,
    );

    const response = await authed('patch', accessToken)
      .send({ expenseCategories: ['  Office ', 'Staff salaries', 'Tea'] })
      .expect(200);

    expect(response.body.data.settings.expenseCategories).toEqual(['Office', 'Staff salaries', 'Tea']);
  });

  it('saves the active account each payment method sends its sales to', async () => {
    const { accessToken } = await loginAs('super_admin');
    const cash = await MoneyAccount.create({ name: 'Cash in shop', type: 'cash' });
    const wallet = await MoneyAccount.create({ name: 'JazzCash', type: 'wallet' });
    const closed = await MoneyAccount.create({ name: 'Old bank', type: 'bank', isActive: false });
    const salesAccounts = {
      ...DEFAULT_SETTINGS.salesAccounts,
      cash: String(cash._id),
      jazzcash: String(wallet._id),
    };

    const response = await authed('patch', accessToken).send({ salesAccounts }).expect(200);
    expect(response.body.data.settings.salesAccounts).toEqual(salesAccounts);

    for (const bank of [String(closed._id), '0123456789abcdef01234567']) {
      const refused = await authed('patch', accessToken)
        .send({ salesAccounts: { ...salesAccounts, bank } })
        .expect(400);
      expect(refused.body.error).toMatchObject({
        code: 'ACCOUNT_INVALID',
        details: [{ field: 'salesAccounts' }],
      });
    }
    expect((await settingsService.getSettings()).salesAccounts).toEqual(salesAccounts);

    // An account closed after it was chosen can stay while other settings are saved.
    await MoneyAccount.updateOne({ _id: wallet._id }, { isActive: false });
    await authed('patch', accessToken).send({ salesAccounts, shopName: 'Corner Store' }).expect(200);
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
    ['too long terms', { receiptTerms: 'a'.repeat(601) }, 'receiptTerms'],
    ['a too long receipt footer', { receiptFooter: 'a'.repeat(201) }, 'receiptFooter'],
    ['a negative discount limit', { maxCashierDiscountPercent: -1 }, 'maxCashierDiscountPercent'],
    ['a discount limit over 100', { maxCashierDiscountPercent: 101 }, 'maxCashierDiscountPercent'],
    ['a fractional discount limit', { maxCashierDiscountPercent: 2.5 }, 'maxCashierDiscountPercent'],
    ['a text discount limit', { maxCashierDiscountPercent: '5' }, 'maxCashierDiscountPercent'],
    ['the in-store scale prefix 20', { scaleBarcode: { ...scale, prefix: '20' } }, 'scaleBarcode.prefix'],
    ['a 3 digit scale prefix', { scaleBarcode: { ...scale, prefix: '271' } }, 'scaleBarcode.prefix'],
    ['a non-digit scale prefix', { scaleBarcode: { ...scale, prefix: '2a' } }, 'scaleBarcode.prefix'],
    ['too few code digits', { scaleBarcode: { ...scale, codeDigits: 3 } }, 'scaleBarcode.codeDigits'],
    ['too many code digits', { scaleBarcode: { ...scale, codeDigits: 7 } }, 'scaleBarcode.codeDigits'],
    ['a price scale label', { scaleBarcode: { ...scale, valueType: 'price' } }, 'scaleBarcode.valueType'],
    ['a missing scale switch', { scaleBarcode: { prefix: '27', codeDigits: 5 } }, 'scaleBarcode.enabled'],
    ['no expense categories', { expenseCategories: [] }, 'expenseCategories'],
    ['an empty expense category', { expenseCategories: ['Office', '  '] }, 'expenseCategories.1'],
    ['a too long expense category', { expenseCategories: ['a'.repeat(41)] }, 'expenseCategories.0'],
    ['the same category twice', { expenseCategories: ['Office', 'office '] }, 'expenseCategories'],
    [
      'more than 30 expense categories',
      { expenseCategories: Array.from({ length: 31 }, (_, index) => `Category ${index}`) },
      'expenseCategories',
    ],
    ['expense categories that are not a list', { expenseCategories: 'Office' }, 'expenseCategories'],
    ['sales accounts without every method', { salesAccounts: { cash: null } }, 'salesAccounts.card'],
    [
      'a sales account that is not an id',
      { salesAccounts: { ...DEFAULT_SETTINGS.salesAccounts, cash: 'drawer' } },
      'salesAccounts.cash',
    ],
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

describe('removed purchase tax settings', () => {
  it('no longer serves the purchase tax endpoints', async () => {
    const { accessToken } = await loginAs('super_admin');

    await request(app)
      .post('/api/settings/purchase-taxes')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'GST', type: 'percent', value: 1750 })
      .expect(404);
    await request(app)
      .patch('/api/settings/purchase-taxes/0123456789abcdef01234567')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ isActive: false })
      .expect(404);
  });

  it('ignores purchase taxes left in an older settings document', async () => {
    const { accessToken } = await loginAs('manager');
    await Settings.collection.insertOne({
      key: 'app',
      purchaseTaxes: [{ name: 'GST', type: 'percent', value: 1750, isActive: true }],
    });

    const response = await authed('get', accessToken).expect(200);

    expect(response.body.data.settings).not.toHaveProperty('purchaseTaxes');
  });
});
