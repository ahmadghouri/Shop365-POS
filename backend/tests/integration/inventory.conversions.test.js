const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { AuditLog } = require('../../src/models/AuditLog');
const { Product } = require('../../src/models/Product');
const { Stock } = require('../../src/models/Stock');
const { StockBatch } = require('../../src/models/StockBatch');
const { StockConversion } = require('../../src/models/StockConversion');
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

const convert = (token, body) =>
  authed('post', '/api/inventory/conversions', token).send({
    clientRequestId: crypto.randomUUID(),
    location: 'warehouse',
    ...body,
  });

const stockAt = async (product, location) =>
  (await Stock.findOne({ product: product._id, location }).lean()).quantity;

/** A 50 kg atta bag (Rs 5,000 avg cost) and loose atta (Rs 120/kg avg cost). */
async function attaProducts({ bags = 4, loose = 10_000 } = {}) {
  const bag = await createProduct({
    name: 'Atta 50 kg bag',
    unitType: 'piece',
    salePrice: 600_000,
    avgCost: 500_000,
    stock: { warehouse: bags },
  });
  const atta = await createProduct({
    name: 'Atta (loose)',
    salePrice: 13_000,
    avgCost: 12_000,
    stock: { warehouse: loose },
  });
  return { bag, atta };
}

const bagToLoose = (bag, atta, bags = 1, grams = 50_000) => ({
  from: { productId: String(bag._id), quantity: bags },
  to: { productId: String(atta._id), quantity: grams },
});

