const crypto = require('node:crypto');
const { Types } = require('mongoose');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { Product } = require('../../src/models/Product');
const { PurchaseOrder } = require('../../src/models/PurchaseOrder');
const { Sale } = require('../../src/models/Sale');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct, createSupplier } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const NOVEMBER = 'dateFrom=2026-11-01&dateTo=2026-11-30';

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role) =>
  createUserAndLogin(app, { role, email: `${role}@example.com`, name: `Test ${role}` });

const packsOf = (product, token, query = NOVEMBER) =>
  authed('get', `/api/products/${product._id}/packs?${query}`, token);

/** Surf Excel: one stock and cost, sold loose, as "Regular" or "Offer" packs or by the carton. */
const createSurf = () =>
  createProduct({
    name: 'Surf Excel',
    unitType: 'piece',
    salePrice: 50_000,
    avgCost: 40_000,
    stock: { shop: 200 },
    units: [
      { label: 'Regular', quantity: 1, barcode: '8961000000011' },
      { label: 'Offer', quantity: 1, barcode: '8961000000028', priceOverride: 47_000 },
      { label: 'Carton of 12', quantity: 12 },
    ],
  });

const unitIdOf = (product, label) =>
  String(product.units.find((unit) => unit.label === label)._id);

const pack = (product, label, count) => ({
  productId: String(product._id),
  unitId: unitIdOf(product, label),
  count,
});

const loose = (product, quantity) => ({ productId: String(product._id), quantity });

/** Receives an order of `items` (`{ label?, quantity }`, Rs 400 each) on `receivedAt`. */
async function buy(token, product, items, receivedAt, kaat = {}) {
  const supplier = await createSupplier();
  const created = await authed('post', '/api/purchase-orders', token)
    .send({
      supplierId: String(supplier._id),
      items: items.map(({ label, quantity }) => ({
        productId: String(product._id),
        ...(label ? { unitId: unitIdOf(product, label) } : {}),
        quantity,
        unitCost: 40_000,
      })),
    })
    .expect(201);
  const order = created.body.data.purchaseOrder;
  if (receivedAt) {
    await authed('post', `/api/purchase-orders/${order.id}/receive`, token)
      .send({
        items: order.items.map((line) => ({
          lineId: line.id,
          quantity: line.quantity,
          unitCost: line.unitCost,
          kaatQuantity: kaat[line.unitLabel] ?? 0,
        })),
      })
      .expect(200);
    await PurchaseOrder.updateOne({ _id: order.id }, { receivedAt: new Date(receivedAt) });
  }
}

/** Moves a sale (and its first return) to fixed instants, bypassing timestamps. */
const backdate = (sale, createdAt, returnedAt) =>
  Sale.collection.updateOne(
    { _id: new Types.ObjectId(sale.id) },
    {
      $set: {
        createdAt: new Date(createdAt),
        ...(returnedAt ? { 'returns.0.createdAt': new Date(returnedAt) } : {}),
      },
    },
  );

async function sell(token, items, expectedTotal, soldAt) {
  const response = await authed('post', '/api/sales', token)
    .send({
      clientRequestId: crypto.randomUUID(),
      items,
      cashReceived: expectedTotal,
      expectedTotal,
    })
    .expect(201);
  const { sale } = response.body.data;
  await backdate(sale, soldAt);
  return sale;
}

const giveBack = (token, sale, items) =>
  authed('post', `/api/sales/${sale.id}/returns`, token)
    .send({ items, reason: 'Customer changed mind' })
    .expect(201);

/**
 * November (Asia/Karachi, UTC+5), in pieces:
 * - Bought: 24 Regular, 30 Offer with 6 kaat, 3 cartons and 5 loose. October: 100 Regular.
 *   Ordered but not received: 50 Offer.
 * - Sold: 3 Regular + 2 Offer + 4 loose, 1 carton. Voided: 5 Offer. October: 7 Regular.
 *   1 Dec 00:30 local: 10 Regular.
 * - Returned in November: 1 Offer restocked (and 1 Regular not restocked) of the November bill,
 *   1 Regular of the October bill, and a return bill (no receipt) of 2 Offer and 3 loose.
 */
