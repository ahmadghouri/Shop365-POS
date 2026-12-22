const crypto = require('node:crypto');
const { Types } = require('mongoose');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { Sale } = require('../../src/models/Sale');
const { Stock } = require('../../src/models/Stock');
const { User } = require('../../src/models/User');
const { StockMovement } = require('../../src/models/StockMovement');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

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

const shopQuantity = async (product) =>
  (await Stock.findOne({ product: product._id, location: 'shop' }).lean()).quantity;

/** Moves a sale to a fixed instant, bypassing timestamps. */
const setCreatedAt = (saleId, iso) =>
  Sale.collection.updateOne(
    { _id: new Types.ObjectId(saleId) },
    { $set: { createdAt: new Date(iso) } },
  );

const createSurf = (shop = 20) =>
  createProduct({
    name: 'Excel Surf',
    unitType: 'piece',
    salePrice: 30_000,
    avgCost: 25_000,
    stock: { warehouse: 0, shop },
  });

const createMeat = (shop = 5000) =>
  createProduct({
    name: 'Mutton',
    unitType: 'weight',
    shopOnly: true,
    salePrice: 200_000,
    avgCost: 150_000,
    stock: { warehouse: 0, shop },
  });

describe('sales access control', () => {
  it.each([
    ['get', '/api/sales'],
    ['get', '/api/sales/64b000000000000000000000'],
    ['post', '/api/sales/64b000000000000000000000/void'],
    ['post', '/api/sales/64b000000000000000000000/returns'],
    ['post', '/api/sales/returns'],
  ])('rejects %s %s without a token', async (method, path) => {
    await request(app)[method](path).expect(401);
  });

  it('rejects voids and returns from a cashier with 403', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();
    const sale = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 1 }],
      expectedTotal: 30_000,
    });

    const voided = await authed('post', `/api/sales/${sale.id}/void`, accessToken)
      .send({ reason: 'Mistake' })
      .expect(403);
    expect(voided.body.error.code).toBe('PERMISSION_DENIED');
    await authed('post', `/api/sales/${sale.id}/returns`, accessToken)
      .send({ items: [{ lineId: sale.items[0].id, quantity: 1, restock: true }], reason: 'x' })
      .expect(403);

    expect(await shopQuantity(surf)).toBe(19);
  });

  it('lets a super_admin void a sale and record a return', async () => {
    const { accessToken } = await loginAs('super_admin');
    const surf = await createSurf();
    const cart = { items: [{ productId: String(surf._id), quantity: 1 }], expectedTotal: 30_000 };
    const voided = await sell(accessToken, cart);
    const returned = await sell(accessToken, cart);

    await authed('post', `/api/sales/${voided.id}/void`, accessToken)
      .send({ reason: 'Mistake' })
      .expect(200);
    await authed('post', `/api/sales/${returned.id}/returns`, accessToken)
      .send({ items: [{ lineId: returned.items[0].id, quantity: 1, restock: true }], reason: 'x' })
      .expect(201);

    expect(await shopQuantity(surf)).toBe(20);
  });
});

