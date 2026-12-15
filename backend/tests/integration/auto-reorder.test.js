const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { AuditLog } = require('../../src/models/AuditLog');
const { PurchaseOrder } = require('../../src/models/PurchaseOrder');
const { Stock } = require('../../src/models/Stock');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct, createSupplier } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

/** A piece product at Rs 400 that is low at 5 or fewer in the warehouse (or the shop if shop-only). */
const createPacked = (name, extra = {}) =>
  createProduct({
    name,
    unitType: 'piece',
    salePrice: 40_000,
    lowStockThreshold: extra.shopOnly ? { shop: 5 } : { warehouse: 5 },
    ...extra,
  });

/** Buys `quantity` from `supplier` at `unitCost` through a received order, so it is the last supplier. */
async function buy(token, supplier, product, quantity, unitCost) {
  const created = await authed('post', '/api/purchase-orders', token)
    .send({
      supplierId: String(supplier._id),
      items: [{ productId: String(product._id), quantity, unitCost }],
    })
    .expect(201);
  await authed('post', `/api/purchase-orders/${created.body.data.purchaseOrder.id}/receive`, token)
    .send({})
    .expect(200);
}

const setShopStock = (product, quantity) =>
  Stock.updateOne({ product: product._id, location: 'shop' }, { quantity });

const sell = (token, product, quantity) =>
  authed('post', '/api/sales', token).send({
    clientRequestId: crypto.randomUUID(),
    items: [{ productId: String(product._id), quantity }],
    cashReceived: quantity * 40_000,
    expectedTotal: quantity * 40_000,
  });

const transferToShop = (token, product, quantity) =>
  authed('post', '/api/inventory/transfers', token).send({
    clientRequestId: crypto.randomUUID(),
    from: 'warehouse',
    to: 'shop',
    items: [{ productId: String(product._id), quantity }],
  });

const autoOrders = (token) => authed('get', '/api/purchase-orders/auto', token).expect(200);
const autoDrafts = () => PurchaseOrder.find({ source: 'auto', status: 'draft' }).lean();
const setExtraPercent = (token, body) =>
  authed('put', '/api/purchase-orders/auto/extra-percent', token).send(body);

/**
 * Oil was bought from Ahmed Traders at Rs 300 (20 in the warehouse), and 10 were sold this
 * month from the shop. Its warehouse stock is still above the low mark of 5.
 */
async function seedOil() {
  const manager = await loginAs('manager');
  const cashier = await loginAs('cashier');
  const supplier = await createSupplier({ name: 'Ahmed Traders' });
  const oil = await createPacked('Cooking Oil');
  await buy(manager.accessToken, supplier, oil, 20, 30_000);
  await setShopStock(oil, 10);
  await sell(cashier.accessToken, oil, 10).expect(201);
  return { manager, cashier, supplier, oil };
}

