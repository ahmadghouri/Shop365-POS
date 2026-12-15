const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { PendingCost } = require('../../src/models/PendingCost');
const { Sale } = require('../../src/models/Sale');
const { SaleCostAdjustment } = require('../../src/models/SaleCostAdjustment');
const { Stock } = require('../../src/models/Stock');
const {
  backfillPendingCosts,
  formatReport,
  parseArgs,
} = require('../../scripts/backfill-pending-costs');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct, createSupplier } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

// Rs 50 a piece.
const PRICE = 5000;
const ROW_FIELDS = Object.freeze([
  'product',
  'productName',
  'unitType',
  'sale',
  'invoiceNo',
  'lineId',
  'soldAt',
  'quantity',
  'remaining',
  'provisionalUnitCost',
  'status',
]);
const ADJUSTMENT_FIELDS = Object.freeze([
  'sale',
  'invoiceNo',
  'lineId',
  'product',
  'productName',
  'quantity',
  'fromUnitCost',
  'toUnitCost',
  'amount',
  'kind',
  'source',
]);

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

/** Orders `quantity` at `unitCost` a piece and receives it as ordered. */
async function receive(token, supplier, product, quantity, unitCost) {
  const created = await authed('post', '/api/purchase-orders', token)
    .send({
      supplierId: String(supplier._id),
      items: [{ productId: String(product._id), quantity, unitCost }],
    })
    .expect(201);
  const order = created.body.data.purchaseOrder;
  await authed('post', `/api/purchase-orders/${order.id}/receive`, token).send({}).expect(200);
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

const pick = (doc, fields) => Object.fromEntries(fields.map((field) => [field, doc[field]]));

/** Pending cost rows, adjustments and sale line costs, without ids, users and times. */
async function pendingCostState() {
  const rows = await PendingCost.find().sort({ soldAt: 1, _id: 1 }).lean();
  const adjustments = await SaleCostAdjustment.find().sort({ _id: 1 }).lean();
  const sales = await Sale.find().sort({ _id: 1 }).lean();
  return {
    rows: rows.map((row) => pick(row, ROW_FIELDS)),
    adjustments: adjustments.map((adjustment) => pick(adjustment, ADJUSTMENT_FIELDS)),
    lines: sales.flatMap((sale) =>
      sale.items.map((line) => pick(line, ['lineCost', 'costAdjustment', 'costPending'])),
    ),
  };
}

/** Makes the data look like it was saved before pending costs were recorded. */
async function forgetPendingCosts() {
  await PendingCost.deleteMany({});
  await SaleCostAdjustment.deleteMany({});
  await Sale.updateMany(
    {},
    { $set: { 'items.$[].costAdjustment': 0, 'items.$[].costPending': 0 } },
  );
}

const lineOf = async (sale) => (await Sale.findById(sale.id).lean()).items[0];

async function setup(soap = {}) {
  const { accessToken } = await loginAs('manager');
  return { token: accessToken, supplier: await createSupplier(), soap: await createSoap(soap) };
}

/**
 * Runs `scenario` through the live flow, forgets its pending costs, backfills them and expects
 * the same documents back. Returns the scenario's result.
 */
async function backfillAfter(scenario, context = null) {
  const result = await scenario(context ?? (await setup()));
  const live = await pendingCostState();
  await forgetPendingCosts();

  await backfillPendingCosts({ apply: true });

  expect(await pendingCostState()).toEqual(live);
  return result;
}

/** The manager's case: a new product sold 6 short at Rs 50, then 10 received at Rs 45. */
async function soldShortThenReceived({ token, supplier, soap }) {
  const sale = await sell(token, soap, 6);
  const order = await receive(token, supplier, soap, 10, 4500);
  return { sale, order };
}

describe('backfill-pending-costs', () => {
  it('changes nothing in a dry run and reports what it would write', async () => {
    const context = await setup();
    const { sale, order } = await soldShortThenReceived(context);
    await forgetPendingCosts();
    const before = await pendingCostState();

    const plans = await backfillPendingCosts();

    expect(await pendingCostState()).toEqual(before);
    const soldAt = `${sale.createdAt.slice(0, 16).replace('T', ' ')} UTC`;
    expect(formatReport(plans)).toEqual([
      `Soap (${context.soap._id}): +Rs 270.00`,
      `  ${sale.invoiceNo}  ${soldAt}  short 6 pcs at Rs 0.00/pc`,
      `    6 pcs settled by ${order.poNumber} at Rs 45.00/pc: +Rs 270.00`,
      '  open pending left: 0 pcs',
      'Total cost change: +Rs 270.00 for 1 product(s), 0 skipped',
    ]);
  });

  it('writes what the live flow would have, so the profit report shows the cost', async () => {
    const owner = await loginAs('super_admin', 'owner@example.com');
    const profit = () =>
      authed('get', '/api/reports/profit', owner.accessToken)
        .expect(200)
        .then((response) => response.body.data.totals);

    const { sale, order } = await backfillAfter(soldShortThenReceived);

    expect(await lineOf(sale)).toMatchObject({ lineCost: 0, costAdjustment: 27_000, costPending: 0 });
    const [adjustment] = await SaleCostAdjustment.find().lean();
    expect(adjustment).toMatchObject({
      kind: 'settled',
      createdBy: null,
      createdAt: expect.any(Date),
      source: { kind: 'purchase_order', label: order.poNumber },
    });
    expect(String(adjustment.source.id)).toBe(order.id);
    expect(await profit()).toMatchObject({
      revenue: 30_000,
      cost: 27_000,
      grossProfit: 3000,
      margin: 10,
      costPendingLines: 0,
    });
  });

  it('settles partial receipts at their two rates', async () => {
    const sale = await backfillAfter(async ({ token, supplier, soap }) => {
      const sold = await sell(token, soap, 6);
      await receive(token, supplier, soap, 4, 4500);
      await receive(token, supplier, soap, 6, 4800);
      return sold;
    });

    expect(await lineOf(sale)).toMatchObject({ costAdjustment: 27_600, costPending: 0 });
    expect(await SaleCostAdjustment.find().sort({ _id: 1 }).lean()).toMatchObject([
      { quantity: 4, toUnitCost: 4500, amount: 18_000 },
      { quantity: 2, toUnitCost: 4800, amount: 9600 },
    ]);
  });

  it('gives a voided sale nothing and settles the kept one', async () => {
    const { voided, kept } = await backfillAfter(async ({ token, supplier, soap }) => {
      const sales = { voided: await sell(token, soap, 3), kept: await sell(token, soap, 3) };
      await authed('post', `/api/sales/${sales.voided.id}/void`, token)
        .send({ reason: 'Wrong item' })
        .expect(200);
      await receive(token, supplier, soap, 4, 4500);
      return sales;
    });

    expect(await lineOf(voided)).toMatchObject({ costAdjustment: 0, costPending: 0 });
    expect(await SaleCostAdjustment.find({ sale: voided.id }).lean()).toMatchObject([
      { kind: 'cancelled', quantity: 3, amount: 0 },
    ]);
    expect(await lineOf(kept)).toMatchObject({ costAdjustment: 13_500, costPending: 0 });
  });

  it('cancels the pending cost of restocked returned pieces', async () => {
    const sale = await backfillAfter(async ({ token, supplier, soap }) => {
      const sold = await sell(token, soap, 6);
      await receive(token, supplier, soap, 4, 4500);
      await authed('post', `/api/sales/${sold.id}/returns`, token)
        .send({
          items: [{ lineId: sold.items[0].id, quantity: 1, restock: true }],
          reason: 'Unopened',
        })
        .expect(201);
      await receive(token, supplier, soap, 10, 4800);
      return sold;
    });

    expect(await lineOf(sale)).toMatchObject({ costAdjustment: 22_800, costPending: 0 });
  });

  it('closes on stock in without a cost and settles at the cost of opening stock', async () => {
    const sale = await backfillAfter(async ({ token, soap }) => {
      const sold = await sell(token, soap, 5);
      await adjust(token, soap, { quantity: 2, reason: 'stock_in' });
      await adjust(token, soap, { quantity: 5, reason: 'opening_stock', unitCost: 4200 });
      return sold;
    }, await setup({ avgCost: 4000 }));

    expect(await lineOf(sale)).toMatchObject({ lineCost: 20_000, costAdjustment: 600 });
    expect(await SaleCostAdjustment.find().sort({ _id: 1 }).lean()).toMatchObject([
      { kind: 'closed', quantity: 2, amount: 0, source: { kind: 'adjustment', label: '' } },
      { kind: 'settled', quantity: 3, amount: 600, source: { kind: 'opening', label: '' } },
    ]);
  });

  it('settles at the cost a processing receipt carried', async () => {
    const sale = await backfillAfter(async ({ token, soap }) => {
      const daal = await createProduct({ avgCost: 20_000, stock: { warehouse: 10_000 } });
      const sold = await sell(token, soap, 4);
      const sent = await authed('post', '/api/inventory/processing', token)
        .send({
          clientRequestId: crypto.randomUUID(),
          fromLocation: 'warehouse',
          inputs: [{ productId: String(daal._id), quantity: 10_000 }],
          outputProductId: String(soap._id),
        })
        .expect(201);
      const { id } = sent.body.data.processingOrder;
      await authed('post', `/api/inventory/processing/${id}/receive`, token)
        .send({ clientRequestId: crypto.randomUUID(), receivedQuantity: 10, toLocation: 'shop' })
        .expect(200);
      return sold;
    });

    // Rs 2,000 of daal over 10 pieces.
    expect(await lineOf(sale)).toMatchObject({ costAdjustment: 80_000, costPending: 0 });
    expect(await SaleCostAdjustment.find().lean()).toMatchObject([
      { kind: 'settled', toUnitCost: 20_000, source: { kind: 'processing', label: 'PRC-000001' } },
    ]);
  });

  it('keeps the pending cost of a product still below zero for the next live receipt', async () => {
    const context = await setup();
    const sale = await backfillAfter(async ({ token, supplier, soap }) => {
      const sold = await sell(token, soap, 6);
      await receive(token, supplier, soap, 4, 4500);
      return sold;
    }, context);
    expect(await PendingCost.findOne().lean()).toMatchObject({ remaining: 2, status: 'open' });
    expect(await lineOf(sale)).toMatchObject({ costAdjustment: 18_000, costPending: 2 });

    await receive(context.token, context.supplier, context.soap, 5, 4800);

    expect(await lineOf(sale)).toMatchObject({ costAdjustment: 27_600, costPending: 0 });
    expect(await PendingCost.findOne().lean()).toMatchObject({ remaining: 0, status: 'settled' });
  });

  it('changes nothing when applied again', async () => {
    const { soap } = await backfillAfter(async (context) => {
      await soldShortThenReceived(context);
      return context;
    });
    const after = await pendingCostState();

    const plans = await backfillPendingCosts({ apply: true });

    expect(await pendingCostState()).toEqual(after);
    expect(formatReport(plans)).toEqual([
      `Soap (${soap._id}): skipped, it already has pending costs`,
      'Total cost change: +Rs 0.00 for 0 product(s), 1 skipped',
    ]);
  });

  it('skips a product whose stock does not match the replay', async () => {
    const { token, soap } = await setup();
    await sell(token, soap, 6);
    await forgetPendingCosts();
    // Stock set back to 0 outside the ledger.
    await Stock.updateMany({ product: soap._id }, { $set: { quantity: 0 } });
    const before = await pendingCostState();

    const plans = await backfillPendingCosts({ apply: true, productId: String(soap._id) });

    expect(await pendingCostState()).toEqual(before);
    expect(formatReport(plans)[0]).toBe(
      `Soap (${soap._id}): skipped, the replay leaves 6 pcs pending but its stock is 0 pcs ` +
        'below zero',
    );
  });

  it('reads the command line', () => {
    const productId = '665f1c2b9a1e4b0012345678';
    expect(parseArgs([])).toEqual({ apply: false, productId: null });
    expect(parseArgs(['--apply', '--product', productId])).toEqual({ apply: true, productId });
    expect(() => parseArgs(['--product'])).toThrow('Usage');
    expect(() => parseArgs(['--product', 'soap'])).toThrow('Usage');
  });
});
