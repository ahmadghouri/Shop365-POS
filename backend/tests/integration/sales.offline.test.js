const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { AuditLog } = require('../../src/models/AuditLog');
const { Sale } = require('../../src/models/Sale');
const { Stock } = require('../../src/models/Stock');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const DAY_MS = 24 * 60 * 60 * 1000;
const UNKNOWN_ID = '64b000000000000000000000';
const OFFLINE_NO = 'OFF-K7Q2-000001';

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

const isoAgo = (ms) => new Date(Date.now() - ms).toISOString();

/** The shop's (Asia/Karachi) calendar day of an instant, as `YYYY-MM-DD`. */
const shopDay = (iso) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date(iso));

/** Syncs an offline sale sold two days ago, paid exactly by default. */
const syncSale = (token, body) =>
  authed('post', '/api/sales/offline', token).send({
    clientRequestId: crypto.randomUUID(),
    offlineNo: OFFLINE_NO,
    soldAt: isoAgo(2 * DAY_MS),
    cashReceived: body.expectedTotal,
    ...body,
  });

/** Syncs an offline return made three days ago. */
const syncReturn = (token, body) =>
  authed('post', '/api/sales/returns/offline', token).send({
    clientRequestId: crypto.randomUUID(),
    returnedAt: isoAgo(3 * DAY_MS),
    ...body,
  });

const stockAt = async (product, location) =>
  (await Stock.findOne({ product: product._id, location }).lean()).quantity;

const summaryFor = (token, day) =>
  authed('get', `/api/reports/sales-summary?dateFrom=${day}&dateTo=${day}`, token)
    .expect(200)
    .then((response) => response.body.data.summary);

/** Surf now sells at Rs 300 a pack, the promo pack at Rs 275. */
const createSurf = ({ shop = 20, ...overrides } = {}) =>
  createProduct({
    name: 'Excel Surf',
    unitType: 'piece',
    salePrice: 30_000,
    avgCost: 25_000,
    units: [
      { label: 'Regular', quantity: 1 },
      { label: 'Promo', quantity: 1, priceOverride: 27_500 },
    ],
    stock: { warehouse: 0, shop },
    ...overrides,
  });

/** Daal now sells at Rs 500 per kg. */
const createDaal = (overrides = {}) =>
  createProduct({
    name: 'Daal Chana',
    unitType: 'weight',
    salePrice: 50_000,
    avgCost: 40_000,
    units: [],
    stock: { warehouse: 0, shop: 10_000 },
    ...overrides,
  });

const byRate = (product, quantity, unitPrice) => ({
  productId: String(product._id),
  quantity,
  unitPrice,
});

const byUnit = (product, label, count, unitPrice) => ({
  productId: String(product._id),
  unitId: String(product.units.find((unit) => unit.label === label)._id),
  count,
  unitPrice,
});

describe('offline sync access', () => {
  it.each(['/api/sales/offline', '/api/sales/returns/offline'])(
    'rejects %s without a token',
    async (path) => {
      await request(app).post(path).send({}).expect(401);
    },
  );

  it('lets a cashier sync a sale but not an offline return', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    await syncSale(accessToken, { items: [byRate(surf, 1, 30_000)], expectedTotal: 30_000 }).expect(
      201,
    );
    const refused = await syncReturn(accessToken, {
      items: [byRate(surf, 1, 30_000)],
      expectedTotal: 30_000,
    }).expect(403);

    expect(refused.body.error.code).toBe('PERMISSION_DENIED');
    expect(await stockAt(surf, 'shop')).toBe(19);
  });
});

