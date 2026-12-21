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
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

const get = (path, token) => request(app).get(path).set('Authorization', `Bearer ${token}`);
const post = (path, token, body = {}) =>
  request(app).post(path).set('Authorization', `Bearer ${token}`).send(body);

const ask = (token, items, extra = {}) =>
  post('/api/write-offs', token, { clientRequestId: crypto.randomUUID(), items, ...extra });

const stockAt = async (product, location) =>
  (await Stock.findOne({ product: product._id, location }).lean())?.quantity ?? 0;

/** Daal by weight (avg cost Rs 400/kg) and soap by piece (Rs 50), both with shop stock. */
async function createStock() {
  const daal = await createProduct({ avgCost: 40_000, stock: { warehouse: 5_000, shop: 2_000 } });
  const soap = await createProduct({
    name: 'Soap',
    unitType: 'piece',
    avgCost: 5_000,
    stock: { shop: 10 },
  });
  return { daal, soap };
}

const line = (product, quantity, extra = {}) => ({
  productId: String(product._id),
  location: 'shop',
  quantity,
  reason: 'damage',
  ...extra,
});

describe('POST /api/write-offs', () => {
  it('lets a cashier ask without changing the stock, and hides costs from them', async () => {
    const { daal, soap } = await createStock();
    const cashier = await loginAs('cashier');

    const response = await ask(
      cashier.accessToken,
      [line(daal, 500, { reason: 'wastage' }), line(soap, 2)],
      { note: 'Rats got into the shelf' },
    ).expect(201);

    expect(response.body.data.writeOff).toEqual({
      id: expect.any(String),
      writeOffNumber: 'WO-000001',
      status: 'pending',
      items: [
        {
          productId: String(daal._id),
          productName: 'Daal Mash',
          unitType: 'weight',
          location: 'shop',
          quantity: 500,
          reason: 'wastage',
          batchId: null,
          expiryDate: null,
        },
        expect.objectContaining({ productName: 'Soap', quantity: 2, reason: 'damage' }),
      ],
      note: 'Rats got into the shelf',
      createdBy: { id: cashier.user.id, name: 'Test cashier' },
      reviewedBy: null,
      reviewedAt: null,
      reviewNote: '',
      reversedBy: null,
      reversedAt: null,
      reverseNote: '',
      createdAt: expect.any(String),
    });
    expect(await stockAt(daal, 'shop')).toBe(2_000);
    expect(await stockAt(soap, 'shop')).toBe(10);
    expect(await StockMovement.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'write_off.create' })).toBe(1);
  });

  it("approves the owner's own write-off at once", async () => {
    const { daal } = await createStock();
    const owner = await loginAs('super_admin');

    const response = await ask(owner.accessToken, [line(daal, 500)]).expect(201);

    expect(response.body.data.writeOff).toMatchObject({
      status: 'approved',
      reviewedBy: { id: owner.user.id, name: 'Test super_admin' },
      items: [{ quantity: 500, unitCost: 40_000 }],
      totalCost: 20_000,
    });
    expect(await stockAt(daal, 'shop')).toBe(1_500);
  });

  it('replays the same request id instead of asking twice', async () => {
    const { daal } = await createStock();
    const { accessToken } = await loginAs('cashier');
    const body = { clientRequestId: crypto.randomUUID(), items: [line(daal, 100)] };

    const first = await post('/api/write-offs', accessToken, body).expect(201);
    const again = await post('/api/write-offs', accessToken, body).expect(200);

    expect(again.body.data.writeOff.id).toBe(first.body.data.writeOff.id);
  });

  it('refuses more than is in stock, a product twice, a shop-only warehouse and a batch on damage', async () => {
    const { daal, soap } = await createStock();
    const beef = await createProduct({ name: 'Beef', shopOnly: true });
    const { accessToken } = await loginAs('manager');

    const short = await ask(accessToken, [line(soap, 11)]).expect(409);
    expect(short.body.error).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: [{ productId: String(soap._id), location: 'shop', requested: 11, available: 10 }],
    });
    const twice = await ask(accessToken, [line(daal, 100), line(daal, 200)]).expect(400);
    expect(twice.body.error.code).toBe('DUPLICATE_ITEMS');
    const warehouse = await ask(accessToken, [line(beef, 100, { location: 'warehouse' })]).expect(
      400,
    );
    expect(warehouse.body.error.code).toBe('SHOP_ONLY_PRODUCT');
    const batch = await ask(accessToken, [line(daal, 100, { batchId: 'a'.repeat(24) })]).expect(400);
    expect(batch.body.error.code).toBe('VALIDATION_ERROR');
    expect(await AuditLog.countDocuments({ action: 'write_off.create' })).toBe(0);
  });
});