describe('GET /api/sales', () => {
  async function seedSales() {
    const cashier = await loginAs('cashier');
    const other = await loginAs('cashier', 'other.cashier@example.com');
    const manager = await loginAs('manager');
    const surf = await createSurf();
    const cart = (quantity) => ({
      items: [{ productId: String(surf._id), quantity }],
      expectedTotal: 30_000 * quantity,
    });

    const own = await sell(cashier.accessToken, cart(1));
    const others = await sell(other.accessToken, cart(2));
    const managers = await sell(manager.accessToken, cart(3));
    return { cashier, other, manager, surf, own, others, managers };
  }

  it('lists only the cashier their own sales, even with another cashierId', async () => {
    const { cashier, other, own } = await seedSales();

    const response = await authed(
      'get',
      `/api/sales?cashierId=${other.user.id}`,
      cashier.accessToken,
    ).expect(200);

    expect(response.body.data).toEqual({
      sales: [
        {
          id: own.id,
          invoiceNo: 'INV-000001',
          cashier: { id: cashier.user.id, name: 'Test cashier' },
          itemCount: 1,
          total: 30_000,
          paymentMethod: 'cash',
          status: 'completed',
          offlineNo: null,
          channel: 'till',
          onlineNumber: null,
          createdAt: own.createdAt,
        },
      ],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
  });

  it("lists a cashier only today's sales, whatever dates or invoice are asked for", async () => {
    const { cashier, manager, surf, own } = await seedSales();
    const old = await sell(cashier.accessToken, {
      items: [{ productId: String(surf._id), quantity: 1 }],
      expectedTotal: 30_000,
    });
    await setCreatedAt(old.id, new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString());

    const asked = await authed(
      'get',
      '/api/sales?dateFrom=2026-01-01&dateTo=2026-01-31',
      cashier.accessToken,
    ).expect(200);
    expect(asked.body.data.sales.map((sale) => sale.id)).toEqual([own.id]);
    const search = await authed('get', `/api/sales?search=${old.invoiceNo}`, cashier.accessToken);
    expect(search.body.data.sales).toEqual([]);

    const forManager = await authed('get', `/api/sales?search=${old.invoiceNo}`, manager.accessToken);
    expect(forManager.body.data.sales.map((sale) => sale.id)).toEqual([old.id]);
  });

  it.each(['voidsAndReturns', 'reports'])(
    'lists every sale on any day to a cashier given %s',
    async (key) => {
      const { cashier, others } = await seedSales();
      await User.updateOne({ _id: cashier.user.id }, { grantedPermissions: [key] });
      await setCreatedAt(others.id, new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString());

      const found = await authed('get', `/api/sales?search=${others.invoiceNo}`, cashier.accessToken)
        .expect(200);
      expect(found.body.data.sales.map((sale) => sale.id)).toEqual([others.id]);
      await authed('get', `/api/sales/${others.id}`, cashier.accessToken).expect(200);
      const all = await authed('get', '/api/sales', cashier.accessToken).expect(200);
      expect(all.body.data.pagination.total).toBe(3);
    },
  );

  it('lists every sale newest first for management, with filters', async () => {
    const { manager, other, own, others, managers } = await seedSales();

    const all = await authed('get', '/api/sales', manager.accessToken).expect(200);
    expect(all.body.data.sales.map((sale) => sale.id)).toEqual([managers.id, others.id, own.id]);

    const byCashier = await authed(
      'get',
      `/api/sales?cashierId=${other.user.id}`,
      manager.accessToken,
    ).expect(200);
    expect(byCashier.body.data.sales.map((sale) => sale.id)).toEqual([others.id]);

    const search = await authed('get', '/api/sales?search=000003', manager.accessToken).expect(200);
    expect(search.body.data.sales.map((sale) => sale.id)).toEqual([managers.id]);

    await authed('post', `/api/sales/${own.id}/void`, manager.accessToken)
      .send({ reason: 'Wrong item' })
      .expect(200);
    const voided = await authed('get', '/api/sales?status=voided', manager.accessToken).expect(200);
    expect(voided.body.data.sales.map((sale) => sale.id)).toEqual([own.id]);
  });

  it('filters by whole days in the shop timezone', async () => {
    const { manager, own, others, managers } = await seedSales();
    // 00:30 on 2 March in Karachi is still 1 March in UTC.
    await setCreatedAt(own.id, '2026-03-01T19:30:00.000Z');
    await setCreatedAt(others.id, '2026-03-01T18:59:59.000Z');
    await setCreatedAt(managers.id, '2026-03-03T10:00:00.000Z');

    const response = await authed(
      'get',
      '/api/sales?dateFrom=2026-03-02&dateTo=2026-03-02',
      manager.accessToken,
    ).expect(200);

    expect(response.body.data.sales.map((sale) => sale.id)).toEqual([own.id]);
  });

  it.each([
    ['an invalid status', 'status=open'],
    ['an invalid date', 'dateFrom=2026-02-30'],
    ['a reversed range', 'dateFrom=2026-03-02&dateTo=2026-03-01'],
    ['an invalid cashier id', 'cashierId=abc'],
    ['an unknown filter', 'total=5'],
  ])('rejects %s', async (label, query) => {
    const { accessToken } = await loginAs('manager');

    const response = await authed('get', `/api/sales?${query}`, accessToken).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/sales/:saleId', () => {
  it('returns the cashier their own sale without costs', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();
    const sale = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 1 }],
      expectedTotal: 30_000,
    });

    const response = await authed('get', `/api/sales/${sale.id}`, accessToken).expect(200);

    expect(response.body.data.sale).toEqual(sale);
    expect(response.body.data.sale.items[0]).not.toHaveProperty('lineCost');
  });

  it("hides another cashier's sale behind a 404", async () => {
    const cashier = await loginAs('cashier');
    const other = await loginAs('cashier', 'other.cashier@example.com');
    const surf = await createSurf();
    const sale = await sell(other.accessToken, {
      items: [{ productId: String(surf._id), quantity: 1 }],
      expectedTotal: 30_000,
    });

    const response = await authed('get', `/api/sales/${sale.id}`, cashier.accessToken).expect(404);

    expect(response.body.error.code).toBe('SALE_NOT_FOUND');
  });

  it("hides the cashier's own sale from before today behind a 404", async () => {
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    const surf = await createSurf();
    const sale = await sell(cashier.accessToken, {
      items: [{ productId: String(surf._id), quantity: 1 }],
      expectedTotal: 30_000,
    });
    await setCreatedAt(sale.id, new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString());

    const response = await authed('get', `/api/sales/${sale.id}`, cashier.accessToken).expect(404);

    expect(response.body.error.code).toBe('SALE_NOT_FOUND');
    await authed('get', `/api/sales/${sale.id}`, manager.accessToken).expect(200);
  });

  it('shows management any sale with line costs', async () => {
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    const surf = await createSurf();
    const sale = await sell(cashier.accessToken, {
      items: [{ productId: String(surf._id), quantity: 2 }],
      expectedTotal: 60_000,
    });

    const response = await authed('get', `/api/sales/${sale.id}`, manager.accessToken).expect(200);

    expect(response.body.data.sale.items[0].lineCost).toBe(50_000);
  });

  it('returns 404 for a missing sale and 400 for a malformed id', async () => {
    const { accessToken } = await loginAs('manager');

    const missing = await authed('get', '/api/sales/64b000000000000000000000', accessToken).expect(
      404,
    );
    expect(missing.body.error.code).toBe('SALE_NOT_FOUND');
    await authed('get', '/api/sales/not-an-id', accessToken).expect(400);
  });
});

