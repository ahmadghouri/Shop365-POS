const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { Product } = require('../../src/models/Product');
const { Stock } = require('../../src/models/Stock');
const { StockBatch } = require('../../src/models/StockBatch');
const { StockMovement } = require('../../src/models/StockMovement');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

/** Posts an adjustment in delta mode unless the body says otherwise. */
const adjust = (token, body) =>
  authed('post', '/api/inventory/adjustments', token).send({
    clientRequestId: crypto.randomUUID(),
    mode: 'delta',
    ...body,
  });

const stockAt = async (product, location) =>
  (await Stock.findOne({ product: product._id, location }).lean()).quantity;

const costsOf = (product) => Product.findById(product._id, 'avgCost lastCost').lean();

describe('inventory access control', () => {
  const routes = [
    ['get', '/api/inventory/movements'],
    ['post', '/api/inventory/adjustments'],
    ['get', '/api/inventory/batches'],
    ['get', '/api/inventory/transfers'],
    ['post', '/api/inventory/transfers'],
    ['get', `/api/inventory/transfers/${'a'.repeat(24)}`],
  ];

  it.each(routes)('rejects %s %s without a token', async (method, path) => {
    const response = await request(app)[method](path).send({}).expect(401);
    expect(response.body.error.code).toBe('AUTH_REQUIRED');
  });

  it.each(routes)('rejects a cashier on %s %s with 403', async (method, path) => {
    const { accessToken } = await loginAs('cashier');
    const response = await authed(method, path, accessToken).send({}).expect(403);
    expect(response.body.error.code).toBe('PERMISSION_DENIED');
  });

  it('does not change stock for a cashier', async () => {
    const product = await createProduct();
    const { accessToken } = await loginAs('cashier');

    await adjust(accessToken, {
      productId: String(product._id),
      location: 'shop',
      quantity: 1000,
      reason: 'stock_in',
    }).expect(403);

    expect(await stockAt(product, 'shop')).toBe(0);
    expect(await StockMovement.countDocuments()).toBe(0);
  });

  it.each(['manager', 'super_admin'])('lets the %s role view and adjust stock', async (role) => {
    const product = await createProduct();
    const { accessToken } = await loginAs(role);

    await authed('get', '/api/inventory/movements', accessToken).expect(200);
    await adjust(accessToken, {
      productId: String(product._id),
      location: 'shop',
      quantity: 1000,
      reason: 'stock_in',
    }).expect(201);
  });
});