describe('reviewing a write-off', () => {
  it('takes the stock out on approval at the cost of that moment', async () => {
    const { daal, soap } = await createStock();
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    const asked = await ask(cashier.accessToken, [line(daal, 500), line(soap, 2)]).expect(201);
    const { id } = asked.body.data.writeOff;

    const response = await post(`/api/write-offs/${id}/approve`, manager.accessToken).expect(200);

    expect(response.body.data.writeOff).toMatchObject({
      status: 'approved',
      reviewedBy: { id: manager.user.id, name: 'Test manager' },
      items: [{ unitCost: 40_000 }, { unitCost: 5_000 }],
      // 0.5 kg × Rs 400 + 2 × Rs 50
      totalCost: 30_000,
    });
    expect(await stockAt(daal, 'shop')).toBe(1_500);
    expect(await stockAt(soap, 'shop')).toBe(8);
    const movement = await StockMovement.findOne({ product: daal._id }).lean();
    expect(movement).toMatchObject({
      type: 'adjustment',
      reason: 'damage',
      quantity: -500,
      note: 'WO-000001',
      ref: { kind: 'write_off' },
    });
    expect(String(movement.ref.id)).toBe(id);
    expect(await AuditLog.countDocuments({ action: 'write_off.approve' })).toBe(1);
  });

  it("never lets a manager approve their own; another manager or the owner can", async () => {
    const { daal, soap } = await createStock();
    const manager = await loginAs('manager');
    const other = await loginAs('manager', 'other.manager@example.com');
    const owner = await loginAs('super_admin');
    const first = (await ask(manager.accessToken, [line(daal, 100)]).expect(201)).body.data.writeOff;
    const second = (await ask(manager.accessToken, [line(soap, 2)]).expect(201)).body.data
      .writeOff;

    const own = await post(`/api/write-offs/${first.id}/approve`, manager.accessToken).expect(403);
    expect(own.body.error.code).toBe('CANNOT_REVIEW_OWN_WRITE_OFF');
    const ownReject = await post(`/api/write-offs/${first.id}/reject`, manager.accessToken, {
      note: 'No',
    }).expect(403);
    expect(ownReject.body.error.code).toBe('CANNOT_REVIEW_OWN_WRITE_OFF');

    await post(`/api/write-offs/${first.id}/approve`, other.accessToken).expect(200);
    await post(`/api/write-offs/${second.id}/approve`, owner.accessToken).expect(200);
    expect(await stockAt(daal, 'shop')).toBe(1_900);
    expect(await stockAt(soap, 'shop')).toBe(8);
  });

  it('keeps approval from cashiers and from managers without stock', async () => {
    const { daal } = await createStock();
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['stock'] });
    const { id } = (await ask(cashier.accessToken, [line(daal, 100)]).expect(201)).body.data
      .writeOff;

    await post(`/api/write-offs/${id}/approve`, cashier.accessToken).expect(403);
    const denied = await post(`/api/write-offs/${id}/approve`, manager.accessToken).expect(403);
    expect(denied.body.error.code).toBe('PERMISSION_DENIED');
    expect(await stockAt(daal, 'shop')).toBe(2_000);
  });

  it('rejects with a reason and leaves the stock; a reviewed write-off cannot change again', async () => {
    const { daal } = await createStock();
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    const { id } = (await ask(cashier.accessToken, [line(daal, 100)]).expect(201)).body.data
      .writeOff;

    const noReason = await post(`/api/write-offs/${id}/reject`, manager.accessToken, {}).expect(400);
    expect(noReason.body.error.code).toBe('VALIDATION_ERROR');
    const rejected = await post(`/api/write-offs/${id}/reject`, manager.accessToken, {
      note: 'Still fine to sell',
    }).expect(200);
    expect(rejected.body.data.writeOff).toMatchObject({
      status: 'rejected',
      reviewNote: 'Still fine to sell',
      reviewedBy: { name: 'Test manager' },
    });

    const again = await post(`/api/write-offs/${id}/approve`, manager.accessToken).expect(409);
    expect(again.body.error.code).toBe('WRITE_OFF_NOT_PENDING');
    expect(await stockAt(daal, 'shop')).toBe(2_000);
  });

  it('refuses approval, changing nothing, when the stock was sold meanwhile', async () => {
    const { soap } = await createStock();
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    const { id } = (await ask(cashier.accessToken, [line(soap, 8)]).expect(201)).body.data
      .writeOff;
    await Stock.updateOne({ product: soap._id, location: 'shop' }, { quantity: 5 });

    const response = await post(`/api/write-offs/${id}/approve`, manager.accessToken).expect(409);

    expect(response.body.error).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: [{ productId: String(soap._id), requested: 8, available: 5 }],
    });
    expect(await stockAt(soap, 'shop')).toBe(5);
    const listed = await get(`/api/write-offs/${id}`, manager.accessToken).expect(200);
    expect(listed.body.data.writeOff.status).toBe('pending');
  });

  it('takes an expired batch out of that batch', async () => {
    const daal = await createProduct({ avgCost: 40_000 });
    const owner = await loginAs('super_admin');
    const cashier = await loginAs('cashier');
    for (const [quantity, expiryDate] of [
      [1_000, '2020-01-01'],
      [1_000, '2030-01-01'],
    ]) {
      await post('/api/inventory/adjustments', owner.accessToken, {
        clientRequestId: crypto.randomUUID(),
        productId: String(daal._id),
        location: 'shop',
        mode: 'delta',
        quantity,
        reason: 'stock_in',
        expiryDate,
      }).expect(201);
    }
    const late = await StockBatch.findOne({ expiryDate: new Date('2030-01-01') }).lean();

    const asked = await ask(cashier.accessToken, [
      line(daal, 400, { reason: 'expiry', batchId: String(late._id) }),
    ]).expect(201);
    expect(asked.body.data.writeOff.items[0]).toMatchObject({
      batchId: String(late._id),
      expiryDate: '2030-01-01T00:00:00.000Z',
    });
    await post(`/api/write-offs/${asked.body.data.writeOff.id}/approve`, owner.accessToken).expect(
      200,
    );

    expect((await StockBatch.findById(late._id).lean()).quantity).toBe(600);
    expect(await stockAt(daal, 'shop')).toBe(1_600);
  });
});

