const crypto = require('node:crypto');
const { Types } = require('mongoose');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { Sale } = require('../../src/models/Sale');
const { Settings } = require('../../src/models/Settings');
const { StockBatch } = require('../../src/models/StockBatch');
const { Supplier } = require('../../src/models/Supplier');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const REPORTS = ['sales-summary', 'top-products', 'stock-value', 'supplier-payables'];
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

  it.each(['top-products', 'stock-value', 'supplier-payables'])(
    'rejects a cashier from %s with 403',
    async (report) => {
      const { accessToken } = await loginAs('cashier');

      const response = await authed('get', `/api/reports/${report}`, accessToken).expect(403);

      expect(response.body.error.code).toBe('FORBIDDEN');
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
    for (const report of ['top-products', 'stock-value', 'supplier-payables']) {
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
      byCashier: [
        { cashier: { id: other.user.id, name: 'Other cashier' }, saleCount: 1, netSales: 170_000 },
        { cashier: { id: cashier.user.id, name: 'Test cashier' }, saleCount: 1, netSales: 60_000 },
      ],
      byDay: [
        { date: '2026-03-01', saleCount: 1, netSales: 60_000 },
        { date: '2026-03-02', saleCount: 1, netSales: 170_000 },
      ],
    });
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

  it('shows a cashier only their own sales, without profit', async () => {
    const { cashier, other } = await seedDataset();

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
      byDay: [{ date: '2026-03-01', saleCount: 1, netSales: 60_000 }],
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
      byCashier: [],
      byDay: [],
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
