const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { PendingCost } = require('../../src/models/PendingCost');
const { Product } = require('../../src/models/Product');
const { Sale } = require('../../src/models/Sale');
const { SaleCostAdjustment } = require('../../src/models/SaleCostAdjustment');
const { Stock } = require('../../src/models/Stock');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct, createSupplier } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

// Rs 50 a piece.
const PRICE = 5000;

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

/** A piece product with no stock and no cost unless given. */
const createSoap = (overrides = {}) =>
  createProduct({ name: 'Soap', unitType: 'piece', salePrice: PRICE, units: [], ...overrides });

/** Sells `quantity` pieces, past the stock if need be. */
const sell = (token, product, quantity) =>
  authed('post', '/api/sales', token)
    .send({
      clientRequestId: crypto.randomUUID(),
      items: [{ productId: String(product._id), quantity }],
      cashReceived: PRICE * quantity,
      expectedTotal: PRICE * quantity,
      allowShortStock: true,
    })
    .expect(201)
    .then((response) => response.body.data.sale);

const createOrder = (token, supplier, product, quantity, unitCost) =>
  authed('post', '/api/purchase-orders', token)
    .send({
      supplierId: String(supplier._id),
      items: [{ productId: String(product._id), quantity, unitCost }],
    })
    .expect(201)
    .then((response) => response.body.data.purchaseOrder);

const receiveOrder = (token, order) =>
  authed('post', `/api/purchase-orders/${order.id}/receive`, token).send({});

/** Orders `quantity` at `unitCost` a piece and receives it as ordered. */
async function receive(token, supplier, product, quantity, unitCost) {
  const order = await createOrder(token, supplier, product, quantity, unitCost);
  await receiveOrder(token, order).expect(200);
  return order;
}

const adjust = (token, product, body) =>
  authed('post', '/api/inventory/adjustments', token)
    .send({
      clientRequestId: crypto.randomUUID(),
      mode: 'delta',
      productId: String(product._id),
      location: 'warehouse',
      ...body,
    })
    .expect(201);

const detailOf = (token, sale) =>
  authed('get', `/api/sales/${sale.id}`, token)
    .expect(200)
    .then((response) => response.body.data.sale);

const totalStock = async (product) =>
  (await Stock.find({ product: product._id }).lean()).reduce((sum, row) => sum + row.quantity, 0);

const avgCostOf = async (product) => (await Product.findById(product._id).lean()).avgCost;

const pendingOf = (sale) => PendingCost.findOne({ sale: sale.id }).lean();

const sum = (values) => values.reduce((total, value) => total + value, 0);

/** The cost fields of a sale line. */
const costOf = ({ lineCost, costAdjustment, costPending }) => ({
  lineCost,
  costAdjustment,
  costPending,
});

async function setup() {
  const { accessToken } = await loginAs('manager');
  return { token: accessToken, supplier: await createSupplier() };
}