describe('cancelling and listing write-offs', () => {
  it('lets only the person who asked cancel a pending write-off', async () => {
    const { daal } = await createStock();
    const cashier = await loginAs('cashier');
    const other = await loginAs('cashier', 'other.cashier@example.com');
    const { id } = (await ask(cashier.accessToken, [line(daal, 100)]).expect(201)).body.data
      .writeOff;

    const notTheirs = await post(`/api/write-offs/${id}/cancel`, other.accessToken).expect(403);
    expect(notTheirs.body.error.code).toBe('CANNOT_CANCEL_OTHERS_WRITE_OFF');
    const cancelled = await post(`/api/write-offs/${id}/cancel`, cashier.accessToken).expect(200);
    expect(cancelled.body.data.writeOff.status).toBe('cancelled');
    expect(
      await AuditLog.countDocuments({ action: 'write_off.cancel', entityId: id }),
    ).toBe(1);
    const again = await post(`/api/write-offs/${id}/cancel`, cashier.accessToken).expect(409);
    expect(again.body.error.code).toBe('WRITE_OFF_NOT_PENDING');
  });

  it('shows management every write-off and others only their own, by status', async () => {
    const { daal, soap } = await createStock();
    const cashier = await loginAs('cashier');
    const other = await loginAs('cashier', 'other.cashier@example.com');
    const manager = await loginAs('manager');
    await ask(cashier.accessToken, [line(daal, 100)]).expect(201);
    const theirs = (await ask(other.accessToken, [line(soap, 1)]).expect(201)).body.data.writeOff;
    await post(`/api/write-offs/${theirs.id}/approve`, manager.accessToken).expect(200);

    const all = await get('/api/write-offs', manager.accessToken).expect(200);
    expect(all.body.data.writeOffs.map((row) => row.writeOffNumber)).toEqual([
      'WO-000002',
      'WO-000001',
    ]);
    expect(all.body.data.writeOffs[0].totalCost).toBe(5_000);
    const pending = await get('/api/write-offs?status=pending', manager.accessToken).expect(200);
    expect(pending.body.data.pagination.total).toBe(1);

    const own = await get('/api/write-offs', cashier.accessToken).expect(200);
    expect(own.body.data.writeOffs.map((row) => row.writeOffNumber)).toEqual(['WO-000001']);
    expect(own.body.data.writeOffs[0]).not.toHaveProperty('totalCost');
    await get(`/api/write-offs/${theirs.id}`, cashier.accessToken).expect(404);
    await request(app).get('/api/write-offs').expect(401);
  });
});