describe('automatic reorder drafts', () => {
  it('drafts last month’s sales plus 20% once the warehouse stock turns low', async () => {
    const { manager, supplier, oil } = await seedOil();

    await transferToShop(manager.accessToken, oil, 14).expect(201);
    expect(await autoDrafts()).toEqual([]);
    await transferToShop(manager.accessToken, oil, 2).expect(201);

    const [draft] = await autoDrafts();
    expect(draft).toMatchObject({
      supplier: supplier._id,
      supplierName: 'Ahmed Traders',
      createdBy: null,
      orderTotal: 12 * 30_000,
      items: [expect.objectContaining({ product: oil._id, quantity: 12, unitCost: 30_000 })],
    });
    const { body } = await autoOrders(manager.accessToken);
    expect(body.data).toMatchObject({ salesDays: 30, extraPercent: 20, lowProducts: [] });
    expect(body.data.purchaseOrders).toEqual([
      expect.objectContaining({
        source: 'auto',
        status: 'draft',
        createdBy: null,
        items: [
          expect.objectContaining({
            productName: 'Cooking Oil',
            quantity: 12,
            location: 'warehouse',
            stock: { warehouse: 4, shop: 16, total: 20 },
            soldQuantity: 10,
          }),
        ],
      }),
    ]);
    const list = await authed('get', '/api/purchase-orders', manager.accessToken).expect(200);
    expect(list.body.data.purchaseOrders.map((order) => order.status)).toEqual(['received']);

    // Still low and already drafted: nothing more is added.
    await transferToShop(manager.accessToken, oil, 2).expect(201);
    expect((await autoDrafts())[0].items).toHaveLength(1);
  });

  it("adds another low product of the same supplier to that supplier's draft", async () => {
    const { manager, cashier, supplier, oil } = await seedOil();
    const ghee = await createPacked('Ghee');
    await buy(manager.accessToken, supplier, ghee, 8, 50_000);
    await setShopStock(ghee, 5);
    await sell(cashier.accessToken, ghee, 5).expect(201);

    await transferToShop(manager.accessToken, oil, 16).expect(201);
    await transferToShop(manager.accessToken, ghee, 3).expect(201);

    const drafts = await autoDrafts();
    expect(drafts).toHaveLength(1);
    expect(drafts[0].items.map(({ productName, quantity }) => [productName, quantity])).toEqual([
      ['Cooking Oil', 12],
      ['Ghee', 6],
    ]);
    expect(drafts[0].orderTotal).toBe(12 * 30_000 + 6 * 50_000);
  });

  it('drafts a shop-only product when a sale takes the shop stock low', async () => {
    const manager = await loginAs('manager');
    const cashier = await loginAs('cashier');
    const supplier = await createSupplier();
    const eggs = await createPacked('Eggs', { shopOnly: true });
    await buy(manager.accessToken, supplier, eggs, 30, 2_000);

    await sell(cashier.accessToken, eggs, 20).expect(201);
    await sell(cashier.accessToken, eggs, 5).expect(201);

    const [draft] = await autoDrafts();
    expect(draft.items).toEqual([
      expect.objectContaining({ productName: 'Eggs', quantity: 30, location: 'shop' }),
    ]);
  });

  it('skips products already on an order, low in the shop only, or out of a rolled back change', async () => {
    const { manager, cashier, supplier, oil } = await seedOil();
    const ordered = await authed('post', '/api/purchase-orders', manager.accessToken)
      .send({
        supplierId: String(supplier._id),
        items: [{ productId: String(oil._id), quantity: 24, unitCost: 30_000 }],
      })
      .expect(201);
    await authed(
      'post',
      `/api/purchase-orders/${ordered.body.data.purchaseOrder.id}/order`,
      manager.accessToken,
    ).expect(200);
    await transferToShop(manager.accessToken, oil, 16).expect(201);

    const tea = await createPacked('Tea', { lowStockThreshold: { shop: 5 } });
    await buy(manager.accessToken, supplier, tea, 10, 20_000);
    await setShopStock(tea, 10);
    await sell(cashier.accessToken, tea, 6).expect(201);

    const rice = await createPacked('Rice');
    await buy(manager.accessToken, supplier, rice, 10, 20_000);
    // The rice transfer runs first and makes it low, but the tea line is short, so all of it rolls back.
    await authed('post', '/api/inventory/transfers', manager.accessToken)
      .send({
        clientRequestId: crypto.randomUUID(),
        from: 'warehouse',
        to: 'shop',
        items: [
          { productId: String(rice._id), quantity: 6 },
          { productId: String(tea._id), quantity: 50 },
        ],
      })
      .expect(409);

    expect(await autoDrafts()).toEqual([]);
  });

  it('lists low products it cannot draft and drafts the rest on request', async () => {
    const { manager, supplier, oil } = await seedOil();
    await createPacked('Salt', { stock: { warehouse: 2 } });
    const sugar = await createPacked('Sugar');
    await buy(manager.accessToken, supplier, sugar, 3, 10_000);
    await transferToShop(manager.accessToken, oil, 16).expect(201);
    const [draft] = await autoDrafts();
    await authed('post', `/api/purchase-orders/${draft._id}/cancel`, manager.accessToken).expect(
      200,
    );

    const { body } = await autoOrders(manager.accessToken);
    expect(body.data.purchaseOrders).toEqual([]);
    expect(body.data.lowProducts).toEqual([
      expect.objectContaining({ name: 'Cooking Oil', quantity: 12, reason: null }),
      expect.objectContaining({ name: 'Salt', supplier: null, reason: 'no_supplier' }),
      expect.objectContaining({
        name: 'Sugar',
        stock: { warehouse: 3, shop: 0, total: 3 },
        soldQuantity: 0,
        supplier: { id: String(supplier._id), name: supplier.name },
        reason: 'no_sales',
      }),
    ]);

    const check = await authed('post', '/api/purchase-orders/auto/check', manager.accessToken);
    expect(check.status).toBe(200);
    expect(check.body.data).toEqual({ drafted: 1 });
    expect((await autoDrafts()).map((order) => order.items.length)).toEqual([1]);
  });

  it('moves a draft to the purchase orders once it is ordered', async () => {
    const { manager, oil } = await seedOil();
    await transferToShop(manager.accessToken, oil, 16).expect(201);
    const [draft] = await autoDrafts();

    await authed('post', `/api/purchase-orders/${draft._id}/order`, manager.accessToken).expect(200);

    expect((await autoOrders(manager.accessToken)).body.data.purchaseOrders).toEqual([]);
    const list = await authed('get', '/api/purchase-orders?status=ordered', manager.accessToken);
    expect(list.body.data.purchaseOrders).toEqual([
      expect.objectContaining({ id: String(draft._id), source: 'auto', createdBy: null }),
    ]);
  });

  it('shows the drafts to management and lets only those with purchase orders draft them', async () => {
    const manager = await loginAs('manager');
    const cashier = await loginAs('cashier');

    await authed('get', '/api/purchase-orders/auto', cashier.accessToken).expect(403);
    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['purchaseOrders'] });
    await autoOrders(manager.accessToken);
    await authed('post', '/api/purchase-orders/auto/check', manager.accessToken).expect(403);
  });
});

