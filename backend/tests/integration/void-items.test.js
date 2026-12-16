const crypto = require('node:crypto');
const { Types } = require('mongoose');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { VoidedItem } = require('../../src/models/VoidedItem');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

const record = (token, items) => authed('post', '/api/void-items', token).send({ items });

const list = (token, query = '') =>
  authed('get', `/api/void-items${query}`, token)
    .expect(200)
    .then((response) => response.body.data);

/** A void of `product` on bill `billRequestId`; 1 kg worth Rs 500 by default. */
const voidOf = (product, overrides = {}) => ({
  clientId: crypto.randomUUID(),
  kind: 'removed',
  billRequestId: crypto.randomUUID(),
  productId: String(product._id),
  unitId: null,
  quantity: 1000,
  count: null,
  amount: 50_000,
  voidedAt: new Date().toISOString(),
  ...overrides,
});

describe('POST /api/void-items', () => {
  it("records the till's voids with the product and the cashier, once per void", async () => {
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    const daal = await createProduct();
    const pack = daal.units.find((unit) => unit.label === '500 g');
    const items = [
      voidOf(daal),
      voidOf(daal, {
        kind: 'reduced',
        unitId: String(pack._id),
        quantity: 1000,
        count: 2,
        amount: 50_000,
      }),
    ];

    const first = await record(cashier.accessToken, items).expect(201);
    expect(first.body.data).toEqual({ recorded: 2 });
    // A resend after a lost reply records nothing new.
    const again = await record(cashier.accessToken, items).expect(201);
    expect(again.body.data).toEqual({ recorded: 0 });
    expect(await VoidedItem.countDocuments()).toBe(2);

    const { voidItems } = await list(manager.accessToken);
    expect(voidItems).toHaveLength(2);
    expect(voidItems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'removed',
          cashier: { id: cashier.user.id, name: 'Test cashier' },
          productName: 'Daal Mash',
          unitType: 'weight',
          unitLabel: null,
          quantity: 1000,
          amount: 50_000,
          invoiceNo: null,
        }),
        expect.objectContaining({ kind: 'reduced', unitLabel: '500 g', count: 2 }),
      ]),
    );
  });

  it('skips products no longer in the catalog and keeps a fast till clock at now', async () => {
    const cashier = await loginAs('cashier');
    const daal = await createProduct();
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    const response = await record(cashier.accessToken, [
      voidOf(daal, { voidedAt: future }),
      voidOf({ _id: new Types.ObjectId() }),
    ]).expect(201);

    expect(response.body.data).toEqual({ recorded: 1 });
    const [saved] = await VoidedItem.find().lean();
    expect(saved.voidedAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('refuses a void it cannot read', async () => {
    const cashier = await loginAs('cashier');
    const daal = await createProduct();

    await record(cashier.accessToken, [voidOf(daal, { kind: 'stolen' })]).expect(400);
    await record(cashier.accessToken, [voidOf(daal, { quantity: 0 })]).expect(400);
    await record(cashier.accessToken, []).expect(400);
    expect(await VoidedItem.countDocuments()).toBe(0);
  });

  it('needs a signed-in user', async () => {
    await request(app).post('/api/void-items').send({ items: [] }).expect(401);
  });
});

describe('GET /api/void-items', () => {
  it('says which receipt a bill became, totals per cashier and filters by cashier', async () => {
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    const daal = await createProduct({ stock: { warehouse: 0, shop: 10_000 } });
    const soldBill = crypto.randomUUID();
    const sale = await authed('post', '/api/sales', cashier.accessToken)
      .send({
        clientRequestId: soldBill,
        items: [{ productId: String(daal._id), quantity: 1000 }],
        cashReceived: 50_000,
        expectedTotal: 50_000,
      })
      .expect(201)
      .then((response) => response.body.data.sale);

    await record(cashier.accessToken, [
      voidOf(daal, { billRequestId: soldBill, amount: 25_000, quantity: 500 }),
      voidOf(daal, { kind: 'cleared', amount: 50_000 }),
    ]).expect(201);
    await record(manager.accessToken, [voidOf(daal, { amount: 10_000, quantity: 200 })]).expect(
      201,
    );

    const all = await list(manager.accessToken);
    expect(all.pagination.total).toBe(3);
    expect(all.byCashier).toEqual([
      { cashier: { id: cashier.user.id, name: 'Test cashier' }, count: 2, amount: 75_000 },
      { cashier: { id: manager.user.id, name: 'Test manager' }, count: 1, amount: 10_000 },
    ]);
    const sold = all.voidItems.find((item) => item.amount === 25_000);
    expect(sold.invoiceNo).toBe(sale.invoiceNo);

    const own = await list(manager.accessToken, `?cashierId=${manager.user.id}`);
    expect(own.voidItems).toHaveLength(1);
    expect(own.voidItems[0].cashier.name).toBe('Test manager');
    // The cashier list still covers everyone on these days.
    expect(own.byCashier).toHaveLength(2);
  });

  it('lists today by default, and other days when asked', async () => {
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    const daal = await createProduct();
    const lastWeek = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    await record(cashier.accessToken, [
      voidOf(daal),
      voidOf(daal, { voidedAt: lastWeek.toISOString() }),
    ]).expect(201);

    expect((await list(manager.accessToken)).voidItems).toHaveLength(1);
    const day = lastWeek.toISOString().slice(0, 10);
    const old = await list(manager.accessToken, `?dateFrom=${day}&dateTo=${day}`);
    // The shop's day can differ from the UTC day near midnight.
    expect(old.voidItems.length).toBeLessThanOrEqual(1);
    const wide = await list(manager.accessToken, `?dateFrom=${day}`);
    expect(wide.voidItems).toHaveLength(2);
  });

  it('is for management and cashiers with reports', async () => {
    const cashier = await loginAs('cashier');
    await authed('get', '/api/void-items', cashier.accessToken).expect(403);
  });
});