describe('POST /api/inventory/conversions', () => {
  it('moves stock out of A and into B and carries the cost', async () => {
    const manager = await loginAs('manager');
    const { bag, atta } = await attaProducts();

    const response = await convert(manager.accessToken, {
      ...bagToLoose(bag, atta),
      note: 'Opened a bag',
    }).expect(201);

    // Rs 5,000 over 50 kg = Rs 100 per kg.
    expect(response.body.data.conversion).toEqual({
      id: expect.any(String),
      conversionNumber: 'CNV-000001',
      location: 'warehouse',
      from: {
        productId: String(bag._id),
        productName: 'Atta 50 kg bag',
        unitType: 'piece',
        quantity: 1,
        unitCost: 500_000,
      },
      to: {
        productId: String(atta._id),
        productName: 'Atta (loose)',
        unitType: 'weight',
        quantity: 50_000,
        unitCost: 10_000,
      },
      value: 500_000,
      expiryDate: null,
      note: 'Opened a bag',
      createdBy: { id: manager.user.id, name: 'Test manager' },
      createdAt: expect.any(String),
    });

    expect(await stockAt(bag, 'warehouse')).toBe(3);
    expect(await stockAt(atta, 'warehouse')).toBe(60_000);
    // (10 kg x Rs 120 + 50 kg x Rs 100) / 60 kg = Rs 103.3333 per kg, last cost Rs 100; the bag's cost stays.
    expect(await Product.findById(atta._id).lean()).toMatchObject({ avgCost: 10_333.33, lastCost: 10_000 });
    expect((await Product.findById(bag._id).lean()).avgCost).toBe(500_000);

    const movements = await StockMovement.find().sort({ type: 1 }).lean();
    expect(movements).toMatchObject([
      { type: 'convert_in', quantity: 50_000, balanceAfter: 60_000, unitCost: 10_000 },
      { type: 'convert_out', quantity: -1, balanceAfter: 3, unitCost: 500_000 },
    ]);
    expect(String(movements[0].ref.id)).toBe(response.body.data.conversion.id);
    expect(await AuditLog.countDocuments({ action: 'stock.convert' })).toBe(1);
  });

  it('keeps the carried cost to a hundredth of a paisa', async () => {
    const { accessToken } = await loginAs('manager');
    const { bag, atta } = await attaProducts({ loose: 0 });

    // Rs 5,000 over 49.5 kg = Rs 101.0101 per kg -> 10,101.01 paisa.
    await convert(accessToken, bagToLoose(bag, atta, 1, 49_500)).expect(201);

    expect((await Product.findById(atta._id).lean()).avgCost).toBe(10_101.01);
  });

  it('gives B the earliest expiry taken from A', async () => {
    const { accessToken } = await loginAs('manager');
    const { bag, atta } = await attaProducts();
    await StockBatch.create([
      { product: bag._id, location: 'warehouse', expiryDate: new Date('2030-03-01'), quantity: 2 },
      { product: bag._id, location: 'warehouse', expiryDate: new Date('2030-01-01'), quantity: 1 },
    ]);

    const response = await convert(accessToken, bagToLoose(bag, atta, 2, 100_000)).expect(201);

    expect(response.body.data.conversion.expiryDate).toBe('2030-01-01T00:00:00.000Z');
    const batches = await StockBatch.find().sort({ product: 1, expiryDate: 1 }).lean();
    expect(batches.map((batch) => [String(batch.product), batch.quantity])).toEqual([
      [String(bag._id), 0],
      [String(bag._id), 1],
      [String(atta._id), 100_000],
    ]);
  });

  it('tracks only the share of B that came from batches of A', async () => {
    const { accessToken } = await loginAs('manager');
    const { bag, atta } = await attaProducts();
    // 4 bags in stock, only 1 of them in a batch.
    await StockBatch.create([
      { product: bag._id, location: 'warehouse', expiryDate: new Date('2030-01-01'), quantity: 1 },
    ]);

    const response = await convert(accessToken, bagToLoose(bag, atta, 2, 100_000)).expect(201);

    expect(response.body.data.conversion.expiryDate).toBe('2030-01-01T00:00:00.000Z');
    expect(await stockAt(atta, 'warehouse')).toBe(110_000);
    const attaBatches = await StockBatch.find({ product: atta._id }).lean();
    expect(attaBatches.map((batch) => batch.quantity)).toEqual([50_000]);
  });

  it('keeps the target costs when the source has no cost', async () => {
    const { accessToken } = await loginAs('manager');
    const { bag, atta } = await attaProducts();
    await Product.updateOne({ _id: bag._id }, { avgCost: 0 });
    await Product.updateOne({ _id: atta._id }, { avgCost: 20_000, lastCost: 19_000 });

    const response = await convert(accessToken, bagToLoose(bag, atta)).expect(201);

    expect(response.body.data.conversion).toMatchObject({
      from: { unitCost: 0 },
      to: { unitCost: 0 },
      value: 0,
    });
    expect(await Product.findById(atta._id).lean()).toMatchObject({ avgCost: 20_000, lastCost: 19_000 });
    expect(await stockAt(atta, 'warehouse')).toBe(60_000);
  });

  it('rejects a short source with INSUFFICIENT_STOCK and writes nothing', async () => {
    const { accessToken } = await loginAs('manager');
    const { bag, atta } = await attaProducts({ bags: 1 });

    const response = await convert(accessToken, bagToLoose(bag, atta, 2, 100_000)).expect(409);

    expect(response.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(response.body.error.details).toEqual([
      expect.objectContaining({ productId: String(bag._id), requested: 2, available: 1 }),
    ]);
    expect(await stockAt(bag, 'warehouse')).toBe(1);
    expect(await stockAt(atta, 'warehouse')).toBe(10_000);
    expect((await Product.findById(atta._id).lean()).avgCost).toBe(12_000);
    expect(await StockConversion.countDocuments()).toBe(0);
  });

  it('applies a replayed request only once', async () => {
    const { accessToken } = await loginAs('manager');
    const { bag, atta } = await attaProducts();
    const body = { clientRequestId: crypto.randomUUID(), ...bagToLoose(bag, atta) };

    const first = await convert(accessToken, body).expect(201);
    const replay = await convert(accessToken, body).expect(200);

    expect(replay.body.data.conversion.id).toBe(first.body.data.conversion.id);
    expect(await stockAt(bag, 'warehouse')).toBe(3);
    expect(await StockMovement.countDocuments()).toBe(2);
  });

  it('rejects the same product on both sides and shop-only products in the warehouse', async () => {
    const { accessToken } = await loginAs('manager');
    const { bag, atta } = await attaProducts();
    const meat = await createProduct({ name: 'Chicken', shopOnly: true });

    const same = await convert(accessToken, bagToLoose(bag, bag)).expect(400);
    expect(same.body.error.code).toBe('VALIDATION_ERROR');
    const shopOnly = await convert(accessToken, bagToLoose(bag, meat)).expect(400);
    expect(shopOnly.body.error.code).toBe('SHOP_ONLY_PRODUCT');
    expect(await stockAt(atta, 'warehouse')).toBe(10_000);
  });

  it('needs the stock permission and lists conversions for managers', async () => {
    const manager = await loginAs('manager');
    const cashier = await loginAs('cashier');
    const { bag, atta } = await attaProducts();
    await convert(manager.accessToken, bagToLoose(bag, atta)).expect(201);

    await authed('get', '/api/inventory/conversions', cashier.accessToken).expect(403);
    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['stock'] });
    const denied = await convert(manager.accessToken, bagToLoose(bag, atta)).expect(403);
    expect(denied.body.error.code).toBe('PERMISSION_DENIED');

    const list = await authed(
      'get',
      `/api/inventory/conversions?productId=${atta._id}`,
      manager.accessToken,
    ).expect(200);
    expect(list.body.data.conversions.map((item) => item.conversionNumber)).toEqual(['CNV-000001']);
  });
});

describe('product conversion recipe', () => {
  it('saves, shows and removes a recipe on product A', async () => {
    const { accessToken } = await loginAs('manager');
    const { bag, atta } = await attaProducts();
    const path = `/api/products/${bag._id}`;

    const saved = await authed('patch', path, accessToken)
      .send({ conversion: { toProductId: String(atta._id), quantity: 50_000 } })
      .expect(200);
    expect(saved.body.data.product.conversion).toEqual({
      toProductId: String(atta._id),
      quantity: 50_000,
    });

    const self = await authed('patch', path, accessToken)
      .send({ conversion: { toProductId: String(bag._id), quantity: 1 } })
      .expect(400);
    expect(self.body.error.code).toBe('INVALID_CONVERSION');

    const removed = await authed('patch', path, accessToken).send({ conversion: null }).expect(200);
    expect(removed.body.data.product.conversion).toBeNull();
  });
});
