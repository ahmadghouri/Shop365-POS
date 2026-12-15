const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { AuditLog } = require('../../src/models/AuditLog');
const { Customer } = require('../../src/models/Customer');
const { Sale } = require('../../src/models/Sale');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role) =>
  createUserAndLogin(app, { role, email: `${role}@example.com`, name: `Test ${role}` });

/** Posts a sale without cash received, so non-cash bills send only what they need. */
const sell = (token, body) =>
  authed('post', '/api/sales', token).send({ clientRequestId: crypto.randomUUID(), ...body });

const createSurf = () =>
  createProduct({
    name: 'Excel Surf',
    unitType: 'piece',
    salePrice: 30_000,
    avgCost: 25_000,
    stock: { warehouse: 0, shop: 50 },
  });

/** `quantity` surf packets at Rs 300 each. */
const surfCart = (surf, quantity = 1) => ({
  items: [{ productId: String(surf._id), quantity }],
  expectedTotal: 30_000 * quantity,
});

const NON_CASH = ['jazzcash', 'easypaisa', 'bank', 'card'];

describe('POST /api/sales payment methods', () => {
  it('defaults to cash without a reference', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, { ...surfCart(surf), cashReceived: 50_000 }).expect(
      201,
    );

    expect(response.body.data.sale).toMatchObject({
      paymentMethod: 'cash',
      paymentReference: null,
      cashReceived: 50_000,
      change: 20_000,
    });
  });

  it.each(NON_CASH)('records a %s bill with no cash and no change', async (paymentMethod) => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, {
      ...surfCart(surf, 2),
      paymentMethod,
      paymentReference: '  TX-123  ',
    }).expect(201);

    const { sale } = response.body.data;
    expect(sale).toMatchObject({
      total: 60_000,
      paymentMethod,
      paymentReference: 'TX-123',
      cashReceived: 0,
      change: 0,
    });
    const list = await authed('get', '/api/sales', accessToken).expect(200);
    expect(list.body.data.sales[0].paymentMethod).toBe(paymentMethod);
  });

  it('accepts a non-cash bill whose cash received equals the amount due', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, {
      ...surfCart(surf),
      paymentMethod: 'card',
      cashReceived: 30_000,
    }).expect(201);

    expect(response.body.data.sale).toMatchObject({ cashReceived: 0, change: 0 });
  });

  it.each([29_000, 31_000])(
    'rejects a non-cash bill with cash received %i that is not the amount due',
    async (cashReceived) => {
      const { accessToken } = await loginAs('cashier');
      const surf = await createSurf();

      const response = await sell(accessToken, {
        ...surfCart(surf),
        paymentMethod: 'jazzcash',
        cashReceived,
      }).expect(400);

      expect(response.body.error).toMatchObject({
        code: 'PAYMENT_AMOUNT_MISMATCH',
        details: { amountDue: 30_000 },
      });
      expect(await Sale.countDocuments()).toBe(0);
    },
  );

  it.each([
    ['an unknown method', { paymentMethod: 'cheque', cashReceived: 30_000 }, 'paymentMethod'],
    ['a cash bill without cash received', {}, 'cashReceived'],
    ['a reference on a cash bill', { cashReceived: 30_000, paymentReference: 'X' }, 'paymentReference'],
    [
      'a reference over 40 characters',
      { paymentMethod: 'bank', paymentReference: 'X'.repeat(41) },
      'paymentReference',
    ],
  ])('rejects %s', async (label, body, field) => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, { ...surfCart(surf), ...body }).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual([expect.objectContaining({ field })]);
  });

  it('stores an empty reference as none', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, {
      ...surfCart(surf),
      paymentMethod: 'easypaisa',
      paymentReference: '   ',
    }).expect(201);

    expect(response.body.data.sale.paymentReference).toBeNull();
  });

  it('still checks the expected total for a non-cash bill', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, {
      ...surfCart(surf),
      expectedTotal: 25_000,
      paymentMethod: 'card',
    }).expect(409);

    expect(response.body.error).toMatchObject({ code: 'PRICE_CHANGED', details: { total: 30_000 } });
  });

  it('puts part on khata and takes the rest by JazzCash', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();
    const customer = await Customer.create({ name: 'Aslam', creditLimit: 1_000_000 });

    const response = await sell(accessToken, {
      ...surfCart(surf, 2),
      customerId: String(customer._id),
      creditAmount: 10_000,
      paymentMethod: 'jazzcash',
      cashReceived: 50_000,
    }).expect(201);

    expect(response.body.data.sale).toMatchObject({
      total: 60_000,
      creditAmount: 10_000,
      customerBalance: 10_000,
      paymentMethod: 'jazzcash',
      cashReceived: 0,
      change: 0,
    });
  });
});

