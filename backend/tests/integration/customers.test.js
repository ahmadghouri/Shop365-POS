const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { AuditLog } = require('../../src/models/AuditLog');
const { Customer } = require('../../src/models/Customer');
const { Sale } = require('../../src/models/Sale');
const { Stock } = require('../../src/models/Stock');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

const sell = (token, { expectedTotal, ...body }) =>
  authed('post', '/api/sales', token).send({
    clientRequestId: crypto.randomUUID(),
    cashReceived: expectedTotal,
    expectedTotal,
    ...body,
  });

const createSurf = () =>
  createProduct({
    name: 'Excel Surf',
    unitType: 'piece',
    salePrice: 30_000,
    avgCost: 25_000,
    stock: { warehouse: 0, shop: 50 },
  });

const surfLine = (surf, quantity) => ({ productId: String(surf._id), quantity });

const createCustomer = (token, body) =>
  authed('post', '/api/customers', token).send(body).expect(201)
    .then((response) => response.body.data.customer);

const balanceOf = async (customer) => (await Customer.findById(customer.id).lean()).balance;

const pay = (token, customer, amount, clientRequestId = crypto.randomUUID()) =>
  authed('post', `/api/customers/${customer.id}/payments`, token).send({ clientRequestId, amount });

/** A customer allowed Rs 10,000 of credit, as a manager would set it. */
async function khataCustomer(token, name = 'Aslam') {
  const customer = await createCustomer(token, { name });
  await Customer.updateOne({ _id: customer.id }, { creditLimit: 1_000_000 });
  return customer;
}

describe('customers', () => {
  it('lets a manager create and edit customers with a credit limit', async () => {
    const manager = await loginAs('manager');

    const customer = await createCustomer(manager.accessToken, {
      name: 'Aslam',
      phone: '0300 1111111',
      creditLimit: 500_000,
    });
    expect(customer).toEqual({
      id: expect.any(String),
      name: 'Aslam',
      phone: '0300 1111111',
      address: '',
      notes: '',
      creditLimit: 500_000,
      balance: 0,
      isActive: true,
      createdAt: expect.any(String),
    });

    const response = await authed('patch', `/api/customers/${customer.id}`, manager.accessToken)
      .send({ phone: '', creditLimit: 0, isActive: false })
      .expect(200);
    expect(response.body.data.customer).toMatchObject({ phone: '', creditLimit: 0, isActive: false });
  });

  it('lets a cashier quick-add a customer, but not set a limit or edit', async () => {
    const cashier = await loginAs('cashier');

    const customer = await createCustomer(cashier.accessToken, { name: 'Bilal', phone: '0301' });
    await authed('post', '/api/customers', cashier.accessToken)
      .send({ name: 'Rich', creditLimit: 100 })
      .expect(403);
    await authed('patch', `/api/customers/${customer.id}`, cashier.accessToken)
      .send({ name: 'Bilal Khan' })
      .expect(403);
  });

  it('keeps phone numbers unique, but allows many customers without one', async () => {
    const manager = await loginAs('manager');
    await createCustomer(manager.accessToken, { name: 'A', phone: '0300' });
    await createCustomer(manager.accessToken, { name: 'B', phone: '' });
    await createCustomer(manager.accessToken, { name: 'C' });

    const response = await authed('post', '/api/customers', manager.accessToken)
      .send({ name: 'D', phone: '0300' })
      .expect(409);
    expect(response.body.error).toMatchObject({
      code: 'CUSTOMER_PHONE_TAKEN',
      details: [{ field: 'phone', message: expect.any(String) }],
    });
  });

  it('searches by name or phone and filters customers who owe money', async () => {
    const manager = await loginAs('manager');
    const aslam = await createCustomer(manager.accessToken, { name: 'Aslam', phone: '0300 777' });
    await createCustomer(manager.accessToken, { name: 'Bilal' });
    await Customer.updateOne({ _id: aslam.id }, { balance: 100 });

    const byPhone = await authed('get', '/api/customers?search=777', manager.accessToken);
    expect(byPhone.body.data.customers.map((customer) => customer.name)).toEqual(['Aslam']);
    const owing = await authed('get', '/api/customers?hasBalance=true', manager.accessToken);
    expect(owing.body.data.customers.map((customer) => customer.name)).toEqual(['Aslam']);
    const all = await authed('get', '/api/customers', manager.accessToken);
    expect(all.body.data.pagination.total).toBe(2);
  });
});