describe('settling pending costs with purchase orders', () => {
  it('settles a new product sold short at the cost of the stock that filled the hole', async () => {
    const { token, supplier } = await setup();
    const soap = await createSoap();
    const sale = await sell(token, soap, 6);
    expect(costOf(sale.items[0])).toEqual({ lineCost: 0, costAdjustment: 0, costPending: 6 });

    const order = await receive(token, supplier, soap, 10, 4500);

    const detail = await detailOf(token, sale);
    expect(costOf(detail.items[0])).toEqual({ lineCost: 0, costAdjustment: 27_000, costPending: 0 });
    expect(await avgCostOf(soap)).toBe(4500);
    expect(await totalStock(soap)).toBe(4);
    expect(detail.costAdjustments).toEqual([
      {
        id: expect.any(String),
        lineId: sale.items[0].id,
        productName: 'Soap',
        quantity: 6,
        fromUnitCost: 0,
        toUnitCost: 4500,
        amount: 27_000,
        kind: 'settled',
        source: { kind: 'purchase_order', label: order.poNumber },
        createdAt: expect.any(String),
      },
    ]);
    const [adjustment] = await SaleCostAdjustment.find().lean();
    expect(String(adjustment.source.id)).toBe(order.id);
    expect(await pendingOf(sale)).toMatchObject({
      invoiceNo: sale.invoiceNo,
      quantity: 6,
      remaining: 0,
      provisionalUnitCost: 0,
      status: 'settled',
    });
  });

  it('shows the settled cost in the profit reports and the rest as stock', async () => {
    const owner = await loginAs('super_admin', 'owner@example.com');
    const { token, supplier } = await setup();
    const soap = await createSoap();
    await sell(token, soap, 6);
    const report = (path) =>
      authed('get', `/api/reports/${path}`, owner.accessToken)
        .expect(200)
        .then((response) => response.body.data);
    const reconciled = { revenue: 30_000, cost: 27_000, grossProfit: 3000, margin: 10 };

    expect((await report('profit')).totals).toMatchObject({ cost: 0, costPendingLines: 1 });
    await receive(token, supplier, soap, 10, 4500);

    const profit = await report('profit');
    expect(profit.totals).toMatchObject({ ...reconciled, costPendingLines: 0 });
    expect(profit.products[0]).toMatchObject({ ...reconciled, costPending: 0 });
    expect(await report('sales-summary')).toMatchObject({
      summary: { grossProfit: 3000 },
      costPendingLines: 0,
    });
    expect((await report(`products/${soap._id}`)).period).toMatchObject(reconciled);
    expect((await report('stock-value')).total).toBe(18_000);
  });

  it('settles part with each receipt at its own cost', async () => {
    const { token, supplier } = await setup();
    const soap = await createSoap();
    const sale = await sell(token, soap, 6);

    await receive(token, supplier, soap, 4, 4500);
    expect(costOf((await detailOf(token, sale)).items[0])).toEqual({
      lineCost: 0,
      costAdjustment: 18_000,
      costPending: 2,
    });

    await receive(token, supplier, soap, 6, 4800);
    const detail = await detailOf(token, sale);
    expect(costOf(detail.items[0])).toEqual({ lineCost: 0, costAdjustment: 27_600, costPending: 0 });
    expect(detail.costAdjustments).toEqual([
      expect.objectContaining({ quantity: 4, toUnitCost: 4500, amount: 18_000, kind: 'settled' }),
      expect.objectContaining({ quantity: 2, toUnitCost: 4800, amount: 9600, kind: 'settled' }),
    ]);
    expect(await totalStock(soap)).toBe(4);
    expect(await avgCostOf(soap)).toBe(4800);
  });

  it('settles the oldest sale first', async () => {
    const { token, supplier } = await setup();
    const soap = await createSoap();
    const first = await sell(token, soap, 3);
    const second = await sell(token, soap, 3);

    await receive(token, supplier, soap, 4, 4500);

    expect(costOf((await detailOf(token, first)).items[0])).toMatchObject({
      costAdjustment: 13_500,
      costPending: 0,
    });
    expect(costOf((await detailOf(token, second)).items[0])).toMatchObject({
      costAdjustment: 4500,
      costPending: 2,
    });
    expect(await pendingOf(first)).toMatchObject({ remaining: 0, status: 'settled' });
    expect(await pendingOf(second)).toMatchObject({ remaining: 2, status: 'open' });
  });

  it('settles only the difference from the cost the sale used', async () => {
    const { token, supplier } = await setup();
    const soap = await createSoap({ avgCost: 4000, stock: { shop: 2 } });
    const sale = await sell(token, soap, 6);
    expect(costOf(sale.items[0])).toEqual({ lineCost: 24_000, costAdjustment: 0, costPending: 4 });

    await receive(token, supplier, soap, 10, 4500);

    const detail = await detailOf(token, sale);
    expect(costOf(detail.items[0])).toEqual({ lineCost: 24_000, costAdjustment: 2000, costPending: 0 });
    expect(detail.costAdjustments).toEqual([
      expect.objectContaining({ quantity: 4, fromUnitCost: 4000, toUnitCost: 4500, amount: 2000 }),
    ]);
  });

  it('leaves a hole older than the sale out of its pending cost and fills it first', async () => {
    const { token, supplier } = await setup();
    // Stock below zero from before pending costs were recorded.
    const soap = await createSoap({ stock: { warehouse: -4 } });

    const sale = await sell(token, soap, 3);
    expect(sale.items[0].costPending).toBe(3);

    await receive(token, supplier, soap, 5, 4500);

    expect(costOf((await detailOf(token, sale)).items[0])).toMatchObject({
      costAdjustment: 4500,
      costPending: 2,
    });
    expect(await totalStock(soap)).toBe(-2);
  });

  it('counts the stock of both locations, so a sale from the shop can be short', async () => {
    const { token } = await setup();
    const soap = await createSoap({ stock: { warehouse: -5, shop: 8 } });

    const sale = await sell(token, soap, 5);

    expect(sale.items[0].costPending).toBe(2);
  });
});

