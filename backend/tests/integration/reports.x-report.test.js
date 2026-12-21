const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { Customer } = require('../../src/models/Customer');
const { DrawerEntry } = require('../../src/models/DrawerEntry');
const { Sale } = require('../../src/models/Sale');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createCategory, createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();
const DAY_MS = 24 * 60 * 60 * 1000;

const loginAs = (role) =>
  createUserAndLogin(app, { role, email: `${role}@example.com`, name: `Test ${role}` });

const post = (path, token, body) =>
  request(app)
    .post(path)
    .set('Authorization', `Bearer ${token}`)
    .send({ clientRequestId: crypto.randomUUID(), ...body });

const xReport = (token, query = '') =>
  request(app).get(`/api/reports/x-report${query}`).set('Authorization', `Bearer ${token}`);

const sell = (token, body) =>
  post('/api/sales', token, { cashReceived: body.expectedTotal, ...body })
    .expect(201)
    .then((response) => response.body.data.sale);

describe('GET /api/reports/x-report', () => {
  it('needs the reports permission and valid dates', async () => {
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');

    await request(app).get('/api/reports/x-report').expect(401);
    await xReport(cashier.accessToken).expect(403);
    await xReport(manager.accessToken, '?dateFrom=2026-12-02&dateTo=2026-12-01').expect(400);
  });

  it('is all zeros on a day without sales', async () => {
    const { accessToken } = await loginAs('manager');

    const { data } = (await xReport(accessToken).expect(200)).body;

    expect(data.departments).toEqual({ sales: [], refunds: [] });
    expect(data.summary).toMatchObject({ saleCount: 0, grossSales: 0, roundOff: 0, netTotal: 0 });
    expect(data).toMatchObject({ collected: 0, creditSales: 0, cashInDrawer: 0 });
    expect(data.payments).toHaveLength(5);
  });

  it('adds up departments, discounts, refunds, payments, khata and the drawer cash', async () => {
    const { accessToken } = await loginAs('manager');
    const surf = await createProduct({
      name: 'Excel Surf',
      unitType: 'piece',
      salePrice: 30_000,
      stock: { shop: 50 },
    });
    // Two categories of one department, spelled differently.
    const meatIn = async (department) => (await createCategory({ department }))._id;
    const mutton = await createProduct({
      name: 'Mutton',
      salePrice: 200_000,
      category: await meatIn('Shop 365 Meat'),
      stock: { shop: 5_000 },
    });
    const beef = await createProduct({
      name: 'Beef',
      salePrice: 100_000,
      category: await meatIn('SHOP 365 MEAT'),
      stock: { shop: 5_000 },
    });
    const line = (product, quantity, extra) => ({
      productId: String(product._id),
      quantity,
      ...extra,
    });

    // Rs 600 surf less Rs 20, Rs 500 mutton, then Rs 80 off the bill.
    await sell(accessToken, {
      items: [line(surf, 2, { discount: 2_000 }), line(mutton, 250)],
      discount: 8_000,
      expectedTotal: 100_000,
    });
    const card = await sell(accessToken, {
      items: [line(surf, 1)],
      paymentMethod: 'card',
      cashReceived: undefined,
      expectedTotal: 30_000,
    });
    const { body } = await post('/api/customers', accessToken, {
      clientRequestId: undefined,
      name: 'Aslam',
    }).expect(201);
    const customerId = body.data.customer.id;
    await Customer.updateOne({ _id: customerId }, { creditLimit: 1_000_000 });
    await sell(accessToken, {
      items: [line(surf, 2)],
      customerId,
      creditAmount: 20_000,
      cashReceived: 40_000,
      expectedTotal: 60_000,
    });
    await sell(accessToken, { items: [line(beef, 100)], expectedTotal: 10_000 });

    // A bill voided the same day leaves no trace; one of yesterday gave cash back today.
    const voidBill = (sale) =>
      post(`/api/sales/${sale.id}/void`, accessToken, {
        clientRequestId: undefined,
        reason: 'Mistake',
      }).expect(200);
    await voidBill(await sell(accessToken, { items: [line(surf, 1)], expectedTotal: 30_000 }));
    const earlier = await sell(accessToken, { items: [line(surf, 1)], expectedTotal: 30_000 });
    await Sale.collection.updateOne(
      { invoiceNo: earlier.invoiceNo },
      { $set: { createdAt: new Date(Date.now() - DAY_MS) } },
    );
    await voidBill(earlier);

    await post(`/api/sales/${card.id}/returns`, accessToken, {
      clientRequestId: undefined,
      items: [{ lineId: card.items[0].id, quantity: 1, restock: true }],
      reason: 'Torn',
    }).expect(201);
    await post('/api/sales/returns', accessToken, {
      items: [line(mutton, 250)],
      expectedTotal: 50_000,
    }).expect(201);
    await post(`/api/customers/${customerId}/payments`, accessToken, { amount: 5_000 }).expect(201);
    await post('/api/void-items', accessToken, {
      clientRequestId: undefined,
      items: [
        {
          clientId: crypto.randomUUID(),
          kind: 'removed',
          billRequestId: crypto.randomUUID(),
          productId: String(surf._id),
          unitId: null,
          quantity: 1,
          count: null,
          amount: 30_000,
          voidedAt: new Date().toISOString(),
        },
      ],
    }).expect(201);

    const { data } = (await xReport(accessToken).expect(200)).body;

    expect(data.departments).toEqual({
      sales: [
        // The Rs 80 off the bill is shared 580 to 500.
        { name: 'GROCERY', gross: 150_000, discount: 6_296, net: 143_704 },
        { name: 'SHOP 365 MEAT', gross: 60_000, discount: 3_704, net: 56_296 },
      ],
      refunds: [
        { name: 'SHOP 365 MEAT', gross: 50_000, discount: 0, net: 50_000 },
        { name: 'GROCERY', gross: 30_000, discount: 0, net: 30_000 },
      ],
    });
    expect(data.summary).toEqual({
      saleCount: 4,
      grossSales: 210_000,
      itemDiscounts: 2_000,
      billDiscounts: 8_000,
      roundOff: 0,
      netSales: 200_000,
      refunds: 30_000,
      returnsWithoutReceipt: 50_000,
      netTotal: 120_000,
    });
    expect(data.payments.filter((row) => row.net !== 0)).toEqual([{ method: 'cash', net: 100_000 }]);
    expect(data).toMatchObject({
      collected: 100_000,
      creditSales: 20_000,
      khataReceived: 5_000,
      earlierBillsVoided: 30_000,
      cashInDrawer: 75_000,
      voidItems: { count: 1, amount: 30_000 },
    });

    // The drawer agrees, apart from the Rs 300 the earlier bill brought in before today.
    const drawer = await DrawerEntry.find({ method: 'cash' }).lean();
    expect(drawer.reduce((sum, entry) => sum + entry.amount, 0) - 30_000).toBe(data.cashInDrawer);
  });
});