describe('POST /api/sales/offline', () => {
  it("keeps the till's old prices and sale time, with the next invoice number", async () => {
    const manager = await loginAs('manager');
    const surf = await createSurf({ shop: 2 });
    const daal = await createDaal();
    const soldAt = isoAgo(2 * DAY_MS);

    // Rs 280 x2 + promo Rs 250 + 500 g at Rs 480/kg = Rs 1050.
    const response = await syncSale(manager.accessToken, {
      soldAt,
      items: [byRate(surf, 2, 28_000), byUnit(surf, 'Promo', 1, 25_000), byRate(daal, 500, 48_000)],
      expectedTotal: 105_000,
      cashReceived: 110_000,
    }).expect(201);

    const { sale, stock } = response.body.data;
    expect(sale).toMatchObject({
      invoiceNo: 'INV-000001',
      offlineNo: OFFLINE_NO,
      subtotal: 105_000,
      total: 105_000,
      paymentMethod: 'cash',
      cashReceived: 110_000,
      change: 5_000,
      status: 'completed',
      customer: null,
      createdAt: soldAt,
    });
    expect(sale.syncedAt).toEqual(expect.any(String));
    expect(sale.items).toMatchObject([
      { quantity: 2, unitPrice: 28_000, lineTotal: 56_000 },
      { unitLabel: 'Promo', count: 1, quantity: 1, unitPrice: 25_000, lineTotal: 25_000 },
      { quantity: 500, unitPrice: 48_000, lineTotal: 24_000 },
    ]);
    // Never refused for stock: the third pack comes from the warehouse, below zero.
    expect(stock).toHaveLength(2);
    expect(stock).toEqual(
      expect.arrayContaining([
        { productId: String(surf._id), shopQuantity: 0 },
        { productId: String(daal._id), shopQuantity: 9500 },
      ]),
    );
    expect(await stockAt(surf, 'warehouse')).toBe(-1);

    const stored = await Sale.findById(sale.id).lean();
    expect(stored.createdAt.toISOString()).toBe(soldAt);
    expect(stored.syncedAt.getTime()).toBeGreaterThan(stored.createdAt.getTime());
    expect(await summaryFor(manager.accessToken, shopDay(soldAt))).toMatchObject({
      saleCount: 1,
      netSales: 105_000,
    });
  });

  it('audits the lines sold at another price once per sale, and nothing when all match', async () => {
    const manager = await loginAs('manager');
    const surf = await createSurf();
    const daal = await createDaal();

    const changed = await syncSale(manager.accessToken, {
      items: [
        byRate(surf, 1, 28_000),
        byUnit(surf, 'Regular', 1, 30_000),
        byUnit(surf, 'Promo', 1, 25_000),
        byRate(daal, 1000, 50_000),
      ],
      expectedTotal: 133_000,
    }).expect(201);
    await syncSale(manager.accessToken, {
      offlineNo: 'OFF-K7Q2-000002',
      items: [byRate(surf, 1, 30_000), byUnit(surf, 'Promo', 1, 27_500)],
      expectedTotal: 57_500,
    }).expect(201);

    const entries = await AuditLog.find({ action: 'sale.offline_price' }).lean();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actorName: 'Test manager',
      entityType: 'sale',
      entityLabel: 'INV-000001',
      changes: [
        { field: 'Excel Surf', from: 30_000, to: 28_000 },
        { field: 'Excel Surf Promo', from: 27_500, to: 25_000 },
      ],
    });
    expect(String(entries[0].entityId)).toBe(changed.body.data.sale.id);
  });

  it("keeps today's regular price only on offer unit lines charged below it", async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    // Regular sold at Rs 280 before the rate rose to Rs 300 is not an offer.
    const response = await syncSale(accessToken, {
      items: [
        byUnit(surf, 'Promo', 1, 25_000),
        byUnit(surf, 'Regular', 1, 28_000),
        byRate(surf, 1, 28_000),
      ],
      expectedTotal: 81_000,
    }).expect(201);

    expect(response.body.data.sale.items.map((item) => item.regularPrice)).toEqual([
      30_000,
      null,
      null,
    ]);
  });

  it('rejects a total the lines do not add up to with TOTAL_MISMATCH and writes nothing', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await syncSale(accessToken, {
      items: [byRate(surf, 2, 28_000)],
      expectedTotal: 60_000,
    }).expect(400);

    expect(response.body.error).toMatchObject({ code: 'TOTAL_MISMATCH', details: { total: 56_000 } });
    expect(await Sale.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments()).toBe(0);
    expect(await stockAt(surf, 'shop')).toBe(20);
  });

  it('replays a retried sync with 200 and the same sale, taking stock once', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();
    const body = {
      clientRequestId: crypto.randomUUID(),
      items: [byRate(surf, 2, 28_000)],
      expectedTotal: 56_000,
    };

    const first = await syncSale(accessToken, body).expect(201);
    const second = await syncSale(accessToken, body).expect(200);

    expect(second.body.data.sale.id).toBe(first.body.data.sale.id);
    expect(second.body.data.stock).toEqual([{ productId: String(surf._id), shopQuantity: 18 }]);
    expect(await stockAt(surf, 'shop')).toBe(18);
  });

  it('returns the sale a normal checkout already recorded with the same request id', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();
    const clientRequestId = crypto.randomUUID();
    const online = await authed('post', '/api/sales', accessToken)
      .send({
        clientRequestId,
        items: [{ productId: String(surf._id), quantity: 1 }],
        expectedTotal: 30_000,
        cashReceived: 30_000,
      })
      .expect(201);

    const synced = await syncSale(accessToken, {
      clientRequestId,
      items: [byRate(surf, 1, 30_000)],
      expectedTotal: 30_000,
    }).expect(200);

    expect(synced.body.data.sale).toMatchObject({
      id: online.body.data.sale.id,
      invoiceNo: 'INV-000001',
      offlineNo: null,
      syncedAt: null,
    });
    expect(await Sale.countDocuments()).toBe(1);
    expect(await stockAt(surf, 'shop')).toBe(19);
  });

  it('rejects an offline number another request already synced with OFFLINE_NO_TAKEN', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();
    const cart = { items: [byRate(surf, 1, 30_000)], expectedTotal: 30_000 };
    await syncSale(accessToken, cart).expect(201);

    const response = await syncSale(accessToken, cart).expect(409);

    expect(response.body.error.code).toBe('OFFLINE_NO_TAKEN');
    expect(await Sale.countDocuments()).toBe(1);
    expect(await stockAt(surf, 'shop')).toBe(19);
  });

  it.each([
    ['a sale time over 5 minutes ahead', { soldAt: isoAgo(-10 * 60 * 1000) }, 'soldAt'],
    ['a sale time over 30 days ago', { soldAt: isoAgo(31 * DAY_MS) }, 'soldAt'],
    ['a sale date without a time', { soldAt: '2026-12-01' }, 'soldAt'],
    ['a lower case offline number', { offlineNo: 'off-k7q2-000001' }, 'offlineNo'],
    ['a line without its price', { items: [{ productId: UNKNOWN_ID, quantity: 1 }] }, 'items.0'],
    ['a payment method', { paymentMethod: 'card' }, ''],
  ])('rejects %s with 400', async (_label, change, field) => {
    const { accessToken } = await loginAs('cashier');

    const response = await syncSale(accessToken, {
      items: [{ productId: UNKNOWN_ID, quantity: 1, unitPrice: 30_000 }],
      expectedTotal: 30_000,
      ...change,
    }).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
    expect(await Sale.countDocuments()).toBe(0);
  });

  it('accepts a product deactivated since, but not a missing product or unit', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf({ isActive: false });

    await syncSale(accessToken, { items: [byRate(surf, 1, 30_000)], expectedTotal: 30_000 }).expect(
      201,
    );
    const missing = await syncSale(accessToken, {
      offlineNo: 'OFF-K7Q2-000002',
      items: [{ productId: UNKNOWN_ID, quantity: 1, unitPrice: 30_000 }],
      expectedTotal: 30_000,
    }).expect(400);
    const noUnit = await syncSale(accessToken, {
      offlineNo: 'OFF-K7Q2-000003',
      items: [{ productId: String(surf._id), unitId: UNKNOWN_ID, count: 1, unitPrice: 30_000 }],
      expectedTotal: 30_000,
    }).expect(400);

    expect(missing.body.error).toMatchObject({
      code: 'PRODUCT_UNAVAILABLE',
      details: [{ productId: UNKNOWN_ID }],
    });
    expect(noUnit.body.error.code).toBe('UNIT_NOT_FOUND');
    expect(await Sale.countDocuments()).toBe(1);
  });

  it("applies the cashier's discount cap and needs enough cash", async () => {
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    const surf = await createSurf();
    const discounted = { items: [byRate(surf, 1, 30_000)], discount: 1000, expectedTotal: 29_000 };

    const capped = await syncSale(cashier.accessToken, discounted).expect(400);
    const short = await syncSale(cashier.accessToken, {
      items: [byRate(surf, 1, 30_000)],
      expectedTotal: 30_000,
      cashReceived: 29_900,
    }).expect(400);
    await syncSale(manager.accessToken, discounted).expect(201);

    expect(capped.body.error.code).toBe('DISCOUNT_NOT_ALLOWED');
    expect(short.body.error.code).toBe('CASH_INSUFFICIENT');
    expect(await Sale.countDocuments()).toBe(1);
  });
  it('keeps an item discount and its cashier limit', async () => {
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    const surf = await createSurf();
    const line = { ...byRate(surf, 2, 30_000), discount: 2000 };

    const capped = await syncSale(cashier.accessToken, { items: [line], expectedTotal: 58_000 }).expect(400);
    const synced = await syncSale(manager.accessToken, { items: [line], expectedTotal: 58_000 }).expect(201);

    expect(capped.body.error.code).toBe('DISCOUNT_NOT_ALLOWED');
    expect(synced.body.data.sale.items[0]).toMatchObject({ discount: 2000, lineTotal: 58_000 });
  });

  it('syncs a paid bill whose discount is below the cost now', async () => {
    const manager = await loginAs('manager');
    const surf = await createSurf();

    await syncSale(manager.accessToken, {
      items: [{ ...byRate(surf, 1, 30_000), discount: 10_000 }],
      expectedTotal: 20_000,
    }).expect(201);
  });

  it('refuses an item discount on an offline return', async () => {
    const manager = await loginAs('manager');
    const surf = await createSurf();

    await syncReturn(manager.accessToken, {
      items: [{ ...byRate(surf, 1, 30_000), discount: 100 }],
      expectedTotal: 30_000,
    }).expect(400);
  });
});