describe('PUT /api/purchase-orders/auto/extra-percent', () => {
  /** A product bought from `supplier` with 50 sold this month; 56 are in the warehouse. */
  async function soldFifty(manager, cashier, supplier, name) {
    const product = await createPacked(name);
    await buy(manager.accessToken, supplier, product, 56, 20_000);
    await setShopStock(product, 50);
    await sell(cashier.accessToken, product, 50).expect(201);
    return product;
  }

  it('drafts the sales plus 20% by default, and the new percent for later drafts only', async () => {
    const manager = await loginAs('manager');
    const cashier = await loginAs('cashier');
    const supplier = await createSupplier();
    const rice = await soldFifty(manager, cashier, supplier, 'Rice');
    const flour = await soldFifty(manager, cashier, supplier, 'Flour');

    await transferToShop(manager.accessToken, rice, 51).expect(201);
    expect((await autoDrafts())[0].items).toEqual([
      expect.objectContaining({ productName: 'Rice', quantity: 60 }),
    ]);

    const saved = await setExtraPercent(manager.accessToken, { extraPercent: 30 }).expect(200);
    expect(saved.body.data.settings).toMatchObject({ reorderExtraPercent: 30 });
    await transferToShop(manager.accessToken, flour, 51).expect(201);

    const [draft] = await autoDrafts();
    expect(draft.items.map(({ productName, quantity }) => [productName, quantity])).toEqual([
      ['Rice', 60],
      ['Flour', 65],
    ]);
    expect((await autoOrders(manager.accessToken)).body.data.extraPercent).toBe(30);
  });

  it('lets the super_admin and those with purchase orders change it, and audits each change', async () => {
    const owner = await loginAs('super_admin');
    const manager = await loginAs('manager');
    const cashier = await loginAs('cashier');

    await setExtraPercent(cashier.accessToken, { extraPercent: 30 }).expect(403);
    await setExtraPercent(manager.accessToken, { extraPercent: 30 }).expect(200);
    await setExtraPercent(owner.accessToken, { extraPercent: 40 }).expect(200);
    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['purchaseOrders'] });
    await setExtraPercent(manager.accessToken, { extraPercent: 10 }).expect(403);

    const entries = await AuditLog.find({ action: 'settings.update' }).sort({ _id: 1 }).lean();
    expect(entries).toEqual([
      expect.objectContaining({
        actorName: 'Test manager',
        entityType: 'settings',
        changes: [{ field: 'reorderExtraPercent', from: 20, to: 30 }],
      }),
      expect.objectContaining({
        actorName: 'Test super_admin',
        changes: [{ field: 'reorderExtraPercent', from: 30, to: 40 }],
      }),
    ]);
  });

  it.each([
    ['a negative percent', { extraPercent: -1 }, 'extraPercent'],
    ['a percent over 200', { extraPercent: 201 }, 'extraPercent'],
    ['a fractional percent', { extraPercent: 1.5 }, 'extraPercent'],
    ['a text percent', { extraPercent: '30' }, 'extraPercent'],
    ['an unknown field', { extraPercent: 30, salesDays: 60 }, ''],
  ])('rejects %s', async (_label, body, field) => {
    const manager = await loginAs('manager');

    const response = await setExtraPercent(manager.accessToken, body).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
    expect((await autoOrders(manager.accessToken)).body.data.extraPercent).toBe(20);
  });
});
