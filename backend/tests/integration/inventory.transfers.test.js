const crypto = require('node:crypto');
const { Types } = require('mongoose');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { Counter } = require('../../src/models/Counter');
const { Stock } = require('../../src/models/Stock');
const { StockBatch } = require('../../src/models/StockBatch');
const { StockMovement } = require('../../src/models/StockMovement');
const { StockTransfer } = require('../../src/models/StockTransfer');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

/** Posts a warehouse-to-shop transfer unless the body says otherwise. */
const transfer = (token, body) =>
  authed('post', '/api/inventory/transfers', token).send({
    clientRequestId: crypto.randomUUID(),
    from: 'warehouse',
    to: 'shop',
    ...body,
  });

const line = (product, quantity) => ({ productId: String(product._id), quantity });

const stockAt = async (product, location) =>
  (await Stock.findOne({ product: product._id, location }).lean()).quantity;

describe('POST /api/inventory/transfers', () => {
  it('moves stock and records paired movements under a TRF number', async () => {
    const manager = await loginAs('manager');
    const daal = await createProduct({ stock: { warehouse: 5000, shop: 200 } });
    const ketchup = await createProduct({
      name: 'Ketchup',
      unitType: 'piece',
      salePrice: 25_000,
      stock: { warehouse: 24 },
    });

    const response = await transfer(manager.accessToken, {
      items: [line(daal, 3000), line(ketchup, 12)],
      note: ' For the weekend ',
    }).expect(201);

    const created = response.body.data.transfer;
    expect(created).toEqual({
      id: expect.any(String),
      transferNumber: 'TRF-000001',
      from: 'warehouse',
      to: 'shop',
      items: [
        { productId: String(daal._id), productName: 'Daal Mash', unitType: 'weight', quantity: 3000 },
        { productId: String(ketchup._id), productName: 'Ketchup', unitType: 'piece', quantity: 12 },
      ],
      note: 'For the weekend',
      createdBy: { id: manager.user.id, name: 'Test manager' },
      createdAt: expect.any(String),
    });

    expect(await stockAt(daal, 'warehouse')).toBe(2000);
    expect(await stockAt(daal, 'shop')).toBe(3200);
    expect(await stockAt(ketchup, 'warehouse')).toBe(12);
    expect(await stockAt(ketchup, 'shop')).toBe(12);

    const movements = await StockMovement.find({ product: daal._id }).sort({ type: 1 }).lean();
    expect(movements).toMatchObject([
      { type: 'transfer_in', location: 'shop', quantity: 3000, balanceAfter: 3200 },
      { type: 'transfer_out', location: 'warehouse', quantity: -3000, balanceAfter: 2000 },
    ]);
    for (const movement of movements) {
      expect(movement.ref).toEqual({ kind: 'transfer', id: expect.anything() });
      expect(String(movement.ref.id)).toBe(created.id);
    }

    const second = await transfer(manager.accessToken, { items: [line(daal, 1)] }).expect(201);
    expect(second.body.data.transfer.transferNumber).toBe('TRF-000002');
  });

  it('moves stock from the shop back to the warehouse', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct({ stock: { shop: 800 } });

    await transfer(accessToken, { from: 'shop', to: 'warehouse', items: [line(product, 300)] }).expect(
      201,
    );

    expect(await stockAt(product, 'shop')).toBe(500);
    expect(await stockAt(product, 'warehouse')).toBe(300);
  });

  it('moves the consumed batches to the destination with their expiry dates', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct();
    const stockIn = (quantity, expiryDate) =>
      authed('post', '/api/inventory/adjustments', accessToken)
        .send({
          clientRequestId: crypto.randomUUID(),
          productId: String(product._id),
          location: 'warehouse',
          mode: 'delta',
          quantity,
          reason: 'stock_in',
          ...(expiryDate ? { expiryDate } : {}),
        })
        .expect(201);
    await stockIn(1000, '2030-01-10');
    await stockIn(2000, '2030-01-20');
    await stockIn(2000);

    const response = await transfer(accessToken, { items: [line(product, 2500)] }).expect(201);

    const batches = (location) =>
      StockBatch.find({ product: product._id, location }).sort({ expiryDate: 1 }).lean();
    expect(await batches('warehouse')).toMatchObject([
      { expiryDate: new Date('2030-01-10'), quantity: 0 },
      { expiryDate: new Date('2030-01-20'), quantity: 500 },
    ]);
    const shopBatches = await batches('shop');
    expect(shopBatches).toMatchObject([
      { expiryDate: new Date('2030-01-10'), quantity: 1000 },
      { expiryDate: new Date('2030-01-20'), quantity: 1500 },
    ]);
    for (const batch of shopBatches) {
      expect(batch.ref.kind).toBe('transfer');
      expect(String(batch.ref.id)).toBe(response.body.data.transfer.id);
    }
  });

  it('rejects a short item with INSUFFICIENT_STOCK and makes no partial writes', async () => {
    const { accessToken } = await loginAs('manager');
    const daal = await createProduct({ stock: { warehouse: 5000 } });
    const rice = await createProduct({ name: 'Rice', stock: { warehouse: 100 } });

    const response = await transfer(accessToken, {
      items: [line(daal, 1000), line(rice, 150)],
    }).expect(409);

    expect(response.body.error).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: [
        {
          productId: String(rice._id),
          productName: 'Rice',
          location: 'warehouse',
          requested: 150,
          available: 100,
        },
      ],
    });
    expect(await stockAt(daal, 'warehouse')).toBe(5000);
    expect(await stockAt(daal, 'shop')).toBe(0);
    expect(await stockAt(rice, 'warehouse')).toBe(100);
    expect(await StockMovement.countDocuments()).toBe(0);
    expect(await StockTransfer.countDocuments()).toBe(0);
    expect(await Counter.countDocuments({ _id: 'transfer' })).toBe(0);
  });

  it('lets only one of two concurrent transfers of the same stock succeed', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct({ stock: { warehouse: 1000 } });

    const responses = await Promise.all([
      transfer(accessToken, { items: [line(product, 1000)] }),
      transfer(accessToken, { items: [line(product, 1000)] }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await stockAt(product, 'warehouse')).toBe(0);
    expect(await stockAt(product, 'shop')).toBe(1000);
    expect(await StockTransfer.countDocuments()).toBe(1);
    expect(await StockMovement.countDocuments()).toBe(2);
  });

  it('rejects the same location for both ends', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct({ stock: { shop: 100 } });

    const response = await transfer(accessToken, {
      from: 'shop',
      to: 'shop',
      items: [line(product, 10)],
    }).expect(400);

    expect(response.body.error.code).toBe('SAME_LOCATION');
  });

  it('rejects a product listed twice, whatever the id letter case', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct({ name: 'Ghee', stock: { warehouse: 100 } });
    const id = String(product._id);

    const response = await transfer(accessToken, {
      items: [
        { productId: id, quantity: 10 },
        { productId: id.toUpperCase(), quantity: 5 },
      ],
    }).expect(400);

    expect(response.body.error).toMatchObject({
      code: 'DUPLICATE_ITEMS',
      details: [{ productId: id }],
    });
    expect(await stockAt(product, 'warehouse')).toBe(100);
  });

  it('rejects shop-only products in either direction', async () => {
    const { accessToken } = await loginAs('manager');
    const daal = await createProduct({ stock: { warehouse: 100 } });
    const beef = await createProduct({ name: 'Beef', shopOnly: true, stock: { shop: 5000 } });

    const toShop = await transfer(accessToken, { items: [line(daal, 10), line(beef, 10)] }).expect(
      400,
    );
    expect(toShop.body.error).toMatchObject({
      code: 'SHOP_ONLY_PRODUCT',
      details: [{ productId: String(beef._id), productName: 'Beef' }],
    });

    const toWarehouse = await transfer(accessToken, {
      from: 'shop',
      to: 'warehouse',
      items: [line(beef, 10)],
    }).expect(400);
    expect(toWarehouse.body.error.code).toBe('SHOP_ONLY_PRODUCT');

    expect(await stockAt(daal, 'warehouse')).toBe(100);
    expect(await stockAt(beef, 'shop')).toBe(5000);
  });

  it('rejects unknown products and lists their ids', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct({ stock: { warehouse: 100 } });
    const missingId = 'b'.repeat(24);

    const response = await transfer(accessToken, {
      items: [line(product, 10), { productId: missingId, quantity: 1 }],
    }).expect(400);

    expect(response.body.error).toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
      details: [{ productId: missingId }],
    });
    expect(await stockAt(product, 'warehouse')).toBe(100);
  });

  it.each([
    ['a missing request id', { clientRequestId: undefined }, 'clientRequestId'],
    ['an unknown location', { to: 'store' }, 'to'],
    ['no items', { items: [] }, 'items'],
    ['more than 200 items', { items: Array.from({ length: 201 }, () => ({ productId: 'a'.repeat(24), quantity: 1 })) }, 'items'],
    ['a zero quantity', { items: [{ productId: 'a'.repeat(24), quantity: 0 }] }, 'items.0.quantity'],
    ['a fractional quantity', { items: [{ productId: 'a'.repeat(24), quantity: 0.5 }] }, 'items.0.quantity'],
    ['an invalid product id', { items: [{ productId: 'nope', quantity: 1 }] }, 'items.0.productId'],
    ['an unknown item field', { items: [{ productId: 'a'.repeat(24), quantity: 1, price: 5 }] }, 'items.0'],
    ['a note over 500 characters', { note: 'x'.repeat(501), items: [{ productId: 'a'.repeat(24), quantity: 1 }] }, 'note'],
  ])('rejects %s', async (_, body, field) => {
    const { accessToken } = await loginAs('manager');

    const response = await transfer(accessToken, body).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details.map((detail) => detail.field)).toContain(field);
  });

  it('accepts a 200-line body over the global 10kb limit', async () => {
    const { accessToken } = await loginAs('manager');
    const items = Array.from({ length: 200 }, (_, index) => ({
      productId: String(index + 1).padStart(24, '0'),
      quantity: 1_000_000,
    }));

    // Unknown ids prove the request got past the body parser and validation.
    const response = await transfer(accessToken, { items }).expect(400);
    expect(response.body.error.code).toBe('PRODUCT_NOT_FOUND');
    expect(response.body.error.details).toHaveLength(200);
  });

  describe('idempotency', () => {
    it('replays the same request id with 200 and moves stock once', async () => {
      const { accessToken } = await loginAs('manager');
      const product = await createProduct({ stock: { warehouse: 1000 } });
      const body = { clientRequestId: crypto.randomUUID(), items: [line(product, 400)] };

      const first = await transfer(accessToken, body).expect(201);
      const replay = await transfer(accessToken, body).expect(200);

      expect(replay.body.data).toEqual(first.body.data);
      expect(await stockAt(product, 'warehouse')).toBe(600);
      expect(await StockTransfer.countDocuments()).toBe(1);
    });

    it("rejects another user's request id with 409", async () => {
      const manager = await loginAs('manager');
      const other = await loginAs('manager', 'other.manager@example.com');
      const product = await createProduct({ stock: { warehouse: 1000 } });
      const body = { clientRequestId: crypto.randomUUID(), items: [line(product, 400)] };

      await transfer(manager.accessToken, body).expect(201);
      const response = await transfer(other.accessToken, body).expect(409);

      expect(response.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await stockAt(product, 'warehouse')).toBe(600);
    });
  });
});