async function seedSurf() {
  const { accessToken } = await loginAs('manager');
  const surf = await createSurf();

  await buy(
    accessToken,
    surf,
    [
      { label: 'Regular', quantity: 24 },
      { label: 'Offer', quantity: 30 },
      { label: 'Carton of 12', quantity: 36 },
      { quantity: 5 },
    ],
    '2026-11-10T06:00:00Z',
    { Offer: 6 },
  );
  await buy(accessToken, surf, [{ label: 'Regular', quantity: 100 }], '2026-10-15T06:00:00Z');
  await buy(accessToken, surf, [{ label: 'Offer', quantity: 50 }], null);

  const november = await sell(
    accessToken,
    [pack(surf, 'Regular', 3), pack(surf, 'Offer', 2), loose(surf, 4)],
    150_000 + 94_000 + 200_000,
    '2026-11-12T06:00:00Z',
  );
  await sell(accessToken, [pack(surf, 'Carton of 12', 1)], 600_000, '2026-11-13T06:00:00Z');
  const voided = await sell(accessToken, [pack(surf, 'Offer', 5)], 235_000, '2026-11-14T06:00Z');
  await authed('post', `/api/sales/${voided.id}/void`, accessToken)
    .send({ reason: 'Wrong item' })
    .expect(200);
  const october = await sell(accessToken, [pack(surf, 'Regular', 7)], 350_000, '2026-10-20T06:00Z');
  await sell(accessToken, [pack(surf, 'Regular', 10)], 500_000, '2026-11-30T19:30:00Z');

  await giveBack(accessToken, november, [
    { lineId: november.items[1].id, quantity: 1, restock: true },
    { lineId: november.items[0].id, quantity: 1, restock: false },
  ]);
  await backdate(november, '2026-11-12T06:00:00Z', '2026-11-15T06:00:00Z');
  await giveBack(accessToken, october, [
    { lineId: october.items[0].id, quantity: 1, restock: true },
  ]);
  await backdate(october, '2026-10-20T06:00:00Z', '2026-11-16T06:00:00Z');
  const returnBill = await authed('post', '/api/sales/returns', accessToken)
    .send({
      clientRequestId: crypto.randomUUID(),
      items: [pack(surf, 'Offer', 2), loose(surf, 3)],
      expectedTotal: 94_000 + 150_000,
    })
    .expect(201);
  await backdate(returnBill.body.data.sale, '2026-11-17T06:00:00Z', '2026-11-17T06:00:00Z');

  return { accessToken, surf };
}

const row = (unitId, label, barcode, unitQuantity, bought, sold, returned) => ({
  unitId,
  label,
  barcode,
  unitQuantity,
  bought,
  sold,
  returned,
  left: bought - sold + returned,
});