describe('cancelling pending costs', () => {
  it("cancels a voided sale's pending cost and leaves the other sale's for the next receipt", async () => {
    const { token, supplier } = await setup();
    const soap = await createSoap();
    const voided = await sell(token, soap, 3);
    const kept = await sell(token, soap, 3);

    const response = await authed('post', `/api/sales/${voided.id}/void`, token)
      .send({ reason: 'Wrong item' })
      .expect(200);
    expect(response.body.data.sale.items[0].costPending).toBe(0);
    expect((await detailOf(token, voided)).costAdjustments).toEqual([
      expect.objectContaining({
        quantity: 3,
        fromUnitCost: 0,
        toUnitCost: 0,
        amount: 0,
        kind: 'cancelled',
        source: { kind: 'sale', label: voided.invoiceNo },
      }),
    ]);
    expect((await detailOf(token, kept)).items[0].costPending).toBe(3);

    await receive(token, supplier, soap, 4, 4500);

    expect((await detailOf(token, voided)).costAdjustments).toHaveLength(1);
    expect(costOf((await detailOf(token, kept)).items[0])).toMatchObject({
      costAdjustment: 13_500,
      costPending: 0,
    });
    expect(await totalStock(soap)).toBe(1);
  });

  it('cancels the pending cost of restocked returned pieces and reverses the cost with its adjustments', async () => {
    const { token, supplier } = await setup();
    const soap = await createSoap();
    const sale = await sell(token, soap, 6);
    await receive(token, supplier, soap, 4, 4500);

    const response = await authed('post', `/api/sales/${sale.id}/returns`, token)
      .send({ items: [{ lineId: sale.items[0].id, quantity: 1, restock: true }], reason: 'Unopened' })
      .expect(201);

    expect(response.body.data.sale.items[0].costPending).toBe(1);
    // A sixth of lineCost + costAdjustment (0 + 18,000).
    const stored = await Sale.findById(sale.id).lean();
    expect(stored.returns[0].items[0].cost).toBe(3000);

    await receive(token, supplier, soap, 10, 4800);

    const detail = await detailOf(token, sale);
    expect(costOf(detail.items[0])).toEqual({ lineCost: 0, costAdjustment: 22_800, costPending: 0 });
    expect(detail.costAdjustments.map(({ kind, quantity, amount }) => [kind, quantity, amount])).toEqual(
      [
        ['settled', 4, 18_000],
        ['cancelled', 1, 0],
        ['settled', 1, 4800],
      ],
    );
    expect(await totalStock(soap)).toBe(9);
  });

  it('keeps the pending cost of spoiled returned pieces for the next receipt', async () => {
    const { token, supplier } = await setup();
    const soap = await createSoap();
    const sale = await sell(token, soap, 3);

    const response = await authed('post', `/api/sales/${sale.id}/returns`, token)
      .send({ items: [{ lineId: sale.items[0].id, quantity: 1, restock: false }], reason: 'Torn' })
      .expect(201);
    expect(response.body.data.sale.items[0].costPending).toBe(3);

    await receive(token, supplier, soap, 5, 4500);

    expect(costOf((await detailOf(token, sale)).items[0])).toEqual({
      lineCost: 0,
      costAdjustment: 13_500,
      costPending: 0,
    });
    expect(await totalStock(soap)).toBe(2);
  });
});

describe('stock found without a cost', () => {
  it('closes pending costs at the provisional cost on a stock in and a stock count', async () => {
    const { token } = await setup();
    const soap = await createSoap({ avgCost: 4000 });
    const sale = await sell(token, soap, 5);

    await adjust(token, soap, { quantity: 2, reason: 'stock_in' });
    const started = await authed('post', '/api/inventory/counts', token)
      .send({ clientRequestId: crypto.randomUUID(), location: 'warehouse' })
      .expect(201);
    const { count } = started.body.data;
    await authed('patch', `/api/inventory/counts/${count.id}/lines`, token)
      .send({ items: [{ productId: String(soap._id), countedQuantity: 0 }] })
      .expect(200);
    await authed('post', `/api/inventory/counts/${count.id}/complete`, token).expect(200);

    const detail = await detailOf(token, sale);
    expect(costOf(detail.items[0])).toEqual({ lineCost: 20_000, costAdjustment: 0, costPending: 0 });
    const closed = { fromUnitCost: 4000, toUnitCost: 4000, amount: 0, kind: 'closed' };
    expect(detail.costAdjustments).toEqual([
      expect.objectContaining({ ...closed, quantity: 2, source: { kind: 'adjustment', label: '' } }),
      expect.objectContaining({
        ...closed,
        quantity: 3,
        source: { kind: 'stock_count', label: count.countNumber },
      }),
    ]);
    expect(await pendingOf(sale)).toMatchObject({ remaining: 0, status: 'closed' });
  });

  it('settles pending costs at the unit cost of opening stock', async () => {
    const { token } = await setup();
    const soap = await createSoap();
    const sale = await sell(token, soap, 2);

    await adjust(token, soap, { quantity: 5, reason: 'opening_stock', unitCost: 4200 });

    const detail = await detailOf(token, sale);
    expect(detail.items[0].costAdjustment).toBe(8400);
    expect(detail.costAdjustments).toEqual([
      expect.objectContaining({
        quantity: 2,
        fromUnitCost: 0,
        toUnitCost: 4200,
        amount: 8400,
        kind: 'settled',
        source: { kind: 'opening', label: '' },
      }),
    ]);
  });
});