describe('GET /api/reports/stock-loss', () => {
  it('totals approved write-offs at their approval cost by reason, product and person', async () => {
    const { daal, soap } = await createStock();
    const owner = await loginAs('super_admin');
    const cashier = await loginAs('cashier');

    // Owner: 500 g daal wastage (Rs 200) and 2 soap damage (Rs 100), approved at once.
    await ask(owner.accessToken, [line(daal, 500, { reason: 'wastage' }), line(soap, 2)]).expect(201);
    // Cashier: 1 soap damage (Rs 50), approved by the owner.
    const asked = await ask(cashier.accessToken, [line(soap, 1)]).expect(201);
    await post(
      `/api/write-offs/${asked.body.data.writeOff.id}/approve`,
      owner.accessToken,
    ).expect(200);
    // Still pending and rejected requests are not a loss.
    await ask(cashier.accessToken, [line(soap, 3)]).expect(201);
    const rejected = await ask(cashier.accessToken, [line(daal, 100)]).expect(201);
    await post(`/api/write-offs/${rejected.body.data.writeOff.id}/reject`, owner.accessToken, {
      note: 'Still good',
    }).expect(200);

    const response = await get('/api/reports/stock-loss', owner.accessToken).expect(200);

    expect(response.body.data).toEqual({
      total: 35_000,
      count: 2,
      noCostItems: 0,
      reasons: [
        { reason: 'wastage', value: 20_000 },
        { reason: 'damage', value: 15_000 },
      ],
      products: [
        {
          id: String(daal._id),
          name: 'Daal Mash',
          unitType: 'weight',
          quantity: 500,
          value: 20_000,
          noCost: false,
        },
        {
          id: String(soap._id),
          name: 'Soap',
          unitType: 'piece',
          quantity: 3,
          value: 15_000,
          noCost: false,
        },
      ],
      people: [
        { id: owner.user.id, name: 'Test super_admin', count: 1, value: 30_000 },
        { id: cashier.user.id, name: 'Test cashier', count: 1, value: 5_000 },
      ],
    });
  });

  it('counts a write-off on the day it was approved, and needs the reports permission', async () => {
    const { soap } = await createStock();
    const owner = await loginAs('super_admin');
    const cashier = await loginAs('cashier');
    await ask(owner.accessToken, [line(soap, 1)]).expect(201);

    const lastYear = await get(
      '/api/reports/stock-loss?dateFrom=2020-01-01&dateTo=2020-01-31',
      owner.accessToken,
    ).expect(200);
    expect(lastYear.body.data).toMatchObject({ total: 0, count: 0, reasons: [], people: [] });

    await get('/api/reports/stock-loss', cashier.accessToken).expect(403);
  });
});