describe('POST /api/sales/returns/offline', () => {
  it("refunds at the till's prices, dated when the return was made", async () => {
    const manager = await loginAs('manager');
    const surf = await createSurf();
    const daal = await createDaal({ isActive: false });
    const returnedAt = isoAgo(3 * DAY_MS);

    // Rs 280 x2 + 250 g at Rs 480/kg = Rs 680.
    const response = await syncReturn(manager.accessToken, {
      returnedAt,
      items: [byRate(surf, 2, 28_000), byRate(daal, 250, 48_000)],
      expectedTotal: 68_000,
    }).expect(201);

    const { sale } = response.body.data;
    expect(sale).toMatchObject({
      invoiceNo: 'RFD-000001',
      status: 'return',
      total: 68_000,
      offlineNo: null,
      createdAt: returnedAt,
    });
    expect(sale.items).toMatchObject([
      { quantity: 2, unitPrice: 28_000, lineTotal: 56_000 },
      { quantity: 250, unitPrice: 48_000, lineTotal: 12_000 },
    ]);
    expect(sale.returns).toEqual([
      expect.objectContaining({ refundTotal: 68_000, createdAt: returnedAt }),
    ]);
    expect(await stockAt(surf, 'shop')).toBe(22);
    expect(await stockAt(daal, 'shop')).toBe(10_250);
    expect(await summaryFor(manager.accessToken, shopDay(returnedAt))).toMatchObject({
      saleCount: 0,
      refunds: 68_000,
    });
    expect(await summaryFor(manager.accessToken, shopDay(new Date().toISOString()))).toMatchObject({
      refunds: 0,
    });
  });

  it('rejects a total the lines do not add up to with TOTAL_MISMATCH and writes nothing', async () => {
    const manager = await loginAs('manager');
    const surf = await createSurf();

    const response = await syncReturn(manager.accessToken, {
      items: [byRate(surf, 2, 28_000)],
      expectedTotal: 60_000,
    }).expect(400);

    expect(response.body.error).toMatchObject({ code: 'TOTAL_MISMATCH', details: { total: 56_000 } });
    expect(await Sale.countDocuments()).toBe(0);
    expect(await stockAt(surf, 'shop')).toBe(20);
  });

  it('replays a retried sync without restocking twice', async () => {
    const manager = await loginAs('manager');
    const surf = await createSurf();
    const body = {
      clientRequestId: crypto.randomUUID(),
      items: [byRate(surf, 2, 28_000)],
      expectedTotal: 56_000,
    };

    const first = await syncReturn(manager.accessToken, body).expect(201);
    const second = await syncReturn(manager.accessToken, body).expect(200);

    expect(second.body.data.sale.id).toBe(first.body.data.sale.id);
    expect(await stockAt(surf, 'shop')).toBe(22);
  });
});