describe('POST /api/inventory/adjustments', () => {
  it('adds stock in delta mode and returns the movement and the new balance', async () => {
    const manager = await loginAs('manager');
    const product = await createProduct({ stock: { warehouse: 2000 } });

    const response = await adjust(manager.accessToken, {
      productId: String(product._id),
      location: 'warehouse',
      quantity: 5000,
      reason: 'stock_in',
      note: '  Extra delivery  ',
    }).expect(201);

    expect(response.body.data).toEqual({
      movement: {
        id: expect.any(String),
        product: { id: String(product._id), name: 'Daal Mash' },
        location: 'warehouse',
        type: 'adjustment',
        quantity: 5000,
        balanceAfter: 7000,
        unitCost: null,
        reason: 'stock_in',
        note: 'Extra delivery',
        ref: null,
        createdBy: { id: manager.user.id, name: 'Test manager' },
        createdAt: expect.any(String),
      },
      stock: { productId: String(product._id), location: 'warehouse', quantity: 7000 },
    });
    expect(await stockAt(product, 'warehouse')).toBe(7000);
    expect(await stockAt(product, 'shop')).toBe(0);
    // Without a unit cost the costs stay as they were.
    expect(await costsOf(product)).toMatchObject({ avgCost: 0, lastCost: 0 });
  });

  it.each(['manager', 'cashier'])(
    'sends a %s to a write-off for wastage, damage and expiry, leaving the stock',
    async (role) => {
      const { user, accessToken } = await loginAs(role);
      await User.updateOne({ _id: user.id }, { grantedPermissions: ['stock'] });
      const product = await createProduct({ stock: { shop: 1500 } });

      for (const reason of ['wastage', 'damage', 'expiry']) {
        const response = await adjust(accessToken, {
          productId: String(product._id),
          location: 'shop',
          quantity: -250,
          reason,
        }).expect(403);
        expect(response.body.error.code).toBe('WRITE_OFF_NEEDS_APPROVAL');
      }
      expect(await stockAt(product, 'shop')).toBe(1500);
      expect(await StockMovement.countDocuments()).toBe(0);
    },
  );

  it('removes stock as wastage for the owner', async () => {
    const { accessToken } = await loginAs('super_admin');
    const product = await createProduct({ stock: { shop: 1500 } });

    const response = await adjust(accessToken, {
      productId: String(product._id),
      location: 'shop',
      quantity: -250,
      reason: 'wastage',
    }).expect(201);

    expect(response.body.data.movement).toMatchObject({ quantity: -250, balanceAfter: 1250 });
    expect(response.body.data.stock.quantity).toBe(1250);
  });

  it('records opening stock as an "opening" movement and seeds the average cost', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct();

    const response = await adjust(accessToken, {
      productId: String(product._id),
      location: 'warehouse',
      quantity: 10_000,
      reason: 'opening_stock',
      unitCost: 40_000,
    }).expect(201);

    expect(response.body.data.movement).toMatchObject({
      type: 'opening',
      reason: 'opening_stock',
      unitCost: 40_000,
    });
    expect(await costsOf(product)).toMatchObject({ avgCost: 40_000, lastCost: 40_000 });
  });

  it('keeps a unit cost with 4 decimals in rupees', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct({ unitType: 'piece', salePrice: 5_000 });

    // Rs 44.443 a piece.
    await adjust(accessToken, {
      productId: String(product._id),
      location: 'shop',
      quantity: 3,
      reason: 'opening_stock',
      unitCost: 4_444.3,
    }).expect(201);

    expect(await costsOf(product)).toMatchObject({ avgCost: 4_444.3, lastCost: 4_444.3 });
  });

  it('weights the average cost over the stock on hand at both locations', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct({ avgCost: 40_000, stock: { warehouse: 3000, shop: 1000 } });

    await adjust(accessToken, {
      productId: String(product._id),
      location: 'shop',
      quantity: 1000,
      reason: 'stock_in',
      unitCost: 50_000,
    }).expect(201);

    // (40,000 x 4,000 g + 50,000 x 1,000 g) / 5,000 g
    expect(await costsOf(product)).toMatchObject({ avgCost: 42_000, lastCost: 50_000 });
  });

  it.each([
    ['a higher cost', { avgCost: 100, unitCost: 101 }, 100.5],
    ['a lower cost', { avgCost: 101, unitCost: 100 }, 100.5],
  ])('keeps a half-paisa average with %s', async (_, { avgCost, unitCost }, expected) => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct({ unitType: 'piece', avgCost, stock: { warehouse: 1 } });

    await adjust(accessToken, {
      productId: String(product._id),
      location: 'warehouse',
      quantity: 1,
      reason: 'stock_in',
      unitCost,
    }).expect(201);

    expect(await costsOf(product)).toMatchObject({ avgCost: expected, lastCost: unitCost });
  });

  it('applies the difference to the counted quantity in count mode', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct({ stock: { shop: 500 } });

    const down = await adjust(accessToken, {
      productId: String(product._id),
      location: 'shop',
      mode: 'count',
      quantity: 450,
      reason: 'count_correction',
    }).expect(201);
    expect(down.body.data.movement).toMatchObject({ quantity: -50, balanceAfter: 450 });

    const up = await adjust(accessToken, {
      productId: String(product._id),
      location: 'shop',
      mode: 'count',
      quantity: 600,
      reason: 'count_correction',
    }).expect(201);
    expect(up.body.data.movement).toMatchObject({ quantity: 150, balanceAfter: 600 });

    const toZero = await adjust(accessToken, {
      productId: String(product._id),
      location: 'shop',
      mode: 'count',
      quantity: 0,
      reason: 'other',
    }).expect(201);
    expect(toZero.body.data.stock.quantity).toBe(0);
  });

  it('rejects a count that matches the current stock with NO_CHANGE', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct({ stock: { shop: 500 } });

    const response = await adjust(accessToken, {
      productId: String(product._id),
      location: 'shop',
      mode: 'count',
      quantity: 500,
      reason: 'count_correction',
    }).expect(400);

    expect(response.body.error.code).toBe('NO_CHANGE');
    expect(await StockMovement.countDocuments()).toBe(0);
  });

  it.each([
    ['stock in that removes stock', { mode: 'delta', quantity: -100, reason: 'stock_in' }],
    ['opening stock counted below the balance', { mode: 'count', quantity: 100, reason: 'opening_stock' }],
    ['wastage that adds stock', { mode: 'delta', quantity: 100, reason: 'wastage' }],
    ['expiry counted above the balance', { mode: 'count', quantity: 900, reason: 'expiry' }],
  ])('rejects %s with INVALID_DIRECTION', async (_, body) => {
    const { accessToken } = await loginAs('super_admin');
    const product = await createProduct({ stock: { shop: 500 } });

    const response = await adjust(accessToken, {
      productId: String(product._id),
      location: 'shop',
      ...body,
    }).expect(400);

    expect(response.body.error.code).toBe('INVALID_DIRECTION');
    expect(await stockAt(product, 'shop')).toBe(500);
  });

  it('rejects removing more than the stock with INSUFFICIENT_STOCK and writes nothing', async () => {
    const { accessToken } = await loginAs('super_admin');
    const product = await createProduct({ stock: { shop: 300 } });

    const response = await adjust(accessToken, {
      productId: String(product._id),
      location: 'shop',
      quantity: -301,
      reason: 'damage',
    }).expect(409);

    expect(response.body.error).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: [
        {
          productId: String(product._id),
          productName: 'Daal Mash',
          location: 'shop',
          requested: 301,
          available: 300,
        },
      ],
    });
    expect(await stockAt(product, 'shop')).toBe(300);
    expect(await StockMovement.countDocuments()).toBe(0);
  });

  it('rejects the warehouse for a shop-only product and allows the shop', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct({ name: 'Beef', shopOnly: true });
    const body = { productId: String(product._id), quantity: 2000, reason: 'stock_in' };

    const warehouse = await adjust(accessToken, { ...body, location: 'warehouse' }).expect(400);
    expect(warehouse.body.error.code).toBe('SHOP_ONLY_PRODUCT');
    expect(await stockAt(product, 'warehouse')).toBe(0);

    await adjust(accessToken, { ...body, location: 'shop' }).expect(201);
    expect(await stockAt(product, 'shop')).toBe(2000);
  });

  it('returns 404 for an unknown product', async () => {
    const { accessToken } = await loginAs('manager');

    const response = await adjust(accessToken, {
      productId: 'a'.repeat(24),
      location: 'shop',
      quantity: 10,
      reason: 'stock_in',
    }).expect(404);

    expect(response.body.error.code).toBe('PRODUCT_NOT_FOUND');
  });

  it.each([
    ['a missing request id', { clientRequestId: undefined }, 'clientRequestId'],
    ['a request id that is not a UUID', { clientRequestId: 'abc' }, 'clientRequestId'],
    ['an invalid product id', { productId: 'xyz' }, 'productId'],
    ['an unknown location', { location: 'store' }, 'location'],
    ['an unknown mode', { mode: 'set' }, 'mode'],
    ['a zero delta', { quantity: 0 }, 'quantity'],
    ['a fractional quantity', { quantity: 1.5 }, 'quantity'],
    ['a quantity over the limit', { quantity: 1_000_001 }, 'quantity'],
    ['a negative count', { mode: 'count', quantity: -1 }, 'quantity'],
    ['an unknown reason', { reason: 'theft' }, 'reason'],
    ['a negative unit cost', { unitCost: -1 }, 'unitCost'],
    ['a unit cost over the limit', { unitCost: 10_000_001 }, 'unitCost'],
    ['a unit cost with more than 4 decimals in rupees', { unitCost: 4_444.333 }, 'unitCost'],
    ['a unit cost on wastage', { reason: 'wastage', quantity: -1, unitCost: 100 }, 'unitCost'],
    ['an invalid expiry date', { expiryDate: '2030-02-30' }, 'expiryDate'],
    ['an expiry date on a correction', { reason: 'other', expiryDate: '2030-01-01' }, 'expiryDate'],
    ['a batch on stock in', { batchId: 'a'.repeat(24) }, 'batchId'],
    ['a note over 500 characters', { note: 'x'.repeat(501) }, 'note'],
    ['an unknown field', { price: 100 }, ''],
  ])('rejects %s', async (_, override, field) => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct();

    const response = await adjust(accessToken, {
      productId: String(product._id),
      location: 'warehouse',
      quantity: 100,
      reason: 'stock_in',
      ...override,
    }).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details.map((detail) => detail.field)).toContain(field);
    expect(await StockMovement.countDocuments()).toBe(0);
  });

  describe('idempotency', () => {
    it('replays the same request id with 200 and changes stock once', async () => {
      const { accessToken } = await loginAs('manager');
      const product = await createProduct();
      const body = {
        clientRequestId: crypto.randomUUID(),
        productId: String(product._id),
        location: 'warehouse',
        quantity: 750,
        reason: 'stock_in',
      };

      const first = await adjust(accessToken, body).expect(201);
      const replay = await adjust(accessToken, body).expect(200);

      expect(replay.body.data).toEqual(first.body.data);
      expect(await stockAt(product, 'warehouse')).toBe(750);
      expect(await StockMovement.countDocuments()).toBe(1);
    });

    it('returns the current balance on replay', async () => {
      const { accessToken } = await loginAs('manager');
      const product = await createProduct();
      const body = {
        clientRequestId: crypto.randomUUID(),
        productId: String(product._id),
        location: 'shop',
        quantity: 100,
        reason: 'stock_in',
      };

      await adjust(accessToken, body).expect(201);
      await adjust(accessToken, { ...body, clientRequestId: crypto.randomUUID() }).expect(201);
      const replay = await adjust(accessToken, body).expect(200);

      expect(replay.body.data.movement.balanceAfter).toBe(100);
      expect(replay.body.data.stock.quantity).toBe(200);
    });

    it('applies concurrent duplicates once', async () => {
      const { accessToken } = await loginAs('manager');
      const product = await createProduct();
      const body = {
        clientRequestId: crypto.randomUUID(),
        productId: String(product._id),
        location: 'shop',
        quantity: 300,
        reason: 'stock_in',
      };

      const responses = await Promise.all([adjust(accessToken, body), adjust(accessToken, body)]);

      expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
      expect(responses[0].body.data.movement.id).toBe(responses[1].body.data.movement.id);
      expect(await stockAt(product, 'shop')).toBe(300);
    });

    it("rejects another user's request id with 409", async () => {
      const manager = await loginAs('manager');
      const other = await loginAs('manager', 'other.manager@example.com');
      const product = await createProduct();
      const body = {
        clientRequestId: crypto.randomUUID(),
        productId: String(product._id),
        location: 'shop',
        quantity: 100,
        reason: 'stock_in',
      };

      await adjust(manager.accessToken, body).expect(201);
      const response = await adjust(other.accessToken, body).expect(409);

      expect(response.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await stockAt(product, 'shop')).toBe(100);
    });
  });

  describe('expiry batches', () => {
    /** Adds stock in with an expiry date and returns the batch it created. */
    async function stockInBatch(token, product, quantity, expiryDate) {
      await adjust(token, {
        productId: String(product._id),
        location: 'shop',
        quantity,
        reason: 'stock_in',
        expiryDate,
      }).expect(201);
      return StockBatch.findOne({ product: product._id, expiryDate: new Date(expiryDate) }).lean();
    }

    it('creates a batch for stock in with an expiry date', async () => {
      const { accessToken } = await loginAs('manager');
      const product = await createProduct();

      const batch = await stockInBatch(accessToken, product, 2000, '2030-05-01');

      expect(batch).toMatchObject({
        location: 'shop',
        quantity: 2000,
        expiryDate: new Date('2030-05-01T00:00:00.000Z'),
      });
      expect(await stockAt(product, 'shop')).toBe(2000);
    });

    it('removes stock from the chosen batch, not the earliest one', async () => {
      const { accessToken } = await loginAs('super_admin');
      const product = await createProduct();
      const early = await stockInBatch(accessToken, product, 1000, '2030-01-01');
      const late = await stockInBatch(accessToken, product, 1000, '2030-06-01');

      await adjust(accessToken, {
        productId: String(product._id),
        location: 'shop',
        quantity: -400,
        reason: 'expiry',
        batchId: String(late._id),
      }).expect(201);

      expect((await StockBatch.findById(late._id).lean()).quantity).toBe(600);
      expect((await StockBatch.findById(early._id).lean()).quantity).toBe(1000);
      expect(await stockAt(product, 'shop')).toBe(1600);
    });

    it('removes stock from the earliest batches when no batch is chosen', async () => {
      const { accessToken } = await loginAs('super_admin');
      const product = await createProduct();
      const early = await stockInBatch(accessToken, product, 1000, '2030-01-01');
      const late = await stockInBatch(accessToken, product, 1000, '2030-06-01');

      await adjust(accessToken, {
        productId: String(product._id),
        location: 'shop',
        quantity: -1200,
        reason: 'wastage',
      }).expect(201);

      expect((await StockBatch.findById(early._id).lean()).quantity).toBe(0);
      expect((await StockBatch.findById(late._id).lean()).quantity).toBe(800);
    });

    it('rejects taking more than the chosen batch holds and writes nothing', async () => {
      const { accessToken } = await loginAs('super_admin');
      const product = await createProduct();
      const batch = await stockInBatch(accessToken, product, 500, '2030-01-01');
      await adjust(accessToken, {
        productId: String(product._id),
        location: 'shop',
        quantity: 1000,
        reason: 'stock_in',
      }).expect(201);

      const response = await adjust(accessToken, {
        productId: String(product._id),
        location: 'shop',
        quantity: -600,
        reason: 'expiry',
        batchId: String(batch._id),
      }).expect(409);

      expect(response.body.error.code).toBe('BATCH_INSUFFICIENT');
      expect((await StockBatch.findById(batch._id).lean()).quantity).toBe(500);
      expect(await stockAt(product, 'shop')).toBe(1500);
      expect(await StockMovement.countDocuments({ reason: 'expiry' })).toBe(0);
    });

    it("returns 404 for a batch of another product or location", async () => {
      const { accessToken } = await loginAs('super_admin');
      const product = await createProduct({ stock: { warehouse: 1000 } });
      const batch = await stockInBatch(accessToken, product, 500, '2030-01-01');

      const response = await adjust(accessToken, {
        productId: String(product._id),
        location: 'warehouse',
        quantity: -100,
        reason: 'expiry',
        batchId: String(batch._id),
      }).expect(404);

      expect(response.body.error.code).toBe('BATCH_NOT_FOUND');
      expect(await stockAt(product, 'warehouse')).toBe(1000);
    });
  });
});