describe('POST /api/sales/:saleId/void', () => {
  it('voids a sale once and puts its stock back in the shop', async () => {
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    const surf = await createSurf();
    const sale = await sell(cashier.accessToken, {
      items: [
        { productId: String(surf._id), quantity: 2 },
        { productId: String(surf._id), quantity: 1 },
      ],
      expectedTotal: 90_000,
    });
    expect(await shopQuantity(surf)).toBe(17);

    const response = await authed('post', `/api/sales/${sale.id}/void`, manager.accessToken)
      .send({ reason: '  Customer changed mind  ' })
      .expect(200);

    expect(response.body.data.sale).toMatchObject({
      status: 'voided',
      void: {
        at: expect.any(String),
        by: { id: manager.user.id, name: 'Test manager' },
        reason: 'Customer changed mind',
      },
    });
    expect(await shopQuantity(surf)).toBe(20);
    const movements = await StockMovement.find({ type: 'sale_void' }).lean();
    expect(movements).toEqual([
      expect.objectContaining({ quantity: 3, balanceAfter: 20, location: 'shop' }),
    ]);

    const again = await authed('post', `/api/sales/${sale.id}/void`, manager.accessToken)
      .send({ reason: 'Again' })
      .expect(409);
    expect(again.body.error.code).toBe('SALE_NOT_VOIDABLE');
    expect(await shopQuantity(surf)).toBe(20);
  });

  it('voids only once when two managers click together', async () => {
    const manager = await loginAs('manager');
    const other = await loginAs('manager', 'other.manager@example.com');
    const surf = await createSurf();
    const sale = await sell(manager.accessToken, {
      items: [{ productId: String(surf._id), quantity: 4 }],
      expectedTotal: 120_000,
    });

    const responses = await Promise.all([
      authed('post', `/api/sales/${sale.id}/void`, manager.accessToken).send({ reason: 'A' }),
      authed('post', `/api/sales/${sale.id}/void`, other.accessToken).send({ reason: 'B' }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await shopQuantity(surf)).toBe(20);
  });

  it('refuses a sale that already has returns', async () => {
    const manager = await loginAs('manager');
    const surf = await createSurf();
    const sale = await sell(manager.accessToken, {
      items: [{ productId: String(surf._id), quantity: 2 }],
      expectedTotal: 60_000,
    });
    await authed('post', `/api/sales/${sale.id}/returns`, manager.accessToken)
      .send({ items: [{ lineId: sale.items[0].id, quantity: 1, restock: true }], reason: 'Torn' })
      .expect(201);

    const response = await authed('post', `/api/sales/${sale.id}/void`, manager.accessToken)
      .send({ reason: 'Mistake' })
      .expect(409);

    expect(response.body.error.code).toBe('SALE_NOT_VOIDABLE');
    expect(await shopQuantity(surf)).toBe(19);
  });

  it('returns 404 for a missing sale and 400 without a reason', async () => {
    const { accessToken } = await loginAs('manager');

    const missing = await authed('post', '/api/sales/64b000000000000000000000/void', accessToken)
      .send({ reason: 'Mistake' })
      .expect(404);
    expect(missing.body.error.code).toBe('SALE_NOT_FOUND');

    const invalid = await authed('post', '/api/sales/64b000000000000000000000/void', accessToken)
      .send({ reason: '   ' })
      .expect(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/sales/:saleId/returns', () => {
  /** Rs 300 surf x3 and 750 g mutton at Rs 2000/kg, with a Rs 100 discount. */
  async function discountedSale() {
    const manager = await loginAs('manager');
    const surf = await createSurf();
    const meat = await createMeat();
    const sale = await sell(manager.accessToken, {
      items: [
        { productId: String(surf._id), quantity: 3 },
        { productId: String(meat._id), quantity: 750 },
      ],
      discount: 10_000,
      expectedTotal: 230_000,
    });
    return { manager, surf, meat, sale, token: manager.accessToken };
  }

  const postReturn = (token, saleId, body) =>
    authed('post', `/api/sales/${saleId}/returns`, token).send(body);

  it('refunds a partial return pro rata after the discount and restocks it', async () => {
    const { manager, surf, sale, token } = await discountedSale();
    const [surfLine] = sale.items;

    const response = await postReturn(token, sale.id, {
      items: [{ lineId: surfLine.id, quantity: 1, restock: true }],
      reason: 'Damaged pack',
    }).expect(201);

    // Line share 90000 * 1/3 = 30000, then 30000 * 230000 / 240000 = 28750.
    expect(response.body.data.return).toEqual({
      id: expect.any(String),
      items: [{ lineId: surfLine.id, quantity: 1, refund: 28_750, restock: true }],
      refundTotal: 28_750,
      creditRefund: 0,
      reason: 'Damaged pack',
      createdBy: { id: manager.user.id, name: 'Test manager' },
      createdAt: expect.any(String),
    });
    expect(response.body.data.sale.items[0].returnedQuantity).toBe(1);
    expect(response.body.data.sale.returns).toEqual([response.body.data.return]);
    expect(await shopQuantity(surf)).toBe(18);
    const movement = await StockMovement.findOne({ type: 'sale_return' }).lean();
    expect(movement).toMatchObject({ quantity: 1, balanceAfter: 18, location: 'shop' });
  });

  it('returns spoiled goods without restocking them', async () => {
    const { meat, sale, token } = await discountedSale();
    const meatLine = sale.items[1];

    const response = await postReturn(token, sale.id, {
      items: [{ lineId: meatLine.id, quantity: 750, restock: false }],
      reason: 'Spoiled',
    }).expect(201);

    // 150000 * 230000 / 240000 = 143750.
    expect(response.body.data.return.refundTotal).toBe(143_750);
    expect(await shopQuantity(meat)).toBe(4250);
    expect(await StockMovement.countDocuments({ type: 'sale_return' })).toBe(0);
  });

  it('allows returns up to the sold quantity in several steps', async () => {
    const { surf, sale, token } = await discountedSale();
    const [surfLine, meatLine] = sale.items;

    await postReturn(token, sale.id, {
      items: [{ lineId: surfLine.id, quantity: 2, restock: true }],
      reason: 'First',
    }).expect(201);
    const full = await postReturn(token, sale.id, {
      items: [
        { lineId: surfLine.id, quantity: 1, restock: true },
        { lineId: meatLine.id, quantity: 750, restock: false },
      ],
      reason: 'Rest',
    }).expect(201);

    const items = full.body.data.sale.items;
    expect(items.map((item) => item.returnedQuantity)).toEqual([3, 750]);
    expect(full.body.data.sale.returns).toHaveLength(2);
    expect(await shopQuantity(surf)).toBe(20);

    const exceeding = await postReturn(token, sale.id, {
      items: [{ lineId: surfLine.id, quantity: 1, restock: true }],
      reason: 'Too many',
    }).expect(400);
    expect(exceeding.body.error).toMatchObject({
      code: 'RETURN_EXCEEDS_SOLD',
      details: [{ lineId: surfLine.id, requested: 1, available: 0 }],
    });
  });

  it('returns a unit line only in whole units', async () => {
    const manager = await loginAs('manager');
    const biscuits = await createProduct({
      name: 'Biscuits',
      unitType: 'piece',
      salePrice: 5000,
      units: [{ label: 'Box of 8', quantity: 8 }],
      stock: { warehouse: 0, shop: 16 },
    });
    const sale = await sell(manager.accessToken, {
      items: [{ productId: String(biscuits._id), unitId: String(biscuits.units[0]._id), count: 2 }],
      expectedTotal: 80_000,
    });
    const body = (quantity) => ({
      items: [{ lineId: sale.items[0].id, quantity, restock: true }],
      reason: 'Box returned',
    });

    const partial = await postReturn(manager.accessToken, sale.id, body(1)).expect(400);
    expect(partial.body.error.details).toEqual([
      { field: 'items.0.quantity', message: 'Return whole "Box of 8" units' },
    ]);
    await postReturn(manager.accessToken, sale.id, body(8)).expect(201);
    expect(await shopQuantity(biscuits)).toBe(8);
  });

  it('rejects returning more than was sold and writes nothing', async () => {
    const { surf, sale, token } = await discountedSale();

    const response = await postReturn(token, sale.id, {
      items: [{ lineId: sale.items[0].id, quantity: 4, restock: true }],
      reason: 'Too many',
    }).expect(400);

    expect(response.body.error.code).toBe('RETURN_EXCEEDS_SOLD');
    expect(await shopQuantity(surf)).toBe(17);
    expect((await Sale.findById(sale.id).lean()).returns).toEqual([]);
  });

  it('lets only one of two concurrent full returns through', async () => {
    const { manager, surf, sale } = await discountedSale();
    const other = await loginAs('manager', 'other.manager@example.com');
    const body = {
      items: [{ lineId: sale.items[0].id, quantity: 3, restock: true }],
      reason: 'Whole line',
    };

    const responses = await Promise.all([
      postReturn(manager.accessToken, sale.id, body),
      postReturn(other.accessToken, sale.id, body),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 400]);
    const stored = await Sale.findById(sale.id).lean();
    expect(stored.items[0].returnedQuantity).toBe(3);
    expect(stored.returns).toHaveLength(1);
    expect(await shopQuantity(surf)).toBe(20);
  });

  it('refuses returns on a voided sale', async () => {
    const { sale, token } = await discountedSale();
    await authed('post', `/api/sales/${sale.id}/void`, token).send({ reason: 'Void' }).expect(200);

    const response = await postReturn(token, sale.id, {
      items: [{ lineId: sale.items[0].id, quantity: 1, restock: true }],
      reason: 'Late',
    }).expect(409);

    expect(response.body.error.code).toBe('SALE_NOT_RETURNABLE');
  });

  it('rejects a line from another sale, duplicate lines and a missing sale', async () => {
    const { sale, token } = await discountedSale();

    const unknown = await postReturn(token, sale.id, {
      items: [{ lineId: '64b000000000000000000000', quantity: 1, restock: true }],
      reason: 'Unknown',
    }).expect(400);
    expect(unknown.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'items.0.lineId', message: 'This line is not part of the sale' }],
    });

    const line = { lineId: sale.items[0].id, quantity: 1, restock: true };
    const duplicate = await postReturn(token, sale.id, {
      items: [line, line],
      reason: 'Twice',
    }).expect(400);
    expect(duplicate.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await postReturn(token, '64b000000000000000000000', {
      items: [line],
      reason: 'Missing',
    }).expect(404);
    expect(missing.body.error.code).toBe('SALE_NOT_FOUND');
  });

  it('refunds nothing for a free item', async () => {
    const manager = await loginAs('manager');
    const sample = await createProduct({
      name: 'Free Sample',
      unitType: 'piece',
      salePrice: 0,
      stock: { warehouse: 0, shop: 5 },
    });
    const sale = await sell(manager.accessToken, {
      items: [{ productId: String(sample._id), quantity: 1 }],
      expectedTotal: 0,
    });

    const response = await postReturn(manager.accessToken, sale.id, {
      items: [{ lineId: sale.items[0].id, quantity: 1, restock: true }],
      reason: 'Free item back',
    }).expect(201);

    expect(response.body.data.return.refundTotal).toBe(0);
  });

  it('refunds what was paid after cash rounding, not the subtotal', async () => {
    const manager = await loginAs('manager');
    const odd = await createProduct({
      name: 'Odd Price',
      unitType: 'piece',
      salePrice: 12_345,
      avgCost: 10_000,
      stock: { warehouse: 0, shop: 5 },
    });
    const sale = await sell(manager.accessToken, {
      items: [{ productId: String(odd._id), quantity: 1 }],
      expectedTotal: 12_300,
    });

    const response = await postReturn(manager.accessToken, sale.id, {
      items: [{ lineId: sale.items[0].id, quantity: 1, restock: true }],
      reason: 'Full return',
    }).expect(201);

    expect(response.body.data.return.refundTotal).toBe(12_300);
  });

  it('adds returns in steps up to exactly what the line paid', async () => {
    const manager = await loginAs('manager');
    const sweets = await createProduct({
      name: 'Toffee',
      unitType: 'piece',
      salePrice: 100,
      avgCost: 50,
      stock: { warehouse: 0, shop: 5 },
    });
    // 3 toffees (Rs 3) with a Rs 1 discount: Rs 2 paid for the line.
    const sale = await sell(manager.accessToken, {
      items: [{ productId: String(sweets._id), quantity: 3 }],
      discount: 100,
      expectedTotal: 200,
    });

    const refunds = [];
    for (let step = 0; step < 3; step += 1) {
      const response = await postReturn(manager.accessToken, sale.id, {
        items: [{ lineId: sale.items[0].id, quantity: 1, restock: true }],
        reason: 'One back',
      }).expect(201);
      refunds.push(response.body.data.return.refundTotal);
    }

    expect(refunds).toEqual([67, 66, 67]);
    const stored = await Sale.findById(sale.id).lean();
    expect(stored.returns.reduce((sum, item) => sum + item.items[0].cost, 0)).toBe(150);
  });
});

describe('POST /api/sales/returns', () => {
  const returnWithoutReceipt = (token, body) =>
    authed('post', '/api/sales/returns', token).send({
      clientRequestId: crypto.randomUUID(),
      ...body,
    });

  /** Rs 300 surf x2 and 250 g mutton at Rs 2000/kg: Rs 1100 back. */
  async function returnBody() {
    const surf = await createSurf();
    const meat = await createMeat();
    const body = {
      items: [
        { productId: String(surf._id), quantity: 2 },
        { productId: String(meat._id), quantity: 250 },
      ],
      expectedTotal: 110_000,
    };
    return { surf, meat, body };
  }

  it("refunds items without a receipt at today's prices and restocks the shop", async () => {
    const manager = await loginAs('manager');
    const { surf, meat, body } = await returnBody();

    const response = await returnWithoutReceipt(manager.accessToken, body).expect(201);

    const { sale } = response.body.data;
    expect(sale).toMatchObject({
      invoiceNo: 'RFD-000001',
      status: 'return',
      total: 110_000,
      discount: 0,
      cashReceived: 0,
      change: 0,
    });
    expect(sale.items).toMatchObject([
      { quantity: 2, lineTotal: 60_000, returnedQuantity: 2 },
      { quantity: 250, lineTotal: 50_000, returnedQuantity: 250 },
    ]);
    expect(sale.returns).toEqual([
      expect.objectContaining({
        items: [
          { lineId: sale.items[0].id, quantity: 2, refund: 60_000, restock: true },
          { lineId: sale.items[1].id, quantity: 250, refund: 50_000, restock: true },
        ],
        refundTotal: 110_000,
        reason: 'Returned without a receipt',
        createdBy: { id: manager.user.id, name: 'Test manager' },
      }),
    ]);
    expect(await shopQuantity(surf)).toBe(22);
    expect(await shopQuantity(meat)).toBe(5250);
    const movements = await StockMovement.find({ type: 'sale_return' }).sort({ quantity: 1 }).lean();
    expect(movements).toMatchObject([
      { location: 'shop', quantity: 2, balanceAfter: 22 },
      { location: 'shop', quantity: 250, balanceAfter: 5250 },
    ]);
  });

  it('counts the refund in the sales summary but not as a sale', async () => {
    const manager = await loginAs('manager');
    const { body } = await returnBody();
    await returnWithoutReceipt(manager.accessToken, { ...body, reason: 'Wrong size' }).expect(201);

    const summary = await authed('get', '/api/reports/sales-summary', manager.accessToken);

    expect(summary.status).toBe(200);
    expect(summary.body.data.summary).toMatchObject({ saleCount: 0, netSales: 0, refunds: 110_000 });
    const listed = await authed('get', '/api/sales?status=return', manager.accessToken).expect(200);
    expect(listed.body.data.sales).toHaveLength(1);
  });

  it('rejects a changed total with the new one and writes nothing', async () => {
    const manager = await loginAs('manager');
    const { surf, body } = await returnBody();

    const response = await returnWithoutReceipt(manager.accessToken, {
      ...body,
      expectedTotal: 100_000,
    }).expect(409);

    expect(response.body.error).toMatchObject({ code: 'PRICE_CHANGED', details: { total: 110_000 } });
    expect(await Sale.countDocuments()).toBe(0);
    expect(await shopQuantity(surf)).toBe(20);
  });

  it('replays a retried request without restocking twice', async () => {
    const manager = await loginAs('manager');
    const { surf, body } = await returnBody();
    const retried = { ...body, clientRequestId: crypto.randomUUID() };

    const first = await returnWithoutReceipt(manager.accessToken, retried).expect(201);
    const second = await returnWithoutReceipt(manager.accessToken, retried).expect(200);

    expect(second.body.data.sale.id).toBe(first.body.data.sale.id);
    expect(await shopQuantity(surf)).toBe(22);
  });

  it('rejects a cashier with 403 and a request without items with 400', async () => {
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    const { body } = await returnBody();

    await returnWithoutReceipt(cashier.accessToken, body).expect(403);
    const empty = await returnWithoutReceipt(manager.accessToken, { items: [], expectedTotal: 0 });

    expect(empty.status).toBe(400);

    expect(empty.body.error.code).toBe('VALIDATION_ERROR');
    expect(await Sale.countDocuments()).toBe(0);
  });

  it('cannot void a return bill or return from it again', async () => {
    const manager = await loginAs('manager');
    const { body } = await returnBody();
    const { sale } = (await returnWithoutReceipt(manager.accessToken, body).expect(201)).body.data;

    const voided = await authed('post', `/api/sales/${sale.id}/void`, manager.accessToken)
      .send({ reason: 'Mistake' })
      .expect(409);
    const returned = await authed('post', `/api/sales/${sale.id}/returns`, manager.accessToken)
      .send({ items: [{ lineId: sale.items[0].id, quantity: 1, restock: true }], reason: 'Again' })
      .expect(409);

    expect(voided.body.error.code).toBe('SALE_NOT_VOIDABLE');
    expect(returned.body.error.code).toBe('SALE_NOT_RETURNABLE');
  });
});
