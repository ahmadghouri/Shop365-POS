const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { AuditLog } = require('../../src/models/AuditLog');
const { Stock } = require('../../src/models/Stock');
const { StockBatch } = require('../../src/models/StockBatch');
const { StockMovement } = require('../../src/models/StockMovement');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createCategory, createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

const startCount = (token, body) =>
  authed('post', '/api/inventory/counts', token).send({
    clientRequestId: crypto.randomUUID(),
    location: 'shop',
    ...body,
  });

const saveLines = (token, countId, items) =>
  authed('patch', `/api/inventory/counts/${countId}/lines`, token).send({ items });

const complete = (token, countId) =>
  authed('post', `/api/inventory/counts/${countId}/complete`, token).send();

const line = (product, countedQuantity) => ({ productId: String(product._id), countedQuantity });

const stockAt = async (product, location) =>
  (await Stock.findOne({ product: product._id, location }).lean()).quantity;

describe('stock count access control', () => {
  const id = 'a'.repeat(24);
  const routes = [
    ['get', '/api/inventory/counts'],
    ['post', '/api/inventory/counts'],
    ['get', `/api/inventory/counts/${id}`],
    ['patch', `/api/inventory/counts/${id}/lines`],
    ['post', `/api/inventory/counts/${id}/complete`],
    ['post', `/api/inventory/counts/${id}/cancel`],
  ];

  it.each(routes)('rejects a cashier on %s %s with 403', async (method, path) => {
    const { accessToken } = await loginAs('cashier');
    const response = await authed(method, path, accessToken).send({}).expect(403);
    expect(response.body.error.code).toBe('PERMISSION_DENIED');
  });

  it('rejects a manager without the stock permission', async () => {
    const manager = await loginAs('manager');
    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['stock'] });
    await createProduct({ stock: { shop: 1000 } });

    const response = await startCount(manager.accessToken).expect(403);
    expect(response.body.error.code).toBe('PERMISSION_DENIED');
    await authed('get', '/api/inventory/counts', manager.accessToken).expect(200);
  });
});