describe('khata sales', () => {
  it('puts part of the total on khata and takes the rest in cash', async () => {
    const cashier = await loginAs('cashier');
    const customer = await khataCustomer(cashier.accessToken);
    const surf = await createSurf();

    const response = await sell(cashier.accessToken, {
      items: [surfLine(surf, 2)],
      expectedTotal: 60_000,
      customerId: customer.id,
      creditAmount: 40_000,
      cashReceived: 50_000,
    }).expect(201);

    expect(response.body.data.sale).toMatchObject({
      total: 60_000,
      cashReceived: 50_000,
      change: 30_000,
      customer: { id: customer.id, name: 'Aslam' },
      creditAmount: 40_000,
      customerBalance: 40_000,
    });
    expect(await balanceOf(customer)).toBe(40_000);
  });

  it('rejects khata without a customer, over the total, or with too little cash', async () => {
    const cashier = await loginAs('cashier');
    const customer = await createCustomer(cashier.accessToken, { name: 'Aslam' });
    const surf = await createSurf();
    const base = { items: [surfLine(surf, 1)], expectedTotal: 30_000 };

    const noCustomer = await sell(cashier.accessToken, { ...base, creditAmount: 100 }).expect(400);
    expect(noCustomer.body.error.details).toEqual([
      expect.objectContaining({ field: 'customerId' }),
    ]);
    const overTotal = await sell(cashier.accessToken, {
      ...base,
      customerId: customer.id,
      creditAmount: 30_001,
    }).expect(400);
    expect(overTotal.body.error.code).toBe('CREDIT_EXCEEDS_TOTAL');
    const short = await sell(cashier.accessToken, {
      ...base,
      customerId: customer.id,
      creditAmount: 10_000,
      cashReceived: 19_999,
    }).expect(400);
    expect(short.body.error.code).toBe('CASH_INSUFFICIENT');
  });

  it('keeps the balance within the credit limit and writes nothing over it', async () => {
    const manager = await loginAs('manager');
    const customer = await createCustomer(manager.accessToken, {
      name: 'Aslam',
      creditLimit: 50_000,
    });
    const surf = await createSurf();
    const khata = (creditAmount) =>
      sell(manager.accessToken, {
        items: [surfLine(surf, 1)],
        expectedTotal: 30_000,
        customerId: customer.id,
        creditAmount,
        cashReceived: 30_000 - creditAmount,
      });

    await khata(30_000).expect(201);
    const response = await khata(25_000).expect(409);

    expect(response.body.error).toMatchObject({
      code: 'CREDIT_LIMIT_EXCEEDED',
      details: { creditLimit: 50_000, balance: 30_000, available: 20_000 },
    });
    expect(await balanceOf(customer)).toBe(30_000);
    expect(await Sale.countDocuments()).toBe(1);
    expect((await Stock.findOne({ product: surf._id, location: 'shop' })).quantity).toBe(49);
    await khata(20_000).expect(201);
  });

  it('allows no credit while the credit limit is 0', async () => {
    const cashier = await loginAs('cashier');
    const customer = await createCustomer(cashier.accessToken, { name: 'Walk-in Wali' });
    const surf = await createSurf();

    const response = await sell(cashier.accessToken, {
      items: [surfLine(surf, 1)],
      expectedTotal: 30_000,
      customerId: customer.id,
      creditAmount: 100,
      cashReceived: 29_900,
    }).expect(409);

    expect(response.body.error).toMatchObject({
      code: 'CREDIT_LIMIT_EXCEEDED',
      message: 'No credit limit set for this customer',
      details: { creditLimit: 0, balance: 0, available: 0 },
    });
    expect(await balanceOf(customer)).toBe(0);
  });

  it('refuses an inactive or unknown customer', async () => {
    const manager = await loginAs('manager');
    const customer = await createCustomer(manager.accessToken, { name: 'Gone' });
    await Customer.updateOne({ _id: customer.id }, { isActive: false });
    const surf = await createSurf();
    const base = { items: [surfLine(surf, 1)], expectedTotal: 30_000 };

    const inactive = await sell(manager.accessToken, { ...base, customerId: customer.id });
    expect(inactive.status).toBe(409);
    expect(inactive.body.error.code).toBe('CUSTOMER_INACTIVE');
    const unknown = await sell(manager.accessToken, {
      ...base,
      customerId: '0123456789abcdef01234567',
    }).expect(400);
    expect(unknown.body.error.code).toBe('CUSTOMER_NOT_FOUND');
  });

  it('reverses the credit on a void and refunds only the cash part', async () => {
    const manager = await loginAs('manager');
    const customer = await khataCustomer(manager.accessToken);
    const surf = await createSurf();
    const sale = (
      await sell(manager.accessToken, {
        items: [surfLine(surf, 1)],
        expectedTotal: 30_000,
        customerId: customer.id,
        creditAmount: 10_000,
        cashReceived: 20_000,
      })
    ).body.data.sale;

    const response = await authed('post', `/api/sales/${sale.id}/void`, manager.accessToken)
      .send({ reason: 'Mistake' })
      .expect(200);

    expect(response.body.data.sale.void.creditReversed).toBe(10_000);
    expect(await balanceOf(customer)).toBe(0);
  });

  it('takes a return off the khata first, then refunds cash', async () => {
    const manager = await loginAs('manager');
    const customer = await khataCustomer(manager.accessToken);
    const surf = await createSurf();
    const sale = (
      await sell(manager.accessToken, {
        items: [surfLine(surf, 3)],
        expectedTotal: 90_000,
        customerId: customer.id,
        creditAmount: 40_000,
        cashReceived: 50_000,
      })
    ).body.data.sale;
    const returnOne = () =>
      authed('post', `/api/sales/${sale.id}/returns`, manager.accessToken)
        .send({ items: [{ lineId: sale.items[0].id, quantity: 1, restock: true }], reason: 'Torn' })
        .expect(201);

    expect((await returnOne()).body.data.return.creditRefund).toBe(30_000);
    expect((await returnOne()).body.data.return.creditRefund).toBe(10_000);
    expect(await balanceOf(customer)).toBe(0);
  });
});