describe('GET /api/reports/stock-overview with write-offs', () => {
  it('shows what each product lost to write-offs and the profit after that loss', async () => {
    const { daal, soap } = await createStock();
    const owner = await loginAs('super_admin');
    const cashier = await loginAs('cashier');
    await ask(owner.accessToken, [line(daal, 500, { reason: 'wastage' }), line(soap, 2)]).expect(201);
    await ask(owner.accessToken, [line(soap, 1, { reason: 'expiry' })]).expect(201);
    // Waiting for approval: not a loss yet.
    await ask(cashier.accessToken, [line(soap, 3)]).expect(201);

    const response = await get(
      '/api/reports/stock-overview?sort=loss',
      owner.accessToken,
    ).expect(200);

    const { summary, totals, products } = response.body.data;
    expect(summary.stockLoss).toEqual({ value: 35_000, count: 2, noCostItems: 0 });
    expect(products.map((row) => [row.name, row.writtenOff, row.profitAfterLoss])).toEqual([
      ['Daal Mash', { quantity: 500, value: 20_000, noCost: false }, -20_000],
      ['Soap', { quantity: 3, value: 15_000, noCost: false }, -15_000],
    ]);
    expect(totals).toMatchObject({ writtenOff: { value: 35_000 }, profitAfterLoss: -35_000 });
  });
});