describe('GET /api/products/:productId/packs', () => {
  it('counts bought, sold, returned and left per pack, and loose lines in base units', async () => {
    const { accessToken, surf } = await seedSurf();

    const response = await packsOf(surf, accessToken).expect(200);

    expect(response.body.data).toEqual({
      packs: [
        row(unitIdOf(surf, 'Regular'), 'Regular', '8961000000011', 1, 24, 3, 1),
        row(unitIdOf(surf, 'Offer'), 'Offer', '8961000000028', 1, 24, 2, 3),
        row(unitIdOf(surf, 'Carton of 12'), 'Carton of 12', null, 12, 3, 1, 0),
        row(null, 'No pack', null, 1, 5, 4, 3),
      ],
      // 200 - 9 - 12 (carton) - 7 - 10 + 1 + 1 + 5 back; 24 + 24 + 36 + 5 + 100 received.
      shopQuantity: 169,
      warehouseQuantity: 189,
    });
  });

  it('uses whole shop days for the range', async () => {
    const { accessToken, surf } = await seedSurf();

    const october = await packsOf(surf, accessToken, 'dateFrom=2026-10-01&dateTo=2026-10-31');
    expect(october.body.data.packs[0]).toMatchObject({ bought: 100, sold: 7, left: 93 });

    // The 10 Regular were sold at 00:30 on 1 December in the shop's time zone.
    const december = await packsOf(surf, accessToken, 'dateFrom=2026-12-01&dateTo=2026-12-01');
    expect(december.body.data.packs[0]).toMatchObject({ bought: 0, sold: 10, left: -10 });
  });

  it('counts a part of a pack when a pack line was not bought in whole packs', async () => {
    const { accessToken } = await loginAs('manager');
    const surf = await createSurf();
    await buy(accessToken, surf, [{ label: 'Carton of 12', quantity: 18 }], '2026-11-10T06:00:00Z');

    const response = await packsOf(surf, accessToken).expect(200);

    expect(response.body.data.packs[2]).toMatchObject({ bought: 1.5, left: 1.5 });
  });

  it('counts lines of a pack the product no longer has in "No pack", in base units', async () => {
    const { accessToken } = await loginAs('manager');
    const surf = await createSurf();
    await buy(accessToken, surf, [{ label: 'Carton of 12', quantity: 24 }], '2026-11-10T06:00:00Z');
    await Product.updateOne({ _id: surf._id }, { $pull: { units: { label: 'Carton of 12' } } });

    const response = await packsOf(surf, accessToken).expect(200);

    const labels = response.body.data.packs.map((pack) => pack.label);
    expect(labels).toEqual(['Regular', 'Offer', 'No pack']);
    expect(response.body.data.packs[2]).toMatchObject({ bought: 24, left: 24 });
  });

  it('gives zeros for a product with no purchases or sales', async () => {
    const { accessToken } = await loginAs('manager');
    const surf = await createSurf();

    const response = await packsOf(surf, accessToken).expect(200);

    const counts = response.body.data.packs.map(({ bought, sold, returned, left }) =>
      [bought, sold, returned, left].join(),
    );
    expect(counts).toEqual(['0,0,0,0', '0,0,0,0', '0,0,0,0', '0,0,0,0']);
    expect(response.body.data).toMatchObject({ shopQuantity: 200, warehouseQuantity: 0 });
  });

  it('is for managers and the owner, with or without the reports switch', async () => {
    const surf = await createSurf();
    const cashier = await createUserAndLogin(app, {
      role: 'cashier',
      email: 'cashier@example.com',
      name: 'Test cashier',
    });
    const owner = await loginAs('super_admin');
    const { accessToken } = await loginAs('manager');
    await User.updateOne(
      { role: 'manager' },
      { deniedPermissions: ['reports', 'catalog', 'stock'] },
    );

    await request(app).get(`/api/products/${surf._id}/packs`).expect(401);
    await packsOf(surf, cashier.accessToken).expect(403);
    await packsOf(surf, owner.accessToken).expect(200);
    const response = await packsOf(surf, accessToken).expect(200);
    expect(Object.keys(response.body.data.packs[0])).not.toContain('cost');
  });

  it('validates the product and the dates', async () => {
    const { accessToken } = await loginAs('manager');
    const surf = await createSurf();

    const missing = await packsOf({ _id: '0123456789abcdef01234567' }, accessToken).expect(404);
    expect(missing.body.error.code).toBe('PRODUCT_NOT_FOUND');
    await packsOf({ _id: 'nope' }, accessToken).expect(400);
    await packsOf(surf, accessToken, 'dateFrom=2026-11-30&dateTo=2026-11-01').expect(400);
    await packsOf(surf, accessToken, 'dateFrom=30-11-2026').expect(400);
    await packsOf(surf, accessToken, `${NOVEMBER}&limit=5`).expect(400);
  });
});