describe('voids and returns of non-cash sales', () => {
  async function cardSale() {
    const manager = await loginAs('manager');
    const surf = await createSurf();
    const response = await sell(manager.accessToken, {
      ...surfCart(surf, 2),
      paymentMethod: 'card',
      paymentReference: 'AUTH 991',
    }).expect(201);
    return { manager, sale: response.body.data.sale };
  }

  it('voids a card sale and logs the refund method', async () => {
    const { manager, sale } = await cardSale();

    const response = await authed('post', `/api/sales/${sale.id}/void`, manager.accessToken)
      .send({ reason: 'Card declined later' })
      .expect(200);

    expect(response.body.data.sale).toMatchObject({ status: 'voided', paymentMethod: 'card' });
    const entry = await AuditLog.findOne({ action: 'sale.void' }).lean();
    expect(entry.changes).toContainEqual({ field: 'paymentMethod', from: null, to: 'card' });
  });

  it('returns part of a card sale and counts the refund under card', async () => {
    const { manager, sale } = await cardSale();

    await authed('post', `/api/sales/${sale.id}/returns`, manager.accessToken)
      .send({ items: [{ lineId: sale.items[0].id, quantity: 1, restock: true }], reason: 'Torn' })
      .expect(201);

    const entry = await AuditLog.findOne({ action: 'sale.return' }).lean();
    expect(entry.changes).toContainEqual({ field: 'paymentMethod', from: null, to: 'card' });
    const summary = await authed('get', '/api/reports/sales-summary', manager.accessToken).expect(
      200,
    );
    expect(summary.body.data.byPaymentMethod).toContainEqual({
      method: 'card',
      saleCount: 1,
      received: 60_000,
      refunds: 30_000,
      net: 30_000,
    });
  });
});

describe('payment methods in lists and reports', () => {
  it('breaks the sales summary down by method, khata and old sales included', async () => {
    const { accessToken } = await loginAs('manager');
    const surf = await createSurf();
    const customer = await Customer.create({ name: 'Aslam', creditLimit: 1_000_000 });
    await sell(accessToken, { ...surfCart(surf), cashReceived: 50_000 }).expect(201);
    const old = await sell(accessToken, { ...surfCart(surf), cashReceived: 30_000 }).expect(201);
    // A sale saved before payment methods existed.
    await Sale.collection.updateOne(
      { invoiceNo: old.body.data.sale.invoiceNo },
      { $unset: { paymentMethod: '', paymentReference: '' } },
    );
    const khata = await sell(accessToken, {
      ...surfCart(surf, 2),
      customerId: String(customer._id),
      creditAmount: 20_000,
      paymentMethod: 'jazzcash',
    }).expect(201);
    // Refund 30000: the 20000 khata part comes off the khata, 10000 goes back by JazzCash.
    const sale = khata.body.data.sale;
    await authed('post', `/api/sales/${sale.id}/returns`, accessToken)
      .send({ items: [{ lineId: sale.items[0].id, quantity: 1, restock: true }], reason: 'Extra' })
      .expect(201);

    const response = await authed('get', '/api/reports/sales-summary', accessToken).expect(200);

    expect(response.body.data.summary).toMatchObject({ netSales: 120_000, refunds: 30_000 });
    expect(response.body.data.byPaymentMethod).toEqual([
      { method: 'cash', saleCount: 2, received: 60_000, refunds: 0, net: 60_000 },
      { method: 'jazzcash', saleCount: 1, received: 40_000, refunds: 10_000, net: 30_000 },
      { method: 'easypaisa', saleCount: 0, received: 0, refunds: 0, net: 0 },
      { method: 'bank', saleCount: 0, received: 0, refunds: 0, net: 0 },
      { method: 'card', saleCount: 0, received: 0, refunds: 0, net: 0 },
    ]);
  });

  it('reads an old sale without a method as cash and filters the list by method', async () => {
    const { accessToken } = await loginAs('manager');
    const surf = await createSurf();
    const old = await sell(accessToken, { ...surfCart(surf), cashReceived: 30_000 }).expect(201);
    await Sale.collection.updateOne(
      { invoiceNo: old.body.data.sale.invoiceNo },
      { $unset: { paymentMethod: '', paymentReference: '' } },
    );
    await sell(accessToken, { ...surfCart(surf), paymentMethod: 'bank' }).expect(201);

    const detail = await authed('get', `/api/sales/${old.body.data.sale.id}`, accessToken).expect(
      200,
    );
    expect(detail.body.data.sale).toMatchObject({ paymentMethod: 'cash', paymentReference: null });

    const cash = await authed('get', '/api/sales?paymentMethod=cash', accessToken).expect(200);
    expect(cash.body.data.sales.map((row) => row.invoiceNo)).toEqual(['INV-000001']);
    const bank = await authed('get', '/api/sales?paymentMethod=bank', accessToken).expect(200);
    expect(bank.body.data.sales.map((row) => row.invoiceNo)).toEqual(['INV-000002']);
    await authed('get', '/api/sales?paymentMethod=cheque', accessToken).expect(400);
  });
});
