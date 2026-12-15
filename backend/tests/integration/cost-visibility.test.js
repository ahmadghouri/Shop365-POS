const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createCategory, createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

/** A manager with the `reports` switch on or off. */
async function loginManager(reports) {
  const session = await createUserAndLogin(app, {
    role: 'manager',
    email: 'manager@example.com',
    name: 'Test manager',
  });
  if (!reports) {
    await User.updateOne({ email: 'manager@example.com' }, { deniedPermissions: ['reports'] });
  }
  return session.accessToken;
}

const createBag = () =>
  createProduct({
    name: 'Atta 50 kg bag',
    unitType: 'piece',
    salePrice: 600_000,
    avgCost: 500_000,
    lastCost: 500_000,
    stock: { warehouse: 4, shop: 4 },
  });

const sell = (token, product) =>
  authed('post', '/api/sales', token)
    .send({
      clientRequestId: crypto.randomUUID(),
      items: [{ productId: String(product._id), quantity: 1 }],
      cashReceived: 600_000,
      expectedTotal: 600_000,
    })
    .expect(201)
    .then((response) => response.body.data.sale);

describe.each([
  ['off', false],
  ['on', true],
])('cost fields for a manager with reports %s', (label, reports) => {
  // Each cost field is present exactly when the manager may see cost.
  const expectCost = (object, fields) => {
    for (const field of fields) {
      expect(field in object).toBe(reports);
    }
  };

  it('products: list, detail, create and update', async () => {
    const token = await loginManager(reports);
    const bag = await createBag();
    const category = await createCategory();

    const list = await authed('get', '/api/products', token).expect(200);
    expectCost(list.body.data.products[0], ['avgCost', 'lastCost']);
    const detail = await authed('get', `/api/products/${bag._id}`, token).expect(200);
    expectCost(detail.body.data.product, ['avgCost', 'lastCost']);
    const created = await authed('post', '/api/products', token)
      .send({ name: 'Cheeni', categoryId: String(category._id), unitType: 'weight', salePrice: 15_000 })
      .expect(201);
    expectCost(created.body.data.product, ['avgCost', 'lastCost']);
    const updated = await authed('patch', `/api/products/${bag._id}`, token)
      .send({ salePrice: 610_000 })
      .expect(200);
    expectCost(updated.body.data.product, ['avgCost', 'lastCost']);
    // Setting the average cost needs the same permission as seeing it.
    await authed('patch', `/api/products/${bag._id}`, token)
      .send({ avgCost: 1 })
      .expect(reports ? 200 : 403);
  });

  it('stock movements and adjustments', async () => {
    const token = await loginManager(reports);
    const bag = await createBag();

    const adjusted = await authed('post', '/api/inventory/adjustments', token)
      .send({
        clientRequestId: crypto.randomUUID(),
        mode: 'delta',
        productId: String(bag._id),
        location: 'warehouse',
        quantity: 1,
        reason: 'stock_in',
        unitCost: 480_000,
      })
      .expect(201);
    expectCost(adjusted.body.data.movement, ['unitCost']);
    const list = await authed('get', '/api/inventory/movements', token).expect(200);
    expectCost(list.body.data.movements[0], ['unitCost']);
  });

  it('stock counts: lines and variance values', async () => {
    const token = await loginManager(reports);
    const bag = await createBag();

    const started = await authed('post', '/api/inventory/counts', token)
      .send({ clientRequestId: crypto.randomUUID(), location: 'shop' })
      .expect(201);
    const { id } = started.body.data.count;
    await authed('patch', `/api/inventory/counts/${id}/lines`, token)
      .send({ items: [{ productId: String(bag._id), countedQuantity: 3 }] })
      .expect(200);
    const completed = await authed('post', `/api/inventory/counts/${id}/complete`, token).expect(200);
    const { count } = completed.body.data;
    expectCost(count.items[0], ['unitCost', 'varianceValue']);
    expectCost(count.summary, ['shortageValue', 'excessValue', 'netValue']);
    expect(count.summary).toMatchObject({ shortageCount: 1, countedCount: 1 });
    const list = await authed('get', '/api/inventory/counts', token).expect(200);
    expectCost(list.body.data.counts[0].summary, ['shortageValue', 'excessValue', 'netValue']);
  });

  it('conversions: value and unit costs', async () => {
    const token = await loginManager(reports);
    const bag = await createBag();
    const atta = await createProduct({ name: 'Atta (loose)', salePrice: 13_000, avgCost: 12_000 });

    const created = await authed('post', '/api/inventory/conversions', token)
      .send({
        clientRequestId: crypto.randomUUID(),
        location: 'warehouse',
        from: { productId: String(bag._id), quantity: 1 },
        to: { productId: String(atta._id), quantity: 50_000 },
      })
      .expect(201);
    const { conversion } = created.body.data;
    expectCost(conversion, ['value']);
    expectCost(conversion.from, ['unitCost']);
    expectCost(conversion.to, ['unitCost']);
    const list = await authed('get', '/api/inventory/conversions', token).expect(200);
    expectCost(list.body.data.conversions[0], ['value']);
    expectCost(list.body.data.conversions[0].to, ['unitCost']);
  });

  it('sales: line cost on create, detail, return and void', async () => {
    const token = await loginManager(reports);
    const bag = await createBag();

    const sale = await sell(token, bag);
    expectCost(sale.items[0], ['lineCost']);
    const detail = await authed('get', `/api/sales/${sale.id}`, token).expect(200);
    expectCost(detail.body.data.sale.items[0], ['lineCost']);
    const returned = await authed('post', `/api/sales/${sale.id}/returns`, token)
      .send({ items: [{ lineId: sale.items[0].id, quantity: 1, restock: true }], reason: 'Torn' })
      .expect(201);
    expectCost(returned.body.data.sale.items[0], ['lineCost']);
    const other = await sell(token, bag);
    const voided = await authed('post', `/api/sales/${other.id}/void`, token)
      .send({ reason: 'Wrong item' })
      .expect(200);
    expectCost(voided.body.data.sale.items[0], ['lineCost']);
  });

  it('sales summary: gross profit', async () => {
    const token = await loginManager(reports);
    await sell(token, await createBag());

    const summary = await authed('get', '/api/reports/sales-summary', token).expect(200);
    expectCost(summary.body.data.summary, ['grossProfit']);
  });
});