describe('GET /api/inventory/transfers', () => {
  /** Creates a transfer and moves its creation time to `createdAt`. */
  async function transferAt(token, body, createdAt) {
    const response = await transfer(token, body).expect(201);
    const { id } = response.body.data.transfer;
    await StockTransfer.collection.updateOne(
      { _id: new Types.ObjectId(id) },
      { $set: { createdAt: new Date(createdAt) } },
    );
    return id;
  }

  it('lists transfers newest first with pagination', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct({ stock: { warehouse: 1000, shop: 1000 } });
    const older = await transferAt(accessToken, { items: [line(product, 1)] }, '2026-03-01T08:00:00Z');
    const newer = await transferAt(accessToken, { items: [line(product, 2)] }, '2026-03-02T08:00:00Z');

    const response = await authed('get', '/api/inventory/transfers', accessToken).expect(200);
    expect(response.body.data.transfers.map((item) => item.id)).toEqual([newer, older]);
    expect(response.body.data.transfers[0]).toMatchObject({
      transferNumber: 'TRF-000002',
      createdBy: { name: 'Test manager' },
    });
    expect(response.body.data.pagination).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });

    const page2 = await authed('get', '/api/inventory/transfers?limit=1&page=2', accessToken);
    expect(page2.body.data.transfers.map((item) => item.id)).toEqual([older]);
  });

  it('filters by source location and by shop-timezone dates', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct({ stock: { warehouse: 1000, shop: 1000 } });
    // 23:59 and 00:00 in Asia/Karachi (UTC+5).
    const lateMarch10 = await transferAt(
      accessToken,
      { items: [line(product, 1)] },
      '2026-03-10T18:59:00Z',
    );
    const earlyMarch11 = await transferAt(
      accessToken,
      { from: 'shop', to: 'warehouse', items: [line(product, 1)] },
      '2026-03-10T19:00:00Z',
    );

    const fromShop = await authed('get', '/api/inventory/transfers?from=shop', accessToken);
    expect(fromShop.body.data.transfers.map((item) => item.id)).toEqual([earlyMarch11]);

    const march10 = await authed(
      'get',
      '/api/inventory/transfers?dateFrom=2026-03-10&dateTo=2026-03-10',
      accessToken,
    );
    expect(march10.body.data.transfers.map((item) => item.id)).toEqual([lateMarch10]);

    const fromMarch11 = await authed(
      'get',
      '/api/inventory/transfers?dateFrom=2026-03-11',
      accessToken,
    );
    expect(fromMarch11.body.data.transfers.map((item) => item.id)).toEqual([earlyMarch11]);
  });

  it.each(['from=store', 'dateFrom=2026-13-01', 'dateFrom=2026-03-02&dateTo=2026-03-01', 'limit=101', 'unknown=1'])(
    'rejects ?%s',
    async (query) => {
      const { accessToken } = await loginAs('manager');
      const response = await authed('get', `/api/inventory/transfers?${query}`, accessToken);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    },
  );
});

describe('GET /api/inventory/transfers/:transferId', () => {
  it('returns one transfer', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct({ stock: { warehouse: 100 } });
    const created = await transfer(accessToken, { items: [line(product, 40)] }).expect(201);
    const { id } = created.body.data.transfer;

    const response = await authed('get', `/api/inventory/transfers/${id}`, accessToken).expect(200);

    expect(response.body.data.transfer).toEqual(created.body.data.transfer);
  });

  it('returns 404 for an unknown transfer and 400 for an invalid id', async () => {
    const { accessToken } = await loginAs('manager');

    const missing = await authed('get', `/api/inventory/transfers/${'c'.repeat(24)}`, accessToken);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('TRANSFER_NOT_FOUND');

    const invalid = await authed('get', '/api/inventory/transfers/not-an-id', accessToken);
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });
});