describe('khata payments', () => {
  async function owingCustomer(token, amount) {
    const customer = await createCustomer(token, { name: 'Aslam' });
    await Customer.updateOne({ _id: customer.id }, { balance: amount });
    return customer;
  }

  it('lets a cashier take a payment, once per request id', async () => {
    const cashier = await loginAs('cashier');
    const customer = await owingCustomer(cashier.accessToken, 50_000);
    const clientRequestId = crypto.randomUUID();

    const response = await pay(cashier.accessToken, customer, 20_000, clientRequestId).expect(201);
    expect(response.body.data).toEqual({
      payment: {
        id: expect.any(String),
        paymentNumber: 'KP-000001',
        customerId: customer.id,
        amount: 20_000,
        method: 'cash',
        paidAt: expect.any(String),
        note: '',
        status: 'completed',
        voidedAt: null,
        voidReason: null,
        createdBy: { id: cashier.user.id, name: 'Test cashier' },
        createdAt: expect.any(String),
      },
      customer: expect.objectContaining({ balance: 30_000 }),
    });
    await pay(cashier.accessToken, customer, 20_000, clientRequestId).expect(200);
    expect(await balanceOf(customer)).toBe(30_000);
  });

  it('accepts the customer id in upper case', async () => {
    const cashier = await loginAs('cashier');
    const customer = await owingCustomer(cashier.accessToken, 10_000);

    await pay(cashier.accessToken, { id: customer.id.toUpperCase() }, 1000).expect(201);
    expect(await balanceOf(customer)).toBe(9000);
  });

  it('rejects an overpayment', async () => {
    const cashier = await loginAs('cashier');
    const customer = await owingCustomer(cashier.accessToken, 10_000);

    const response = await pay(cashier.accessToken, customer, 10_001).expect(400);

    expect(response.body.error).toMatchObject({
      code: 'CUSTOMER_OVERPAYMENT',
      details: { balance: 10_000 },
    });
  });

  it('lets only management void a payment, once', async () => {
    const manager = await loginAs('manager');
    const cashier = await loginAs('cashier');
    const customer = await owingCustomer(manager.accessToken, 10_000);
    const payment = (await pay(cashier.accessToken, customer, 4000).expect(201)).body.data.payment;
    const voidIt = (token) =>
      authed('post', `/api/customers/${customer.id}/payments/${payment.id}/void`, token).send({
        reason: 'Wrong customer',
      });

    await voidIt(cashier.accessToken).expect(403);
    const response = await voidIt(manager.accessToken).expect(200);
    expect(response.body.data.payment.status).toBe('voided');
    expect(response.body.data.customer.balance).toBe(10_000);
    expect((await voidIt(manager.accessToken).expect(409)).body.error.code).toBe(
      'PAYMENT_ALREADY_VOIDED',
    );

    const list = await authed('get', `/api/customers/${customer.id}/payments`, cashier.accessToken);
    expect(list.body.data.payments.map((row) => row.status)).toEqual(['voided']);
  });

  it('shows the statement with a running balance', async () => {
    const manager = await loginAs('manager');
    const customer = await khataCustomer(manager.accessToken);
    const surf = await createSurf();
    const sale = (
      await sell(manager.accessToken, {
        items: [surfLine(surf, 2)],
        expectedTotal: 60_000,
        customerId: customer.id,
        creditAmount: 60_000,
        cashReceived: 0,
      })
    ).body.data.sale;
    await authed('post', `/api/sales/${sale.id}/returns`, manager.accessToken)
      .send({ items: [{ lineId: sale.items[0].id, quantity: 1, restock: true }], reason: 'Torn' })
      .expect(201);
    const payment = (await pay(manager.accessToken, customer, 10_000).expect(201)).body.data.payment;
    await authed('post', `/api/customers/${customer.id}/payments/${payment.id}/void`, manager.accessToken)
      .send({ reason: 'Mistake' })
      .expect(200);

    const response = await authed(
      'get',
      `/api/customers/${customer.id}/statement`,
      manager.accessToken,
    ).expect(200);

    const { entries, openingBalance, closingBalance } = response.body.data;
    expect(openingBalance).toBe(0);
    expect(entries.map(({ kind, debit, credit, balance }) => [kind, debit, credit, balance])).toEqual([
      ['sale', 60_000, 0, 60_000],
      ['return', 0, 30_000, 30_000],
      ['payment', 0, 10_000, 20_000],
      ['payment_void', 10_000, 0, 30_000],
    ]);
    expect(closingBalance).toBe(30_000);
    expect(await balanceOf(customer)).toBe(30_000);

    const later = await authed(
      'get',
      `/api/customers/${customer.id}/statement?dateFrom=2099-01-01&dateTo=2099-01-02`,
      manager.accessToken,
    ).expect(200);
    expect(later.body.data).toMatchObject({ openingBalance: 30_000, entries: [] });
  });
});

