const crypto = require('node:crypto');
const { Types } = require('mongoose');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { PurchaseOrder } = require('../../src/models/PurchaseOrder');
const { Sale } = require('../../src/models/Sale');
const { Settings } = require('../../src/models/Settings');
const { StockBatch } = require('../../src/models/StockBatch');
const { Supplier } = require('../../src/models/Supplier');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createCategory, createProduct, createSupplier } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const FULL_REPORTS = [
  'sales-by-day',
  'sales-by-month',
  'top-products',
  'stock-value',
  'supplier-payables',
  'delivery-charges',
  'kaat',
  'profit',
  'dead-stock',
  'reorder',
  'margins',
];
const REPORTS = ['sales-summary', ...FULL_REPORTS];
const MARCH_1_TO_2 = 'dateFrom=2026-03-01&dateTo=2026-03-02';

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

const sell = (token, { expectedTotal, ...body }) =>
  authed('post', '/api/sales', token)
    .send({
      clientRequestId: crypto.randomUUID(),
      cashReceived: expectedTotal,
      expectedTotal,
      ...body,
    })
    .expect(201)
    .then((response) => response.body.data.sale);

/** Payment method rows of the sales summary: zeros, except the given methods. */
const paymentRows = (rows = {}) =>
  ['cash', 'jazzcash', 'easypaisa', 'bank', 'card'].map((method) => ({
    method,
    saleCount: 0,
    received: 0,
    refunds: 0,
    net: 0,
    ...rows[method],
  }));

/** Moves a sale (and optionally its first return) to fixed instants, bypassing timestamps. */
const backdate = (saleId, createdAt, returnedAt) =>
  Sale.collection.updateOne(
    { _id: new Types.ObjectId(saleId) },
    {
      $set: {
        createdAt: new Date(createdAt),
        ...(returnedAt ? { 'returns.0.createdAt': new Date(returnedAt) } : {}),
      },
    },
  );

/**
 * Known dataset (shop timezone Asia/Karachi, UTC+5):
 * - S1 cashier: 2 surf = 60000 (cost 50000), 1 March. Return of 1 surf on 6 March (out of range).
 * - S2 other cashier: 750 g mutton 150000 + 1 surf 30000 - 10000 discount = 170000
 *   (cost 112500 + 25000), 00:30 on 2 March local. Return of the surf (restocked) on 2 March:
 *   refund 30000 * 170000 / 180000 = 28333, cost 25000.
 * - S3 manager: voided, 1 March. S4 cashier: 90000, 5 March (out of range).
 */
async function seedDataset() {
  // A 10% cashier cap lets the other cashier give the S2 discount.
  await Settings.create({ key: 'app', maxCashierDiscountPercent: 10 });
  const cashier = await loginAs('cashier');
  const other = await createUserAndLogin(app, {
    role: 'cashier',
    email: 'other.cashier@example.com',
    name: 'Other cashier',
  });
  const manager = await loginAs('manager');
  const surf = await createProduct({
    name: 'Excel Surf',
    unitType: 'piece',
    salePrice: 30_000,
    avgCost: 25_000,
    stock: { warehouse: 0, shop: 50 },
  });
  const meat = await createProduct({
    name: 'Mutton',
    unitType: 'weight',
    shopOnly: true,
    salePrice: 200_000,
    avgCost: 150_000,
    stock: { warehouse: 0, shop: 5000 },
  });
  const surfLine = (quantity) => ({ productId: String(surf._id), quantity });

  const s1 = await sell(cashier.accessToken, { items: [surfLine(2)], expectedTotal: 60_000 });
  const s2 = await sell(other.accessToken, {
    items: [{ productId: String(meat._id), quantity: 750 }, surfLine(1)],
    discount: 10_000,
    expectedTotal: 170_000,
  });
  const s3 = await sell(manager.accessToken, { items: [surfLine(1)], expectedTotal: 30_000 });
  const s4 = await sell(cashier.accessToken, { items: [surfLine(3)], expectedTotal: 90_000 });

  const returnOne = (sale, index, restock) =>
    authed('post', `/api/sales/${sale.id}/returns`, manager.accessToken)
      .send({ items: [{ lineId: sale.items[index].id, quantity: 1, restock }], reason: 'Return' })
      .expect(201);
  await returnOne(s1, 0, false);
  await returnOne(s2, 1, true);
  await authed('post', `/api/sales/${s3.id}/void`, manager.accessToken)
    .send({ reason: 'Mistake' })
    .expect(200);

  await backdate(s1.id, '2026-03-01T05:00:00.000Z', '2026-03-06T05:00:00.000Z');
  await backdate(s2.id, '2026-03-01T19:30:00.000Z', '2026-03-02T06:00:00.000Z');
  await backdate(s3.id, '2026-03-01T06:00:00.000Z');
  await backdate(s4.id, '2026-03-05T06:00:00.000Z');
  return { cashier, other, manager, surf, meat };
}