describe('GET /api/inventory/movements', () => {
  it('lists the ledger newest first with the product unit type', async () => {
    const { accessToken } = await loginAs('super_admin');
    const daal = await createProduct();
    const soap = await createProduct({ name: 'Soap', unitType: 'piece' });
    await adjust(accessToken, {
      productId: String(daal._id),
      location: 'shop',
      quantity: 2000,
      reason: 'stock_in',
    }).expect(201);
    await adjust(accessToken, {
      productId: String(soap._id),
      location: 'warehouse',
      quantity: 5,
      reason: 'stock_in',
    }).expect(201);
    await adjust(accessToken, {
      productId: String(daal._id),
      location: 'shop',
      quantity: -500,
      reason: 'wastage',
    }).expect(201);

    const response = await authed('get', '/api/inventory/movements', accessToken).expect(200);

    expect(response.body.data.pagination).toMatchObject({ total: 3 });
    expect(response.body.data.movements[0]).toMatchObject({
      product: { id: String(daal._id), name: 'Daal Mash', unitType: 'weight' },
      location: 'shop',
      type: 'adjustment',
      reason: 'wastage',
      quantity: -500,
      balanceAfter: 1500,
      createdBy: { name: 'Test super_admin' },
    });
    expect(response.body.data.movements[1].product).toMatchObject({ name: 'Soap', unitType: 'piece' });
  });

  it('filters by product, location and type', async () => {
    const { accessToken } = await loginAs('manager');
    const daal = await createProduct();
    const soap = await createProduct({ name: 'Soap', unitType: 'piece' });
    for (const [product, location] of [
      [daal, 'shop'],
      [daal, 'warehouse'],
      [soap, 'shop'],
    ]) {
      await adjust(accessToken, {
        productId: String(product._id),
        location,
        quantity: 10,
        reason: 'stock_in',
      }).expect(201);
    }

    const response = await authed(
      'get',
      `/api/inventory/movements?productId=${daal._id}&location=shop&type=adjustment`,
      accessToken,
    ).expect(200);

    expect(response.body.data.movements).toHaveLength(1);
    expect(response.body.data.movements[0]).toMatchObject({
      product: { id: String(daal._id) },
      location: 'shop',
    });
  });
});

