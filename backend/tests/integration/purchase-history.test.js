const request = require('supertest');
const { createApp } = require('../../src/app');
const { PurchaseOrder } = require('../../src/models/PurchaseOrder');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct, createSupplier } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role) =>
  createUserAndLogin(app, { role, email: `${role}@example.com`, name: `Test ${role}` });

const line = (product, quantity, unitCost) => ({ productId: String(product._id), quantity, unitCost });

/** Creates a draft for `items` and receives it on `receivedAt`, with optional receive overrides. */
async function buy(token, supplier, items, receivedAt, receive = {}) {
  const created = await authed('post', '/api/purchase-orders', token)
    .send({ supplierId: String(supplier._id), items })
    .expect(201);
  const order = created.body.data.purchaseOrder;
  const overrides = receive.items?.(order) ?? [];
  await authed('post', `/api/purchase-orders/${order.id}/receive`, token)
    .send({ ...receive, items: overrides })
    .expect(200);
  await PurchaseOrder.updateOne({ _id: order.id }, { receivedAt: new Date(receivedAt) });
  return order;
}

async function setup() {
  const { accessToken } = await loginAs('manager');
  const karachi = await createSupplier({ name: 'Karachi Traders' });
  const lahore = await createSupplier({ name: 'Lahore Mills' });
  const daal = await createProduct({ name: 'Daal Mash' });
  const oil = await createProduct({ name: 'Cooking Oil', unitType: 'piece', units: [] });
  const sugar = await createProduct({ name: 'Sugar' });

  // 50 kg at Rs 400/kg with 2 kg kaat and a 10% tax, then 20 kg at Rs 420/kg.
  const first = await buy(accessToken, karachi, [line(daal, 50_000, 40_000)], '2026-11-01T06:00:00Z', {
    items: (order) => [{ lineId: order.items[0].id, quantity: 50_000, unitCost: 40_000, kaatQuantity: 2000 }],
    taxes: [{ name: 'GST', type: 'percent', value: 1000 }],
  });
  const second = await buy(
    accessToken,
    lahore,
    [line(daal, 20_000, 42_000), line(oil, 12, 30_000)],
    '2026-11-20T06:00:00Z',
  );
  // Daal not delivered (0 is not a purchase); 6 more bottles of oil at Rs 310.
  await buy(
    accessToken,
    karachi,
    [line(daal, 10_000, 45_000), line(oil, 6, 31_000)],
    '2026-11-25T06:00:00Z',
    { items: (order) => [{ lineId: order.items[0].id, quantity: 0, unitCost: 45_000 }] },
  );
  // Ordered but not received yet.
  await authed('post', '/api/purchase-orders', accessToken)
    .send({ supplierId: String(karachi._id), items: [line(daal, 5000, 50_000)] })
    .expect(201);

  return { accessToken, karachi, lahore, daal, oil, sugar, first, second };
}