describe('concurrent and repeated requests', () => {
  it('settles once when the same purchase order is received twice', async () => {
    const { token, supplier } = await setup();
    const soap = await createSoap();
    const sale = await sell(token, soap, 6);
    const order = await createOrder(token, supplier, soap, 10, 4500);

    const responses = await Promise.all([receiveOrder(token, order), receiveOrder(token, order)]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await SaleCostAdjustment.countDocuments()).toBe(1);
    expect((await detailOf(token, sale)).items[0].costAdjustment).toBe(27_000);
  });

  it('keeps the open pending cost equal to the hole with concurrent short sales and a receipt', async () => {
    const { token, supplier } = await setup();
    const soap = await createSoap();
    const order = await createOrder(token, supplier, soap, 5, 4500);

    await Promise.all([
      sell(token, soap, 3),
      sell(token, soap, 2),
      sell(token, soap, 4),
      receiveOrder(token, order).expect(200),
    ]);

    expect(await totalStock(soap)).toBe(-4);
    const rows = await PendingCost.find().lean();
    expect(sum(rows.map((row) => row.remaining))).toBe(4);
    const adjustments = await SaleCostAdjustment.find().lean();
    const settled = sum(adjustments.map((adjustment) => adjustment.quantity));
    expect(sum(rows.map((row) => row.quantity)) - 4).toBe(settled);
    expect(sum(adjustments.map((adjustment) => adjustment.amount))).toBe(settled * 4500);
    const lines = (await Sale.find().lean()).map((sale) => sale.items[0]);
    expect(sum(lines.map((line) => line.costAdjustment))).toBe(settled * 4500);
    expect(sum(lines.map((line) => line.costPending))).toBe(4);
  });
});

describe('offline sales and visibility', () => {
  it('records a pending cost for an offline sale synced short', async () => {
    const { token } = await setup();
    const soap = await createSoap();
    const soldAt = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

    const response = await authed('post', '/api/sales/offline', token)
      .send({
        clientRequestId: crypto.randomUUID(),
        offlineNo: 'OFF-K7Q2-000001',
        soldAt,
        items: [{ productId: String(soap._id), quantity: 3, unitPrice: PRICE }],
        cashReceived: 3 * PRICE,
        expectedTotal: 3 * PRICE,
      })
      .expect(201);

    const { sale } = response.body.data;
    expect(sale.items[0].costPending).toBe(3);
    const pending = await pendingOf(sale);
    expect(pending).toMatchObject({ quantity: 3, remaining: 3, status: 'open' });
    expect(pending.soldAt.toISOString()).toBe(soldAt);
  });

  it('shows cost changes to a manager and none of them to a cashier', async () => {
    const cashier = await loginAs('cashier');
    const { token, supplier } = await setup();
    const soap = await createSoap();
    const sale = await sell(cashier.accessToken, soap, 6);
    await receive(token, supplier, soap, 10, 4500);

    const forCashier = await detailOf(cashier.accessToken, sale);
    expect(forCashier).not.toHaveProperty('costAdjustments');
    for (const field of ['lineCost', 'costAdjustment', 'costPending']) {
      expect(sale.items[0]).not.toHaveProperty(field);
      expect(forCashier.items[0]).not.toHaveProperty(field);
    }

    const forManager = await detailOf(token, sale);
    expect(costOf(forManager.items[0])).toEqual({ lineCost: 0, costAdjustment: 27_000, costPending: 0 });
    expect(forManager.costAdjustments).toHaveLength(1);
  });
});