describe('write-off review fixes', () => {
  it('refuses a second pending write-off for the same product and location, without a batch', async () => {
    const { daal } = await createStock();
    const cashier = await loginAs('cashier');
    const owner = await loginAs('super_admin');
    const first = (await ask(cashier.accessToken, [line(daal, 100)]).expect(201)).body.data
      .writeOff;

    const twice = await ask(cashier.accessToken, [line(daal, 100)]).expect(409);
    expect(twice.body.error.code).toBe('WRITE_OFF_ALREADY_PENDING');
    expect(twice.body.error.details).toEqual([
      { productId: String(daal._id), location: 'shop', writeOffNumber: first.writeOffNumber },
    ]);
    // The owner's own request would be approved at once, so it is refused too.
    await ask(owner.accessToken, [line(daal, 100)]).expect(409);
    // Another location is a different stock.
    await ask(cashier.accessToken, [line(daal, 100, { location: 'warehouse' })]).expect(201);

    await post(`/api/write-offs/${first.id}/reject`, owner.accessToken, { note: 'Fine' }).expect(200);
    await ask(cashier.accessToken, [line(daal, 100)]).expect(201);
  });

  it('lists only what this reviewer may approve with toReview', async () => {
    const { daal, soap } = await createStock();
    const manager = await loginAs('manager');
    const cashier = await loginAs('cashier');
    const owner = await loginAs('super_admin');
    await ask(manager.accessToken, [line(daal, 100)]).expect(201);
    await ask(cashier.accessToken, [line(soap, 1)]).expect(201);

    const forManager = await get('/api/write-offs?toReview=true', manager.accessToken).expect(200);
    expect(forManager.body.data.writeOffs.map((row) => row.createdBy.id)).toEqual([
      cashier.user.id,
    ]);
    const forOwner = await get('/api/write-offs?toReview=true', owner.accessToken).expect(200);
    expect(forOwner.body.data.pagination.total).toBe(2);
    const forCashier = await get('/api/write-offs?toReview=true', cashier.accessToken).expect(200);
    expect(forCashier.body.data.pagination.total).toBe(0);
  });

  it('lets the owner reverse an approval: stock and cost come back, the loss goes', async () => {
    const { daal, soap } = await createStock();
    const owner = await loginAs('super_admin');
    const manager = await loginAs('manager');
    const cashier = await loginAs('cashier');
    const asked = (
      await ask(cashier.accessToken, [line(daal, 500, { reason: 'wastage' }), line(soap, 2)])
    ).body.data.writeOff;
    await post(`/api/write-offs/${asked.id}/approve`, manager.accessToken).expect(200);
    expect(await stockAt(daal, 'shop')).toBe(1_500);

    await post(`/api/write-offs/${asked.id}/reverse`, manager.accessToken, {
      note: 'Wrong',
    }).expect(403);
    await post(`/api/write-offs/${asked.id}/reverse`, owner.accessToken, {}).expect(400);

    const response = await post(`/api/write-offs/${asked.id}/reverse`, owner.accessToken, {
      note: 'Approved by mistake',
    }).expect(200);
    expect(response.body.data.writeOff).toMatchObject({
      status: 'reversed',
      reversedBy: { id: owner.user.id, name: 'Test super_admin' },
      reverseNote: 'Approved by mistake',
    });
    expect(await stockAt(daal, 'shop')).toBe(2_000);
    expect(await stockAt(soap, 'shop')).toBe(10);
    const { Product } = require('../../src/models/Product');
    expect((await Product.findById(daal._id).lean()).avgCost).toBe(40_000);
    expect(
      await StockMovement.countDocuments({ 'ref.id': asked.id, quantity: { $gt: 0 } }),
    ).toBe(2);
    expect(await AuditLog.countDocuments({ action: 'write_off.reverse' })).toBe(1);

    const again = await post(`/api/write-offs/${asked.id}/reverse`, owner.accessToken, {
      note: 'Again',
    }).expect(409);
    expect(again.body.error.code).toBe('WRITE_OFF_NOT_APPROVED');
    const loss = await get('/api/reports/stock-loss', owner.accessToken).expect(200);
    expect(loss.body.data).toMatchObject({ total: 0, count: 0 });
  });

  it('puts an expired batch back with its expiry date', async () => {
    const { soap } = await createStock();
    const owner = await loginAs('super_admin');
    const batch = await StockBatch.create({
      product: soap._id,
      location: 'shop',
      expiryDate: new Date('2026-01-31'),
      quantity: 4,
      receivedAt: new Date('2025-12-01'),
    });
    const asked = (
      await ask(owner.accessToken, [line(soap, 4, { reason: 'expiry', batchId: String(batch._id) })])
    ).body.data.writeOff;
    expect((await StockBatch.findById(batch._id).lean()).quantity).toBe(0);

    await post(`/api/write-offs/${asked.id}/reverse`, owner.accessToken, { note: 'Not expired' })
      .expect(200);
    const batches = await StockBatch.find({ product: soap._id, quantity: { $gt: 0 } }).lean();
    expect(batches.map((row) => [row.quantity, row.expiryDate.toISOString().slice(0, 10)])).toEqual(
      [[4, '2026-01-31']],
    );
  });

  it('flags a loss approved without a cost, and follows the location filter on the overview', async () => {
    const { daal } = await createStock();
    const free = await createProduct({
      name: 'Free Sample',
      unitType: 'piece',
      avgCost: 0,
      stock: { shop: 5 },
    });
    const owner = await loginAs('super_admin');
    await ask(owner.accessToken, [
      line(free, 1),
      line(daal, 500, { reason: 'wastage' }),
      line(daal, 1_000, { location: 'warehouse', reason: 'wastage' }),
    ]).expect(201);

    const loss = await get('/api/reports/stock-loss', owner.accessToken).expect(200);
    expect(loss.body.data.noCostItems).toBe(1);
    expect(loss.body.data.products.find((row) => row.name === 'Free Sample')).toMatchObject({
      value: 0,
      noCost: true,
    });

    const shop = await get('/api/reports/stock-overview?location=shop', owner.accessToken).expect(200);
    const daalRow = shop.body.data.products.find((row) => row.name === 'Daal Mash');
    expect(daalRow.writtenOff).toEqual({ quantity: 500, value: 20_000, noCost: false });
    expect(shop.body.data.summary.stockLoss).toEqual({ value: 60_000, count: 1, noCostItems: 1 });
    expect(shop.body.data.totals.writtenOff).toEqual({ value: 20_000 });

    const all = await get('/api/reports/stock-overview', owner.accessToken).expect(200);
    expect(all.body.data.products.find((row) => row.name === 'Daal Mash').writtenOff).toEqual({
      quantity: 1_500,
      value: 60_000,
      noCost: false,
    });
  });
});