describe('reports access control', () => {
  it.each(REPORTS)('rejects /api/reports/%s without a token', async (report) => {
    await request(app).get(`/api/reports/${report}`).expect(401);
  });

  it.each(FULL_REPORTS)(
    'rejects a cashier from %s with 403',
    async (report) => {
      const { accessToken } = await loginAs('cashier');

      const response = await authed('get', `/api/reports/${report}`, accessToken).expect(403);

      expect(response.body.error.code).toBe('PERMISSION_DENIED');
    },
  );

  it.each(['manager', 'super_admin'])('lets the %s open every report', async (role) => {
    const { accessToken } = await loginAs(role);

    for (const report of REPORTS) {
      await authed('get', `/api/reports/${report}`, accessToken).expect(200);
    }
  });

  it('treats a manager without the reports permission like a cashier', async () => {
    const manager = await loginAs('manager');
    const cashier = await loginAs('cashier');
    const surf = await createProduct({
      unitType: 'piece',
      salePrice: 30_000,
      stock: { warehouse: 0, shop: 5 },
    });
    const cart = { items: [{ productId: String(surf._id), quantity: 1 }], expectedTotal: 30_000 };
    await sell(manager.accessToken, cart);
    await sell(cashier.accessToken, cart);
    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['reports'] });

    const response = await authed(
      'get',
      `/api/reports/sales-summary?cashierId=${cashier.user.id}`,
      manager.accessToken,
    ).expect(200);

    expect(response.body.data.summary).toEqual({
      saleCount: 1,
      grossSales: 30_000,
      discounts: 0,
      netSales: 30_000,
      refunds: 0,
      averageBasket: 30_000,
    });
    expect(response.body.data.byCashier).toEqual([
      { cashier: { id: manager.user.id, name: 'Test manager' }, saleCount: 1, netSales: 30_000 },
    ]);
    for (const report of FULL_REPORTS) {
      const denied = await authed('get', `/api/reports/${report}`, manager.accessToken).expect(403);
      expect(denied.body.error.code).toBe('PERMISSION_DENIED');
    }
  });
});