describe('GET /api/inventory/batches', () => {
  // A day `offset` days from now as YYYY-MM-DD.
  const dayFromNow = (offset) =>
    new Date(Date.now() + offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  async function addBatches(token, product) {
    for (const expiryDate of ['2020-01-01', dayFromNow(10), '2099-01-01']) {
      await adjust(token, {
        productId: String(product._id),
        location: 'shop',
        quantity: 100,
        reason: 'stock_in',
        expiryDate,
      }).expect(201);
    }
  }

  it('lists expired batches with the product name and unit type', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct();
    await addBatches(accessToken, product);

    const response = await authed('get', '/api/inventory/batches?status=expired', accessToken).expect(
      200,
    );

    expect(response.body.data.batches).toEqual([
      expect.objectContaining({
        product: { id: String(product._id), name: 'Daal Mash', unitType: 'weight' },
        location: 'shop',
        quantity: 100,
        expiryDate: '2020-01-01T00:00:00.000Z',
      }),
    ]);
  });

  it('lists batches expiring within the given days, and all batches without a status', async () => {
    const { accessToken } = await loginAs('manager');
    const product = await createProduct();
    await addBatches(accessToken, product);

    const expiring = await authed(
      'get',
      '/api/inventory/batches?status=expiring&days=30',
      accessToken,
    ).expect(200);
    const all = await authed('get', '/api/inventory/batches', accessToken).expect(200);

    expect(expiring.body.data.batches.map((batch) => batch.expiryDate.slice(0, 10))).toEqual([
      dayFromNow(10),
    ]);
    expect(all.body.data.batches.map((batch) => batch.expiryDate.slice(0, 10))).toEqual([
      '2020-01-01',
      dayFromNow(10),
      '2099-01-01',
    ]);
  });
});