describe('GET /api/sales with an offline number', () => {
  it('finds a synced sale by its exact offline number, in any letter case', async () => {
    const manager = await loginAs('manager');
    const surf = await createSurf();
    const soldAt = isoAgo(5 * DAY_MS);
    const synced = await syncSale(manager.accessToken, {
      soldAt,
      items: [byRate(surf, 1, 30_000)],
      expectedTotal: 30_000,
    }).expect(201);
    await authed('post', '/api/sales', manager.accessToken)
      .send({
        clientRequestId: crypto.randomUUID(),
        items: [{ productId: String(surf._id), quantity: 1 }],
        expectedTotal: 30_000,
        cashReceived: 30_000,
      })
      .expect(201);
    const list = (query) =>
      authed('get', `/api/sales?${query}`, manager.accessToken)
        .expect(200)
        .then((response) => response.body.data.sales);

    const found = await list('search=off-k7q2-000001');
    const partial = await list('search=OFF-K7Q2');
    const onSaleDay = await list(`dateFrom=${shopDay(soldAt)}&dateTo=${shopDay(soldAt)}`);

    expect(found).toEqual([
      expect.objectContaining({
        id: synced.body.data.sale.id,
        invoiceNo: 'INV-000001',
        offlineNo: OFFLINE_NO,
        createdAt: soldAt,
      }),
    ]);
    expect(partial).toEqual([]);
    expect(onSaleDay.map((sale) => sale.id)).toEqual([synced.body.data.sale.id]);
  });
});
