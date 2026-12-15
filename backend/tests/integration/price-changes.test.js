const { randomUUID } = require('node:crypto');
const request = require('supertest');
const { Types } = require('mongoose');
const { createApp } = require('../../src/app');
const { AuditLog } = require('../../src/models/AuditLog');
const { PriceChange } = require('../../src/models/PriceChange');
const { Product } = require('../../src/models/Product');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const UNKNOWN_ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role) => createUserAndLogin(app, { role, email: `${role}@example.com` });

const changePrices = (token, items, clientRequestId = randomUUID()) =>
  authed('post', '/api/products/price-changes', token).send({ clientRequestId, items });

/** Daal Mash at Rs 500 per kg (250 g, 500 g, 1 kg) and Surf at Rs 300 a piece with two packs. */
async function createProducts() {
  const daal = await createProduct();
  const surf = await createProduct({
    name: 'Surf',
    unitType: 'piece',
    salePrice: 30_000,
    units: [
      { label: 'Pack of 3', quantity: 3 },
      { label: 'Box of 8', quantity: 8 },
    ],
  });
  return { daal, surf, box: String(surf.units[1]._id) };
}

const storedProduct = (product) => Product.findById(product._id).lean();

const unitPrices = (product) =>
  product.units.map(({ label, priceOverride, price }) => [label, priceOverride, price]);

const errorFields = (response) => response.body.error.details.map((detail) => detail.field);