describe('GET /api/reports/sales-summary', () => {
  it('summarises completed sales and refunds in the range for management', async () => {
    const { manager, cashier, other } = await seedDataset();

    const response = await authed(
      'get',
      `/api/reports/sales-summary?${MARCH_1_TO_2}`,
      manager.accessToken,
    ).expect(200);

    expect(response.body.data).toEqual({
      summary: {
        saleCount: 2,
        grossSales: 240_000,
        discounts: 10_000,
        netSales: 230_000,
        refunds: 28_333,
        averageBasket: 115_000,
        // 230000 - 28333 - (187500 - 25000)
        grossProfit: 39_167,
      },
      costPendingLines: 0,
      byCashier: [
        { cashier: { id: other.user.id, name: 'Other cashier' }, saleCount: 1, netSales: 170_000 },
        { cashier: { id: cashier.user.id, name: 'Test cashier' }, saleCount: 1, netSales: 60_000 },
      ],
      byDay: [
        { date: '2026-03-01', saleCount: 1, netSales: 60_000 },
        { date: '2026-03-02', saleCount: 1, netSales: 170_000 },
      ],
      byChannel: [
        { channel: 'till', saleCount: 2, netSales: 230_000, refunds: 28_333, grossProfit: 39_167 },
        { channel: 'online', saleCount: 0, netSales: 0, refunds: 0, grossProfit: 0 },
      ],
      byPaymentMethod: paymentRows({
        cash: { saleCount: 2, received: 230_000, refunds: 28_333, net: 201_667 },
      }),
    });
  });

  it('gives a cashier with reports the full summary on the dates asked', async () => {
    const { cashier, other } = await seedDataset();
    await User.updateOne({ _id: cashier.user.id }, { grantedPermissions: ['reports'] });

    const response = await authed(
      'get',
      `/api/reports/sales-summary?${MARCH_1_TO_2}&cashierId=${other.user.id}`,
      cashier.accessToken,
    ).expect(200);

    expect(response.body.data.summary).toMatchObject({ saleCount: 1, grossProfit: 29_167 });
    expect(response.body.data.byDay).toEqual([
      { date: '2026-03-02', saleCount: 1, netSales: 170_000 },
    ]);
  });

  it('filters management by cashier', async () => {
    const { manager, other } = await seedDataset();

    const response = await authed(
      'get',
      `/api/reports/sales-summary?${MARCH_1_TO_2}&cashierId=${other.user.id}`,
      manager.accessToken,
    ).expect(200);

    expect(response.body.data.summary).toEqual({
      saleCount: 1,
      grossSales: 180_000,
      discounts: 10_000,
      netSales: 170_000,
      refunds: 28_333,
      averageBasket: 170_000,
      // 170000 - 28333 - (137500 - 25000)
      grossProfit: 29_167,
    });
  });

  it("shows a cashier only their own sales of today, whatever dates are asked", async () => {
    const { cashier, other, surf } = await seedDataset();
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
    const surfLine = { productId: String(surf._id), quantity: 2 };
    await sell(cashier.accessToken, { items: [surfLine], expectedTotal: 60_000 });
    await sell(other.accessToken, { items: [surfLine], expectedTotal: 60_000 });

    const response = await authed(
      'get',
      `/api/reports/sales-summary?${MARCH_1_TO_2}&cashierId=${other.user.id}`,
      cashier.accessToken,
    ).expect(200);

    expect(response.body.data).toEqual({
      summary: {
        saleCount: 1,
        grossSales: 60_000,
        discounts: 0,
        netSales: 60_000,
        refunds: 0,
        averageBasket: 60_000,
      },
      byCashier: [
        { cashier: { id: cashier.user.id, name: 'Test cashier' }, saleCount: 1, netSales: 60_000 },
      ],
      byDay: [{ date: today, saleCount: 1, netSales: 60_000 }],
      byChannel: [
        { channel: 'till', saleCount: 1, netSales: 60_000, refunds: 0 },
        { channel: 'online', saleCount: 0, netSales: 0, refunds: 0 },
      ],
      byPaymentMethod: paymentRows({
        cash: { saleCount: 1, received: 60_000, refunds: 0, net: 60_000 },
      }),
    });
  });

  it('defaults to today and returns zeros without sales', async () => {
    const { accessToken } = await loginAs('manager');
    const surf = await createProduct({
      unitType: 'piece',
      salePrice: 30_000,
      stock: { warehouse: 0, shop: 5 },
    });
    const empty = await authed('get', '/api/reports/sales-summary', accessToken).expect(200);
    expect(empty.body.data).toEqual({
      summary: {
        saleCount: 0,
        grossSales: 0,
        discounts: 0,
        netSales: 0,
        refunds: 0,
        averageBasket: 0,
        grossProfit: 0,
      },
      costPendingLines: 0,
      byCashier: [],
      byDay: [],
      byChannel: [
        { channel: 'till', saleCount: 0, netSales: 0, refunds: 0, grossProfit: 0 },
        { channel: 'online', saleCount: 0, netSales: 0, refunds: 0, grossProfit: 0 },
      ],
      byPaymentMethod: paymentRows(),
    });

    await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 1 }],
      expectedTotal: 30_000,
    });
    const today = await authed('get', '/api/reports/sales-summary', accessToken).expect(200);

    expect(today.body.data.summary).toMatchObject({ saleCount: 1, netSales: 30_000 });
  });

  it.each([
    ['an invalid date', 'dateFrom=2026-13-01'],
    ['a reversed range', 'dateFrom=2026-03-02&dateTo=2026-03-01'],
    ['an unknown filter', 'status=voided'],
  ])('rejects %s', async (label, query) => {
    const { accessToken } = await loginAs('manager');

    const response = await authed('get', `/api/reports/sales-summary?${query}`, accessToken).expect(
      400,
    );

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

const MARCH_1_TO_6 = 'dateFrom=2026-03-01&dateTo=2026-03-06';
const SUMMARY_FIELDS = ['saleCount', 'netSales', 'refunds', 'grossProfit'];
const zeroDay = (date) => ({
  date,
  saleCount: 0,
  netSales: 0,
  refunds: 0,
  revenue: 0,
  grossProfit: 0,
});
// Every day of the dataset: S1, S2 with its return, S4, then S1's return (not restocked).
const MARCH_DAYS = [
  { date: '2026-03-01', saleCount: 1, netSales: 60_000, refunds: 0, revenue: 60_000, grossProfit: 10_000 },
  {
    date: '2026-03-02',
    saleCount: 1,
    netSales: 170_000,
    refunds: 28_333,
    revenue: 141_667,
    grossProfit: 29_167,
  },
  zeroDay('2026-03-03'),
  zeroDay('2026-03-04'),
  { date: '2026-03-05', saleCount: 1, netSales: 90_000, refunds: 0, revenue: 90_000, grossProfit: 15_000 },
  { date: '2026-03-06', saleCount: 0, netSales: 0, refunds: 30_000, revenue: -30_000, grossProfit: -30_000 },
];
const MARCH_TOTALS = {
  saleCount: 3,
  netSales: 320_000,
  refunds: 58_333,
  revenue: 261_667,
  grossProfit: 24_167,
};

const pick = (object, fields) => Object.fromEntries(fields.map((field) => [field, object[field]]));

describe('GET /api/reports/sales-by-day', () => {
  it('lists every day of the range with sales, refunds and profit, net of voids and returns', async () => {
    const { manager } = await seedDataset();

    const response = await authed(
      'get',
      `/api/reports/sales-by-day?${MARCH_1_TO_6}`,
      manager.accessToken,
    ).expect(200);

    const { hours, ...report } = response.body.data;
    expect(report).toEqual({
      dateFrom: '2026-03-01',
      dateTo: '2026-03-06',
      days: MARCH_DAYS,
      totals: MARCH_TOTALS,
    });
    // Bill times in Karachi: S2 at 00:30, S1 at 10:00, S4 at 11:00.
    expect(hours).toHaveLength(24);
    expect(hours.filter((row) => row.saleCount > 0)).toEqual([
      { hour: 0, saleCount: 1, netSales: 170_000 },
      { hour: 10, saleCount: 1, netSales: 60_000 },
      { hour: 11, saleCount: 1, netSales: 90_000 },
    ]);
  });

  it('adds up to the sales summary and the profit report for the same range', async () => {
    const { manager } = await seedDataset();
    const get = (report) =>
      authed('get', `/api/reports/${report}?${MARCH_1_TO_6}`, manager.accessToken)
        .expect(200)
        .then((response) => response.body.data);

    const [byDay, summary, profit] = await Promise.all([
      get('sales-by-day'),
      get('sales-summary'),
      get('profit'),
    ]);

    const sum = (field) => byDay.days.reduce((total, row) => total + row[field], 0);
    expect(pick(byDay.totals, SUMMARY_FIELDS)).toEqual(pick(summary.summary, SUMMARY_FIELDS));
    expect(Object.fromEntries(SUMMARY_FIELDS.map((field) => [field, sum(field)]))).toEqual(
      pick(summary.summary, SUMMARY_FIELDS),
    );
    expect(byDay.totals.revenue).toBe(profit.totals.revenue);
    expect(byDay.totals.grossProfit).toBe(profit.totals.grossProfit);
  });

  it('defaults to this month up to today, in the shop time zone', async () => {
    const { accessToken } = await loginAs('manager');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());

    const response = await authed('get', '/api/reports/sales-by-day', accessToken).expect(200);

    expect(response.body.data.dateFrom).toBe(`${today.slice(0, 8)}01`);
    expect(response.body.data.dateTo).toBe(today);
    expect(response.body.data.days).toHaveLength(Number(today.slice(8)));
  });

  it('allows 366 days and rejects a longer range', async () => {
    const { accessToken } = await loginAs('manager');

    const year = await authed(
      'get',
      '/api/reports/sales-by-day?dateFrom=2025-01-01&dateTo=2026-01-01',
      accessToken,
    ).expect(200);
    expect(year.body.data.days).toHaveLength(366);

    const response = await authed(
      'get',
      '/api/reports/sales-by-day?dateFrom=2025-01-01&dateTo=2026-01-02',
      accessToken,
    ).expect(400);
    expect(response.body.error.code).toBe('RANGE_TOO_LONG');
  });

  it.each([
    ['a reversed range', 'dateFrom=2026-03-02&dateTo=2026-03-01'],
    ['an unknown filter', 'cashierId=64b7f9f2a1b2c3d4e5f60718'],
  ])('rejects %s', async (label, query) => {
    const { accessToken } = await loginAs('manager');

    const response = await authed('get', `/api/reports/sales-by-day?${query}`, accessToken).expect(
      400,
    );
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/reports/sales-by-month', () => {
  it('lists every month of the year, matching the sales summary for the year', async () => {
    const { manager } = await seedDataset();

    const [byMonth, summary] = await Promise.all(
      ['sales-by-month?year=2026', 'sales-summary?dateFrom=2026-01-01&dateTo=2026-12-31'].map(
        (path) =>
          authed('get', `/api/reports/${path}`, manager.accessToken)
            .expect(200)
            .then((response) => response.body.data),
      ),
    );

    expect(byMonth.dateFrom).toBe('2026-01-01');
    expect(byMonth.dateTo).toBe('2026-12-31');
    expect(byMonth.months).toHaveLength(12);
    expect(byMonth.months[0]).toEqual({
      month: '2026-01',
      saleCount: 0,
      netSales: 0,
      refunds: 0,
      revenue: 0,
      grossProfit: 0,
    });
    expect(byMonth.months[2]).toEqual({ month: '2026-03', ...MARCH_TOTALS });
    expect(byMonth.totals).toEqual(MARCH_TOTALS);
    expect(pick(byMonth.totals, SUMMARY_FIELDS)).toEqual(pick(summary.summary, SUMMARY_FIELDS));
  });

  it('defaults to the last 12 months, this one included', async () => {
    const { accessToken } = await loginAs('manager');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());

    const response = await authed('get', '/api/reports/sales-by-month', accessToken).expect(200);

    const { months, dateTo } = response.body.data;
    expect(dateTo).toBe(today);
    expect(months).toHaveLength(12);
    expect(months.at(-1).month).toBe(today.slice(0, 7));
  });

  it.each(['year=1999', 'year=abc', 'dateFrom=2026-01-01'])('rejects %s', async (query) => {
    const { accessToken } = await loginAs('manager');

    await authed('get', `/api/reports/sales-by-month?${query}`, accessToken).expect(400);
  });
});

describe('GET /api/reports/top-products', () => {
  it('ranks products by revenue from completed sales in the range', async () => {
    const { manager, surf, meat } = await seedDataset();

    const response = await authed(
      'get',
      `/api/reports/top-products?${MARCH_1_TO_2}`,
      manager.accessToken,
    ).expect(200);

    expect(response.body.data.products).toEqual([
      {
        productId: String(meat._id),
        name: 'Mutton',
        unitType: 'weight',
        quantity: 750,
        revenue: 150_000,
      },
      {
        productId: String(surf._id),
        name: 'Excel Surf',
        unitType: 'piece',
        quantity: 3,
        revenue: 90_000,
      },
    ]);

    const limited = await authed(
      'get',
      `/api/reports/top-products?${MARCH_1_TO_2}&limit=1`,
      manager.accessToken,
    ).expect(200);
    expect(limited.body.data.products.map((product) => product.name)).toEqual(['Mutton']);
  });

  it('ranks by quantity in kg, L and pieces', async () => {
    const { manager } = await seedDataset();

    const response = await authed(
      'get',
      `/api/reports/top-products?${MARCH_1_TO_2}&sort=quantity`,
      manager.accessToken,
    ).expect(200);

    // 3 pieces of surf beat 0.75 kg of mutton.
    expect(response.body.data.products.map((product) => product.name)).toEqual([
      'Excel Surf',
      'Mutton',
    ]);
  });

  it('rejects a limit above 50', async () => {
    const { accessToken } = await loginAs('manager');

    await authed('get', '/api/reports/top-products?limit=51', accessToken).expect(400);
  });
});

describe('GET /api/reports/stock-value', () => {
  it('values stock at average cost per location and counts low stock and expired batches', async () => {
    const { accessToken } = await loginAs('manager');
    const daal = await createProduct({
      avgCost: 40_000,
      stock: { warehouse: 2500, shop: 750 },
    });
    await createProduct({
      unitType: 'piece',
      avgCost: 1234,
      stock: { warehouse: 10, shop: 3 },
      lowStockThreshold: { shop: 5 },
    });
    await createProduct({
      unitType: 'piece',
      isActive: false,
      avgCost: 100,
      lowStockThreshold: { shop: 5 },
    });
    await createProduct({ unitType: 'piece', lowStockThreshold: { warehouse: 1 } });

    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await StockBatch.create([
      { product: daal._id, location: 'shop', expiryDate: yesterday, quantity: 250 },
      { product: daal._id, location: 'shop', expiryDate: yesterday, quantity: 0 },
      { product: daal._id, location: 'warehouse', expiryDate: nextWeek, quantity: 500 },
    ]);

    const response = await authed('get', '/api/reports/stock-value', accessToken).expect(200);

    // Warehouse: 2.5 kg x Rs 400 + 10 x 1234. Shop: 0.75 kg x Rs 400 + 3 x 1234.
    expect(response.body.data).toEqual({
      warehouse: 112_340,
      shop: 33_702,
      total: 146_042,
      lowStock: { warehouse: 1, shop: 1 },
      expiredBatches: 1,
    });
  });
});

describe('GET /api/reports/supplier-payables', () => {
  it('returns the total owed and the ten largest balances', async () => {
    const { accessToken } = await loginAs('manager');
    await Supplier.create([
      ...Array.from({ length: 12 }, (_, index) => ({
        name: `Supplier ${index + 1}`,
        balance: (index + 1) * 1000,
      })),
      { name: 'Settled', balance: 0 },
    ]);

    const response = await authed('get', '/api/reports/supplier-payables', accessToken).expect(200);

    expect(response.body.data.total).toBe(78_000);
    expect(response.body.data.suppliers).toHaveLength(10);
    expect(response.body.data.suppliers[0]).toEqual({
      id: expect.any(String),
      name: 'Supplier 12',
      balance: 12_000,
    });
    expect(response.body.data.suppliers.at(-1).name).toBe('Supplier 3');
  });
});

describe('GET /api/reports/kaat', () => {
  /** Receives a new PO where `lines` are [product, quantity, unitCost, kaat], then backdates it. */
  async function receiveWithKaat(token, supplier, lines, receivedAt) {
    const created = await authed('post', '/api/purchase-orders', token)
      .send({
        supplierId: String(supplier._id),
        items: lines.map(([product, quantity, unitCost]) => ({
          productId: String(product._id),
          quantity,
          unitCost,
        })),
      })
      .expect(201);
    const order = created.body.data.purchaseOrder;
    await authed('post', `/api/purchase-orders/${order.id}/receive`, token)
      .send({
        items: order.items.map((item, index) => ({
          lineId: item.id,
          quantity: item.quantity,
          unitCost: item.unitCost,
          kaatQuantity: lines[index][3],
        })),
      })
      .expect(200);
    await PurchaseOrder.collection.updateOne(
      { _id: new Types.ObjectId(order.id) },
      { $set: { receivedAt: new Date(receivedAt) } },
    );
  }

  it('totals kaat per product and supplier at the line cost, within the dates', async () => {
    const { accessToken } = await loginAs('manager');
    const daal = await createProduct({ name: 'Daal Mash' });
    const oil = await createProduct({ name: 'Cooking Oil', unitType: 'piece', salePrice: 6000 });
    const traders = await createSupplier({ name: 'Ahmed Traders' });
    const mill = await createSupplier({ name: 'Rice Mill' });
    // 2 kg at Rs 400/kg and 2 bottles at Rs 50, on 1 March.
    await receiveWithKaat(
      accessToken,
      traders,
      [
        [daal, 50_000, 40_000, 2000],
        [oil, 100, 5000, 2],
      ],
      '2026-03-01T06:00:00.000Z',
    );
    // 500 g at Rs 420/kg, on 5 March.
    await receiveWithKaat(accessToken, mill, [[daal, 10_000, 42_000, 500]], '2026-03-05T06:00:00.000Z');

    const march1To2 = await authed('get', `/api/reports/kaat?${MARCH_1_TO_2}`, accessToken)
      .expect(200);
    expect(march1To2.body.data).toEqual({
      total: 90_000,
      products: [
        { id: String(daal._id), name: 'Daal Mash', unitType: 'weight', quantity: 2000, value: 80_000 },
        { id: String(oil._id), name: 'Cooking Oil', unitType: 'piece', quantity: 2, value: 10_000 },
      ],
      suppliers: [{ id: String(traders._id), name: 'Ahmed Traders', value: 90_000 }],
    });

    const march1To5 = await authed(
      'get',
      '/api/reports/kaat?dateFrom=2026-03-01&dateTo=2026-03-05',
      accessToken,
    ).expect(200);
    expect(march1To5.body.data.total).toBe(111_000);
    expect(march1To5.body.data.products[0]).toMatchObject({ quantity: 2500, value: 101_000 });
    expect(march1To5.body.data.suppliers).toEqual([
      { id: String(traders._id), name: 'Ahmed Traders', value: 90_000 },
      { id: String(mill._id), name: 'Rice Mill', value: 21_000 },
    ]);
  });

  it('validates the dates', async () => {
    const { accessToken } = await loginAs('manager');

    await authed('get', '/api/reports/kaat?dateFrom=2026-03-02&dateTo=2026-03-01', accessToken)
      .expect(400);
  });
});

describe('GET /api/reports/profit', () => {
  it('reports profit by product and category, net of returns in the range', async () => {
    const { manager, surf, meat } = await seedDataset();

    const response = await authed(
      'get',
      `/api/reports/profit?${MARCH_1_TO_2}`,
      manager.accessToken,
    ).expect(200);

    // S2's lines share its 170000 total: mutton 141667, surf 28333 (refunded on 2 March).
    const { totals, products, categories } = response.body.data;
    expect(totals).toEqual({
      revenue: 201_667,
      cost: 162_500,
      costPendingLines: 0,
      grossProfit: 39_167,
      margin: 19.4,
    });
    expect(products).toEqual([
      {
        productId: String(meat._id),
        name: 'Mutton',
        unitType: 'weight',
        category: expect.any(String),
        units: expect.any(Array),
        quantity: 750,
        revenue: 141_667,
        cost: 112_500,
        costPending: 0,
        costPendingLines: 0,
        grossProfit: 29_167,
        margin: 20.6,
      },
      {
        productId: String(surf._id),
        name: 'Excel Surf',
        unitType: 'piece',
        category: expect.any(String),
        units: [],
        quantity: 2,
        revenue: 60_000,
        cost: 50_000,
        costPending: 0,
        costPendingLines: 0,
        grossProfit: 10_000,
        margin: 16.7,
      },
    ]);
    expect(categories).toEqual([
      { id: String(meat.category), name: products[0].category, revenue: 141_667, cost: 112_500, costPendingLines: 0, grossProfit: 29_167, margin: 20.6 },
      { id: String(surf.category), name: products[1].category, revenue: 60_000, cost: 50_000, costPendingLines: 0, grossProfit: 10_000, margin: 16.7 },
    ]);
  });

  it('returns empty rows and a null margin without sales', async () => {
    const { accessToken } = await loginAs('manager');

    const response = await authed('get', '/api/reports/profit', accessToken).expect(200);

    expect(response.body.data).toEqual({
      totals: { revenue: 0, cost: 0, costPendingLines: 0, grossProfit: 0, margin: null },
      products: [],
      categories: [],
    });
  });
});

describe('GET /api/reports/profit rounding', () => {
  it('splits a discounted bill so the line revenues add up to its total', async () => {
    const { accessToken } = await loginAs('manager');
    const products = [];
    for (const name of ['A', 'B', 'C']) {
      products.push(
        await createProduct({ name, unitType: 'piece', salePrice: 1000, stock: { shop: 5 } }),
      );
    }

    // Rs 30 less a Rs 28 discount: each third would round to 67 paisa, 201 in all.
    await sell(accessToken, {
      items: products.map((product) => ({ productId: String(product._id), quantity: 1 })),
      discount: 2800,
      expectedTotal: 200,
    });
    const response = await authed('get', '/api/reports/profit', accessToken).expect(200);

    expect(response.body.data.totals.revenue).toBe(200);
    expect(response.body.data.products.map((row) => row.revenue).sort()).toEqual([66, 67, 67]);
  });
});

describe('GET /api/reports/dead-stock', () => {
  it('lists active products with stock and no sales in the last N days, by value', async () => {
    const { accessToken } = await loginAs('manager');
    const piece = { unitType: 'piece', salePrice: 2000 };
    const idle = await createProduct({
      ...piece,
      name: 'Idle',
      avgCost: 1000,
      stock: { warehouse: 5, shop: 2 },
    });
    const slow = await createProduct({ ...piece, name: 'Slow', avgCost: 1500, stock: { shop: 10 } });
    const busy = await createProduct({ ...piece, name: 'Busy', stock: { shop: 10 } });
    await createProduct({ ...piece, name: 'Empty' });
    await createProduct({ ...piece, name: 'Inactive', isActive: false, stock: { shop: 5 } });
    const sellOne = (product) =>
      sell(accessToken, {
        items: [{ productId: String(product._id), quantity: 1 }],
        expectedTotal: 2000,
      });
    const oldSale = await sellOne(slow);
    await sellOne(busy);
    await backdate(oldSale.id, Date.now() - 40 * 24 * 60 * 60 * 1000);

    const response = await authed('get', '/api/reports/dead-stock', accessToken).expect(200);

    expect(response.body.data).toEqual({
      days: 30,
      total: 20_500,
      products: [
        {
          productId: String(slow._id),
          name: 'Slow',
          unitType: 'piece',
          category: expect.any(String),
          units: [],
          quantity: { warehouse: 0, shop: 9, total: 9 },
          avgCost: 1500,
          value: 13_500,
        },
        expect.objectContaining({ productId: String(idle._id), value: 7000 }),
      ],
    });

    const longer = await authed('get', '/api/reports/dead-stock?days=60', accessToken).expect(200);
    expect(longer.body.data.products.map((row) => row.name)).toEqual(['Idle']);
    await authed('get', '/api/reports/dead-stock?days=0', accessToken).expect(400);
  });
});

describe('GET /api/reports/reorder', () => {
  it('suggests quantities from recent sales and low stock, with the last supplier and cost', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier({ name: 'Ahmed Traders' });
    const tea = await createProduct({
      name: 'Tea',
      unitType: 'piece',
      salePrice: 1000,
      units: [{ label: 'Box of 12', quantity: 12 }],
      stock: { shop: 60 },
    });
    const sugar = await createProduct({
      name: 'Sugar',
      unitType: 'piece',
      lastCost: 700,
      stock: { shop: 4 },
      lowStockThreshold: { warehouse: 5, shop: 5 },
    });
    await createProduct({ name: 'Rice', unitType: 'piece', stock: { shop: 50 } });
    await createProduct({ name: 'Old', unitType: 'piece', isActive: false, lowStockThreshold: { shop: 5 } });

    await sell(accessToken, {
      items: [{ productId: String(tea._id), quantity: 60 }],
      expectedTotal: 60_000,
    });
    const draft = await authed('post', '/api/purchase-orders', accessToken)
      .send({
        supplierId: String(supplier._id),
        items: [{ productId: String(tea._id), quantity: 10, unitCost: 900 }],
      })
      .expect(201);
    await authed('post', `/api/purchase-orders/${draft.body.data.purchaseOrder.id}/receive`, accessToken)
      .send({})
      .expect(200);

    const response = await authed('get', '/api/reports/reorder', accessToken).expect(200);

    // Tea: 60 sold in 30 days = 2 a day; 2 x 14 - 10 = 18, rounded up to boxes of 12.
    // Sugar: no sales but at or below its total threshold of 10: 10 x 2 - 4 = 16.
    expect(response.body.data).toEqual({
      days: 14,
      salesDays: 30,
      products: [
        {
          productId: String(sugar._id),
          name: 'Sugar',
          unitType: 'piece',
          unit: null,
          units: [],
          stock: { warehouse: 0, shop: 4, total: 4 },
          lowStockThreshold: { warehouse: 5, shop: 5 },
          avgDaily: 0,
          suggestedQuantity: 16,
          lastSupplier: null,
          lastCost: 700,
        },
        {
          productId: String(tea._id),
          name: 'Tea',
          unitType: 'piece',
          unit: { label: 'Box of 12', quantity: 12 },
          units: [{ label: 'Box of 12', quantity: 12 }],
          stock: { warehouse: 10, shop: 0, total: 10 },
          lowStockThreshold: { warehouse: 0, shop: 0 },
          avgDaily: 2,
          suggestedQuantity: 24,
          lastSupplier: { id: String(supplier._id), name: 'Ahmed Traders' },
          lastCost: 900,
        },
      ],
    });

    const longer = await authed('get', '/api/reports/reorder?days=30', accessToken).expect(200);
    expect(longer.body.data.products[1].suggestedQuantity).toBe(60);
    await authed('get', '/api/reports/reorder?days=91', accessToken).expect(400);
  });
});

describe('GET /api/reports/reorder rounding', () => {
  it('orders exactly what the sales rate needs, without float leftovers', async () => {
    const { accessToken } = await loginAs('manager');
    const covered = await createProduct({ name: 'Covered', unitType: 'piece', stock: { shop: 62 } });
    const empty = await createProduct({ name: 'Empty', unitType: 'piece', stock: { shop: 31 } });

    // 31 sold in 30 days: 30 days of cover need exactly 31.
    await sell(accessToken, {
      items: [covered, empty].map((product) => ({ productId: String(product._id), quantity: 31 })),
      expectedTotal: 3_100_000,
    });
    const response = await authed('get', '/api/reports/reorder?days=30', accessToken).expect(200);

    expect(response.body.data.products.map((row) => [row.name, row.suggestedQuantity])).toEqual([
      ['Empty', 31],
    ]);
  });
});

describe('GET /api/reports/margins', () => {
  it('lists margins per price unit and per fixed-price unit, and flags thin or missing ones', async () => {
    const { accessToken } = await loginAs('manager');
    const category = await createCategory({ name: 'Snacks' });
    const biscuits = await createProduct({
      name: 'Biscuits',
      unitType: 'piece',
      category: category._id,
      salePrice: 5000,
      avgCost: 4000,
      lastCost: 4200,
      units: [
        { label: 'Packet', quantity: 1 },
        { label: 'Box of 8', quantity: 8, priceOverride: 30_000 },
      ],
      stock: { warehouse: 80, shop: 3 },
    });
    await createProduct({ name: 'Tea', unitType: 'piece', salePrice: 1000, avgCost: 980 });
    await createProduct({ name: 'New Item', unitType: 'piece', salePrice: 1000 });
    await createProduct({ name: 'Gone', unitType: 'piece', isActive: false });

    const response = await authed('get', '/api/reports/margins', accessToken).expect(200);

    const { lowMarginPercent, products } = response.body.data;
    expect(lowMarginPercent).toBe(5);
    expect(products.map((row) => [row.name, row.flag])).toEqual([
      ['Biscuits', 'negative'],
      ['New Item', 'no_cost'],
      ['Tea', 'low'],
    ]);
    // A packet: Rs 50 - Rs 40 = Rs 10 (20%). The box: Rs 300 - 8 x Rs 40 = -Rs 20 (-6.7%).
    expect(products[0]).toMatchObject({
      productId: String(biscuits._id),
      category: { id: String(category._id), name: 'Snacks' },
      units: [
        { label: 'Packet', quantity: 1 },
        { label: 'Box of 8', quantity: 8 },
      ],
      stock: { warehouse: 80, shop: 3, total: 83 },
      lastCost: 4200,
      avgCost: 4000,
      salePrice: 5000,
      margin: 1000,
      marginPercent: 20,
      unitPrices: [
        {
          label: 'Box of 8',
          quantity: 8,
          price: 30_000,
          cost: 32_000,
          margin: -2000,
          marginPercent: -6.7,
          flag: 'negative',
        },
      ],
    });
    expect(products[2]).toMatchObject({ margin: 20, marginPercent: 2 });

    const search = await authed('get', '/api/reports/margins?search=bisc', accessToken).expect(200);
    expect(search.body.data.products.map((row) => row.name)).toEqual(['Biscuits']);
    const byCategory = await authed(
      'get',
      `/api/reports/margins?categoryId=${category._id}`,
      accessToken,
    ).expect(200);
    expect(byCategory.body.data.products).toHaveLength(1);
  });
});

describe('GET /api/reports/delivery-charges', () => {
  it('adds up delivery sold at the till, less refunds, without voids or other products', async () => {
    const { accessToken } = await loginAs('manager');
    const delivery = await createProduct({
      name: 'DELIVERY CHARGES',
      unitType: 'piece',
      salePrice: 5000,
      stock: { shop: 100 },
    });
    const soap = await createProduct({
      name: 'Delivery soap',
      unitType: 'piece',
      salePrice: 10_000,
      stock: { shop: 100 },
    });
    const line = (product, count) => ({ productId: product.id, quantity: count });
    const bill = (items, expectedTotal) => sell(accessToken, { items, expectedTotal });

    await bill([line(soap, 1)], 10_000);
    const both = await bill([line(soap, 1), line(delivery, 2)], 20_000);
    const refunded = await bill([line(delivery, 3)], 15_000);
    await authed('post', `/api/sales/${refunded.id}/returns`, accessToken)
      .send({
        items: [{ lineId: refunded.items[0].id, quantity: 1, restock: true }],
        reason: 'Came to the shop',
      })
      .expect(201);
    const voided = await bill([line(delivery, 1)], 5000);
    await authed('post', `/api/sales/${voided.id}/void`, accessToken)
      .send({ reason: 'Mistake' })
      .expect(200);

    const get = async (query = '') =>
      (await authed('get', `/api/reports/delivery-charges${query}`, accessToken).expect(200)).body
        .data;
    const report = await get();
    expect(report.totals).toEqual({
      all: { count: 2, amount: 20_000 },
      till: { count: 2, amount: 20_000 },
      shopRider: { count: 0, amount: 0 },
      shop365Rider: { count: 0, amount: 0 },
    });
    expect(report.charges).toMatchObject([
      { saleId: refunded.id, source: 'till', amount: 10_000, cashierName: 'Test manager' },
      { saleId: both.id, source: 'till', amount: 10_000, onlineNumber: null, riderName: null },
    ]);

    const secondPage = await get('?source=till&page=2&limit=1');
    expect(secondPage.charges.map((row) => row.saleId)).toEqual([both.id]);
    expect(secondPage.pagination).toEqual({ page: 2, limit: 1, total: 2, totalPages: 2 });

    const online = await get('?source=shopRider');
    expect(online.charges).toEqual([]);
    expect(online.totals.all.count).toBe(2);
    await authed('get', '/api/reports/delivery-charges?source=bike', accessToken).expect(400);
  });
});