describe('stock count sessions', () => {
  it('starts with every active product of the location and its stock', async () => {
    const { accessToken } = await loginAs('manager');
    const daal = await createProduct({ stock: { warehouse: 9000, shop: 3000 } });
    const meat = await createProduct({ name: 'Chicken', shopOnly: true, stock: { shop: 2000 } });
    await createProduct({ name: 'Old item', isActive: false });

    const shop = await startCount(accessToken, { note: 'Monthly' }).expect(201);
    expect(shop.body.data.count).toMatchObject({
      countNumber: 'CNT-000001',
      location: 'shop',
      status: 'open',
      note: 'Monthly',
      category: null,
      summary: { itemCount: 2, countedCount: 0 },
      items: [
        { productId: String(meat._id), systemQuantity: 2000, countedQuantity: null, variance: null },
        { productId: String(daal._id), systemQuantity: 3000, countedQuantity: null, variance: null },
      ],
    });

    // Shop-only products are never in the warehouse.
    const warehouse = await startCount(accessToken, { location: 'warehouse' }).expect(201);
    expect(warehouse.body.data.count.items).toEqual([
      expect.objectContaining({ productId: String(daal._id), systemQuantity: 9000 }),
    ]);
  });

  it('counts one category only and replays the same request id', async () => {
    const { accessToken } = await loginAs('manager');
    const spices = await createCategory({ name: 'Spices' });
    const chilli = await createProduct({ name: 'Chilli', category: spices._id });
    await createProduct();

    const body = { clientRequestId: crypto.randomUUID(), categoryId: String(spices._id) };
    const first = await startCount(accessToken, body).expect(201);
    expect(first.body.data.count.category).toEqual({ id: String(spices._id), name: 'Spices' });
    expect(first.body.data.count.items.map((item) => item.productId)).toEqual([String(chilli._id)]);

    const replay = await startCount(accessToken, body).expect(200);
    expect(replay.body.data.count.id).toBe(first.body.data.count.id);
  });

  it('corrects only counted lines that differ, against the stock when the line was counted', async () => {
    const { accessToken } = await loginAs('manager');
    const daal = await createProduct({ avgCost: 40_000, stock: { shop: 5000 } });
    const oil = await createProduct({
      name: 'Oil',
      unitType: 'piece',
      salePrice: 60_000,
      avgCost: 50_000,
      stock: { shop: 10 },
    });
    const rice = await createProduct({ name: 'Rice', stock: { shop: 7000 } });
    const sugar = await createProduct({ name: 'Sugar', stock: { shop: 2000 } });

    const { count } = (await startCount(accessToken).expect(201)).body.data;
    // 300 g of daal sold before its shelf was counted: the line snapshots the stock at that moment.
    await Stock.updateOne({ product: daal._id, location: 'shop' }, { $inc: { quantity: -300 } });
    const saved = await saveLines(accessToken, count.id, [
      line(daal, 4250),
      line(oil, 12),
      line(sugar, 2000),
      line(rice, 100),
    ]).expect(200);
    expect(saved.body.data.count.summary.countedCount).toBe(4);
    const savedDaal = saved.body.data.count.items.find((item) => item.productId === daal.id);
    expect(savedDaal).toMatchObject({ systemQuantity: 4700, countedQuantity: 4250 });
    // Clearing a line takes it out of the count again.
    await saveLines(accessToken, count.id, [line(rice, null)]).expect(200);

    // 500 g of daal sold after counting: only the shelf difference (4250 - 4700) is corrected.
    await Stock.updateOne({ product: daal._id, location: 'shop' }, { $inc: { quantity: -500 } });

    const response = await complete(accessToken, count.id).expect(200);
    const completed = response.body.data.count;
    expect(completed.status).toBe('completed');
    const byId = Object.fromEntries(completed.items.map((item) => [item.productId, item]));
    expect(byId[daal.id]).toMatchObject({
      systemQuantity: 4700,
      countedQuantity: 4250,
      variance: -450,
      unitCost: 40_000,
      varianceValue: -18_000,
    });
    expect(byId[oil.id]).toMatchObject({ variance: 2, unitCost: 50_000, varianceValue: 100_000 });
    expect(byId[sugar.id]).toMatchObject({ variance: 0, varianceValue: 0 });
    expect(byId[rice.id]).toMatchObject({ countedQuantity: null, variance: null });
    expect(completed.summary).toEqual({
      itemCount: 4,
      countedCount: 3,
      shortageCount: 1,
      excessCount: 1,
      shortageValue: 18_000,
      excessValue: 100_000,
      netValue: 82_000,
    });

    expect(await stockAt(daal, 'shop')).toBe(3750);
    expect(await stockAt(oil, 'shop')).toBe(12);
    expect(await stockAt(rice, 'shop')).toBe(7000);
    expect(await stockAt(sugar, 'shop')).toBe(2000);

    const movements = await StockMovement.find().sort({ productName: 1 }).lean();
    expect(movements).toMatchObject([
      { productName: 'Daal Mash', type: 'adjustment', reason: 'count_correction', quantity: -450, balanceAfter: 3750 },
      { productName: 'Oil', type: 'adjustment', reason: 'count_correction', quantity: 2, balanceAfter: 12 },
    ]);
    expect(String(movements[0].ref.id)).toBe(count.id);
    expect(await AuditLog.countDocuments({ action: 'stock.count' })).toBe(1);

    // A retried completion returns the count and changes nothing.
    await complete(accessToken, count.id).expect(200);
    expect(await StockMovement.countDocuments()).toBe(2);
  });

  it('takes a shortage out of the earliest-expiring batch', async () => {
    const { accessToken } = await loginAs('manager');
    const daal = await createProduct({ stock: { shop: 3000 } });
    await StockBatch.create([
      { product: daal._id, location: 'shop', expiryDate: new Date('2030-02-01'), quantity: 1000 },
      { product: daal._id, location: 'shop', expiryDate: new Date('2030-01-01'), quantity: 1000 },
    ]);

    const { count } = (await startCount(accessToken).expect(201)).body.data;
    await saveLines(accessToken, count.id, [line(daal, 2400)]).expect(200);
    await complete(accessToken, count.id).expect(200);

    const batches = await StockBatch.find().sort({ expiryDate: 1 }).lean();
    expect(batches.map((batch) => batch.quantity)).toEqual([400, 1000]);
  });

  it('rejects lines of products outside the count and changes to a closed count', async () => {
    const { accessToken } = await loginAs('manager');
    const daal = await createProduct({ stock: { shop: 1000 } });
    const meat = await createProduct({ name: 'Chicken', shopOnly: true });

    const { count } = (await startCount(accessToken, { location: 'warehouse' }).expect(201)).body.data;
    const unknown = await saveLines(accessToken, count.id, [line(meat, 5)]).expect(400);
    expect(unknown.body.error.code).toBe('COUNT_LINE_NOT_FOUND');

    await authed('post', `/api/inventory/counts/${count.id}/cancel`, accessToken).expect(200);
    const closed = await saveLines(accessToken, count.id, [line(daal, 5)]).expect(409);
    expect(closed.body.error.code).toBe('COUNT_NOT_OPEN');
    const completeCancelled = await complete(accessToken, count.id).expect(409);
    expect(completeCancelled.body.error.code).toBe('COUNT_NOT_OPEN');
    expect(await StockMovement.countDocuments()).toBe(0);
  });

  it('lists counts newest first without their lines', async () => {
    const { accessToken } = await loginAs('manager');
    await createProduct({ stock: { shop: 1000 } });
    await startCount(accessToken).expect(201);
    await startCount(accessToken, { location: 'warehouse' }).expect(201);

    const response = await authed('get', '/api/inventory/counts?location=shop', accessToken).expect(200);
    expect(response.body.data.counts).toHaveLength(1);
    expect(response.body.data.counts[0]).not.toHaveProperty('items');
    expect(response.body.data.counts[0].summary.itemCount).toBe(1);
  });
});