describe('POST /api/products/price-changes', () => {
  it('changes sale and unit prices of several products in one numbered batch', async () => {
    const { user, accessToken } = await loginAs('manager');
    const { daal, surf, box } = await createProducts();

    const response = await changePrices(accessToken, [
      { productId: daal.id, price: 60_000, expectedPrice: 50_000 },
      { productId: surf.id, unitId: null, price: 32_000, expectedPrice: 30_000 },
      { productId: surf.id, unitId: box, price: 250_000, expectedPrice: 240_000 },
    ]).expect(201);

    const { priceChange, products } = response.body.data;
    const surfRow = { productId: surf.id, productName: 'Surf', unitType: 'piece' };
    expect(priceChange).toEqual({
      id: expect.any(String),
      number: 'PCH-000001',
      items: [
        {
          productId: daal.id,
          productName: 'Daal Mash',
          unitType: 'weight',
          unitId: null,
          unitLabel: null,
          from: 50_000,
          to: 60_000,
        },
        { ...surfRow, unitId: null, unitLabel: null, from: 30_000, to: 32_000 },
        { ...surfRow, unitId: box, unitLabel: 'Box of 8', from: 240_000, to: 250_000 },
      ],
      createdBy: { id: user.id, name: 'Test User' },
      createdAt: expect.any(String),
    });

    expect(products.map((product) => product.name)).toEqual(['Daal Mash', 'Surf']);
    const [newDaal, newSurf] = products;
    expect(newDaal.salePrice).toBe(60_000);
    // Units without a fixed price follow the new sale price.
    expect(unitPrices(newDaal)).toEqual([
      ['250 g', null, 15_000],
      ['500 g', null, 30_000],
      ['1 kg', null, 60_000],
    ]);
    expect(newSurf.salePrice).toBe(32_000);
    expect(unitPrices(newSurf)).toEqual([
      ['Pack of 3', null, 96_000],
      ['Box of 8', 250_000, 250_000],
    ]);
    const fetched = await authed('get', `/api/products/${surf.id}`, accessToken).expect(200);
    expect(newSurf).toEqual(fetched.body.data.product);

    const stored = await PriceChange.findOne().lean();
    expect(stored).toMatchObject({ number: 'PCH-000001', createdByName: 'Test User' });
    expect(stored.items).toHaveLength(3);
    expect(await AuditLog.countDocuments({ action: 'product.update' })).toBe(2);

    const history = async (product) => {
      const path = `/api/reports/products/${product.id}/price-changes`;
      const { body } = await authed('get', path, accessToken).expect(200);
      return body.data.changes.map(({ field, unit, from, to }) => [field, unit, from, to]);
    };
    expect(await history(daal)).toEqual([['salePrice', null, 50_000, 60_000]]);
    expect(await history(surf)).toEqual([
      ['salePrice', null, 30_000, 32_000],
      ['unitPrice', 'Box of 8', null, 250_000],
    ]);
  });

  it('changes nothing when a shown price is out of date', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, surf, box } = await createProducts();

    const response = await changePrices(accessToken, [
      { productId: daal.id, price: 60_000, expectedPrice: 50_000 },
      { productId: surf.id, price: 32_000, expectedPrice: 29_000 },
      { productId: surf.id, unitId: box, price: 250_000, expectedPrice: 245_000 },
    ]).expect(409);

    expect(response.body.error.code).toBe('PRICES_CHANGED');
    expect(response.body.error.details).toEqual([
      { productId: surf.id, unitId: null, currentPrice: 30_000 },
      { productId: surf.id, unitId: box, currentPrice: 240_000 },
    ]);
    expect((await storedProduct(daal)).salePrice).toBe(50_000);
    const storedSurf = await storedProduct(surf);
    expect(storedSurf.salePrice).toBe(30_000);
    expect(storedSurf.units[1].priceOverride).toBeNull();
    expect(await PriceChange.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments()).toBe(0);
  });

  it('answers a replayed request with the recorded change, applied once', async () => {
    const { accessToken } = await loginAs('manager');
    const owner = await loginAs('super_admin');
    const { surf } = await createProducts();
    const clientRequestId = randomUUID();
    const items = [{ productId: surf.id, price: 32_000, expectedPrice: 30_000 }];

    const first = await changePrices(accessToken, items, clientRequestId).expect(201);
    const replay = await changePrices(accessToken, items, clientRequestId).expect(200);
    const reused = await changePrices(owner.accessToken, items, clientRequestId).expect(409);

    expect(replay.body).toEqual(first.body);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await PriceChange.countDocuments()).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'product.update' })).toBe(1);
  });

  it('validates the rows', async () => {
    const { accessToken } = await loginAs('manager');
    const { surf, box } = await createProducts();
    const row = { productId: surf.id, price: 32_000, expectedPrice: 30_000 };
    // Rows of the largest size, so 200 of them must fit in the request body.
    const unknownRows = Array.from({ length: 201 }, () => ({
      productId: String(new Types.ObjectId()),
      unitId: String(new Types.ObjectId()),
      price: 10_000_000,
      expectedPrice: 10_000_000,
    }));

    const repeated = await changePrices(accessToken, [
      row,
      { ...row, productId: surf.id.toUpperCase(), unitId: null },
      { ...row, unitId: box },
      { ...row, unitId: box },
    ]).expect(400);
    expect(repeated.body.error.code).toBe('VALIDATION_ERROR');
    expect(errorFields(repeated)).toEqual(['items.1', 'items.3']);

    const tooMany = await changePrices(accessToken, unknownRows).expect(400);
    expect(errorFields(tooMany)).toEqual(['items']);
    const allowed = await changePrices(accessToken, unknownRows.slice(0, 200)).expect(404);
    expect(allowed.body.error.details).toHaveLength(200);

    const free = await changePrices(accessToken, [{ ...row, price: 0 }]).expect(400);
    expect(errorFields(free)).toEqual(['items.0.price']);

    for (const body of [
      { clientRequestId: randomUUID(), items: [{ ...row, salePrice: 32_000 }] },
      { clientRequestId: randomUUID(), items: [row], note: 'Eid prices' },
      { clientRequestId: randomUUID(), items: [] },
      { items: [row] },
    ]) {
      const response = await authed('post', '/api/products/price-changes', accessToken)
        .send(body)
        .expect(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect((await storedProduct(surf)).salePrice).toBe(30_000);
  });

  it('skips rows whose price is unchanged and rejects a change with nothing new', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, surf, box } = await createProducts();
    const sameDaal = { productId: daal.id, price: 50_000, expectedPrice: 50_000 };

    const response = await changePrices(accessToken, [
      sameDaal,
      { productId: surf.id, unitId: box, price: 240_000, expectedPrice: 240_000 },
      { productId: surf.id, price: 32_000, expectedPrice: 30_000 },
    ]).expect(201);

    const { priceChange, products } = response.body.data;
    expect(priceChange.items.map((item) => [item.productId, item.unitId])).toEqual([[surf.id, null]]);
    expect(products.map((product) => product.id)).toEqual([surf.id]);
    // The box got no fixed price, so it follows the new sale price.
    expect(unitPrices(products[0])[1]).toEqual(['Box of 8', null, 256_000]);
    expect(await AuditLog.countDocuments({ entityId: daal._id })).toBe(0);

    const nothing = await changePrices(accessToken, [
      sameDaal,
      { productId: surf.id, unitId: box, price: 256_000, expectedPrice: 256_000 },
    ]).expect(400);
    expect(nothing.body.error.code).toBe('NOTHING_TO_CHANGE');
    expect(await PriceChange.countDocuments()).toBe(1);
  });

  it('rejects unknown products and units, changing nothing', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, surf } = await createProducts();
    const daalRow = { productId: daal.id, price: 60_000, expectedPrice: 50_000 };

    const product = await changePrices(accessToken, [
      daalRow,
      { productId: UNKNOWN_ID, price: 100, expectedPrice: 100 },
    ]).expect(404);
    expect(product.body.error).toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
      details: [{ productId: UNKNOWN_ID, unitId: null }],
    });

    const unit = await changePrices(accessToken, [
      daalRow,
      { productId: surf.id, unitId: UNKNOWN_ID, price: 100, expectedPrice: 100 },
    ]).expect(404);
    expect(unit.body.error).toMatchObject({
      code: 'UNIT_NOT_FOUND',
      details: [{ productId: surf.id, unitId: UNKNOWN_ID }],
    });

    expect((await storedProduct(daal)).salePrice).toBe(50_000);
    expect(await PriceChange.countDocuments()).toBe(0);
  });

  it('needs the catalog permission and shows costs only to those who may see them', async () => {
    const { surf } = await createProducts();
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    const owner = await loginAs('super_admin');
    const surfAt = (expectedPrice, price) => [{ productId: surf.id, price, expectedPrice }];
    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['catalog'] });

    await request(app).post('/api/products/price-changes').send({}).expect(401);
    const forCashier = await changePrices(cashier.accessToken, surfAt(30_000, 31_000)).expect(403);
    const forManager = await changePrices(manager.accessToken, surfAt(30_000, 31_000)).expect(403);
    expect(forCashier.body.error.code).toBe('PERMISSION_DENIED');
    expect(forManager.body.error.code).toBe('PERMISSION_DENIED');
    expect((await storedProduct(surf)).salePrice).toBe(30_000);

    const byOwner = await changePrices(owner.accessToken, surfAt(30_000, 31_000)).expect(201);
    expect(byOwner.body.data.products[0]).toHaveProperty('avgCost');

    await User.updateOne({ _id: cashier.user.id }, { grantedPermissions: ['catalog'] });
    const byCashier = await changePrices(cashier.accessToken, surfAt(31_000, 32_000)).expect(201);
    expect(byCashier.body.data.priceChange.number).toBe('PCH-000002');
    expect(byCashier.body.data.products[0]).not.toHaveProperty('avgCost');
  });

  it('lets only one of two changes from the same shown price through', async () => {
    const { accessToken } = await loginAs('manager');
    const { surf } = await createProducts();

    const responses = await Promise.all(
      [31_000, 32_000].map((price) =>
        changePrices(accessToken, [{ productId: surf.id, price, expectedPrice: 30_000 }]),
      ),
    );

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const winner = responses.find((response) => response.status === 201);
    const loser = responses.find((response) => response.status === 409);
    const newPrice = winner.body.data.priceChange.items[0].to;
    expect(loser.body.error.code).toBe('PRICES_CHANGED');
    expect(loser.body.error.details).toEqual([
      { productId: surf.id, unitId: null, currentPrice: newPrice },
    ]);
    expect((await storedProduct(surf)).salePrice).toBe(newPrice);
    expect(await PriceChange.countDocuments()).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'product.update' })).toBe(1);
  });

  it('replays a request sent twice at the same moment instead of reporting its own change', async () => {
    const { accessToken } = await loginAs('manager');
    const { surf } = await createProducts();
    const clientRequestId = randomUUID();
    const items = [{ productId: surf.id, price: 32_000, expectedPrice: 30_000 }];

    const responses = await Promise.all([
      changePrices(accessToken, items, clientRequestId),
      changePrices(accessToken, items, clientRequestId),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    expect(responses[0].body.data.priceChange).toEqual(responses[1].body.data.priceChange);
    expect(await PriceChange.countDocuments()).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'product.update' })).toBe(1);
  });
});