describe('GET /api/purchase-orders/purchase-history', () => {
  it('lists every delivered purchase of a product, newest first, as billed', async () => {
    const { accessToken, karachi, lahore, daal, first, second } = await setup();

    const response = await authed(
      'get',
      `/api/purchase-orders/purchase-history?productId=${daal._id}`,
      accessToken,
    ).expect(200);

    expect(response.body.data).toEqual({
      purchases: [
        {
          purchaseOrderId: second.id,
          lineId: second.items[0].id,
          poNumber: second.poNumber,
          supplier: { id: String(lahore._id), name: 'Lahore Mills' },
          receivedAt: '2026-11-20T06:00:00.000Z',
          unitLabel: null,
          unitType: 'weight',
          quantity: 20_000,
          kaatQuantity: 0,
          unitCost: 42_000,
          total: 840_000,
          taxAmount: 0,
          discountAmount: 0,
        },
        {
          purchaseOrderId: first.id,
          lineId: first.items[0].id,
          poNumber: first.poNumber,
          supplier: { id: String(karachi._id), name: 'Karachi Traders' },
          receivedAt: '2026-11-01T06:00:00.000Z',
          unitLabel: null,
          unitType: 'weight',
          quantity: 50_000,
          kaatQuantity: 2000,
          unitCost: 40_000,
          total: 2_000_000,
          taxAmount: 200_000,
          discountAmount: 0,
        },
      ],
      pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
    });
  });

  it('lists each pack of one order as its own purchase, with the pack label', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const surf = await createProduct({
      name: 'Surf Excel',
      unitType: 'piece',
      units: [
        { label: 'Regular', quantity: 1, barcode: '8961000000011' },
        { label: 'Offer', quantity: 1, barcode: '8961000000028' },
      ],
    });
    const order = await buy(
      accessToken,
      supplier,
      [
        { ...line(surf, 12, 42_000), unitId: String(surf.units[0]._id) },
        { ...line(surf, 24, 36_000), unitId: String(surf.units[1]._id) },
      ],
      '2026-11-20T06:00:00Z',
    );

    const response = await authed(
      'get',
      `/api/purchase-orders/purchase-history?productId=${surf._id}`,
      accessToken,
    ).expect(200);

    expect(response.body.data.purchases).toEqual([
      expect.objectContaining({ lineId: order.items[0].id, unitLabel: 'Regular', quantity: 12 }),
      expect.objectContaining({ lineId: order.items[1].id, unitLabel: 'Offer', quantity: 24 }),
    ]);
  });

  it('pages through the history', async () => {
    const { accessToken, daal, first } = await setup();

    const response = await authed(
      'get',
      `/api/purchase-orders/purchase-history?productId=${daal._id}&page=2&limit=1`,
      accessToken,
    ).expect(200);

    expect(response.body.data.purchases.map((purchase) => purchase.poNumber)).toEqual([
      first.poNumber,
    ]);
    expect(response.body.data.pagination).toEqual({ page: 2, limit: 1, total: 2, totalPages: 2 });
  });

  it('returns an empty list for a product never bought', async () => {
    const { accessToken } = await loginAs('manager');
    const sugar = await createProduct({ name: 'Sugar' });

    const response = await authed(
      'get',
      `/api/purchase-orders/purchase-history?productId=${sugar._id}`,
      accessToken,
    ).expect(200);

    expect(response.body.data).toEqual({
      purchases: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
    });
  });

  it('rejects a bad product id or unknown filters', async () => {
    const { accessToken } = await loginAs('manager');

    await authed('get', '/api/purchase-orders/purchase-history?productId=nope', accessToken).expect(400);
    await authed('get', '/api/purchase-orders/purchase-history', accessToken).expect(400);
    await authed(
      'get',
      '/api/purchase-orders/purchase-history?productId=0123456789abcdef01234567&x=1',
      accessToken,
    ).expect(400);
  });
});

describe('GET /api/purchase-orders/last-purchases', () => {
  it('returns the newest purchase of each product and leaves out products never bought', async () => {
    const { accessToken, daal, oil, sugar, second } = await setup();

    const response = await authed(
      'get',
      `/api/purchase-orders/last-purchases?productIds=${daal._id},${oil._id},${sugar._id}`,
      accessToken,
    ).expect(200);

    const { lastPurchases } = response.body.data;
    expect(Object.keys(lastPurchases).sort()).toEqual([String(daal._id), String(oil._id)].sort());
    expect(lastPurchases[String(daal._id)]).toMatchObject({
      poNumber: second.poNumber,
      unitCost: 42_000,
      quantity: 20_000,
      receivedAt: '2026-11-20T06:00:00.000Z',
    });
    expect(lastPurchases[String(oil._id)]).toMatchObject({
      unitType: 'piece',
      quantity: 6,
      unitCost: 31_000,
      total: 186_000,
      receivedAt: '2026-11-25T06:00:00.000Z',
    });
  });

  it('rejects an empty or bad id list', async () => {
    const { accessToken } = await loginAs('manager');

    await authed('get', '/api/purchase-orders/last-purchases', accessToken).expect(400);
    await authed('get', '/api/purchase-orders/last-purchases?productIds=', accessToken).expect(400);
    await authed('get', '/api/purchase-orders/last-purchases?productIds=a,b', accessToken).expect(400);
  });
});

describe('purchase history access', () => {
  it('is for managers and the owner only', async () => {
    const { accessToken } = await loginAs('cashier');
    const sugar = await createProduct({ name: 'Sugar' });

    await authed(
      'get',
      `/api/purchase-orders/purchase-history?productId=${sugar._id}`,
      accessToken,
    ).expect(403);
    await authed(
      'get',
      `/api/purchase-orders/last-purchases?productIds=${sugar._id}`,
      accessToken,
    ).expect(403);
  });

  it('shows supplier bill prices to a manager without the reports switch, like the orders do', async () => {
    const { accessToken, daal } = await setup();
    await User.updateOne({ role: 'manager' }, { deniedPermissions: ['reports'] });

    const response = await authed(
      'get',
      `/api/purchase-orders/purchase-history?productId=${daal._id}`,
      accessToken,
    ).expect(200);

    expect(response.body.data.purchases[0].unitCost).toBe(42_000);
  });
});