describe('audit log', () => {
  it('records customer changes and khata payments', async () => {
    const manager = await loginAs('manager');
    const customer = await createCustomer(manager.accessToken, { name: 'Aslam', creditLimit: 500 });
    await authed('patch', `/api/customers/${customer.id}`, manager.accessToken)
      .send({ creditLimit: 900, isActive: false })
      .expect(200);
    await Customer.updateOne({ _id: customer.id }, { balance: 100 });
    const payment = (await pay(manager.accessToken, customer, 100).expect(201)).body.data.payment;
    await authed('post', `/api/customers/${customer.id}/payments/${payment.id}/void`, manager.accessToken)
      .send({ reason: 'Mistake' })
      .expect(200);

    const entries = await AuditLog.find({ entityType: 'customer' }).sort({ _id: 1 }).lean();
    expect(entries.map(({ action, changes }) => [action, changes])).toEqual([
      ['customer.create', [
        { field: 'name', from: null, to: 'Aslam' },
        { field: 'creditLimit', from: null, to: 500 },
        { field: 'isActive', from: null, to: true },
      ]],
      ['customer.update', [
        { field: 'creditLimit', from: 500, to: 900 },
        { field: 'isActive', from: true, to: false },
      ]],
      ['customer_payment.create', [{ field: 'payment', from: null, to: 100 }]],
      ['customer_payment.void', [{ field: 'payment', from: 100, to: null }]],
    ]);
    expect(entries[0]).toMatchObject({ actorName: 'Test manager', entityLabel: 'Aslam' });
  });
});
