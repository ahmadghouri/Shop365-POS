const crypto = require('node:crypto');
const { Types } = require('mongoose');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { AccountEntry } = require('../../src/models/AccountEntry');
const { Attachment } = require('../../src/models/Attachment');
const { MoneyAccount } = require('../../src/models/MoneyAccount');
const { PurchaseOrder } = require('../../src/models/PurchaseOrder');
const { Supplier } = require('../../src/models/Supplier');
const { SupplierPayment } = require('../../src/models/SupplierPayment');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { MANAGER_PERMISSIONS, createUserAndLogin } = require('../helpers/auth');
const { createProduct, createSupplier } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const FAKE_ID = '0123456789abcdef01234567';

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

// Each test pays from a fresh cash account unless it names another.
let cash;
beforeEach(async () => {
  cash = await MoneyAccount.create({ name: 'Cash in shop', type: 'cash', balance: 1_000_000 });
});

const pay = (token, supplier, body) =>
  authed('post', `/api/suppliers/${supplier._id}/payments`, token).send({
    clientRequestId: crypto.randomUUID(),
    accountId: String(cash._id),
    ...body,
  });

const balanceOf = async (supplier) => (await Supplier.findById(supplier._id).lean()).balance;

const accountBalanceOf = async (account) => (await MoneyAccount.findById(account._id).lean()).balance;

describe('supplier access control', () => {
  it('rejects requests without a token', async () => {
    const response = await request(app).get('/api/suppliers').expect(401);
    expect(response.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('rejects cashiers on every supplier route', async () => {
    const { accessToken } = await loginAs('cashier');
    const supplier = await createSupplier({ openingBalance: 1000 });
    const base = `/api/suppliers/${supplier._id}`;

    for (const [method, path] of [
      ['get', '/api/suppliers'],
      ['post', '/api/suppliers'],
      ['get', base],
      ['patch', base],
      ['get', `${base}/statement`],
      ['get', `${base}/payments`],
      ['post', `${base}/payments`],
      ['post', `${base}/payments/${FAKE_ID}/void`],
    ]) {
      const response = await authed(method, path, accessToken).send({ name: 'X' });
      expect(response.status).toBe(403);
    }
    expect(await Supplier.countDocuments()).toBe(1);
  });
});

describe('POST /api/suppliers', () => {
  it('creates a supplier whose balance starts at the opening balance', async () => {
    const { accessToken } = await loginAs('manager');

    const response = await authed('post', '/api/suppliers', accessToken)
      .send({ name: '  Karachi Traders ', phone: '0300-1234567', openingBalance: 250_000 })
      .expect(201);

    expect(response.body.data.supplier).toEqual({
      id: expect.any(String),
      name: 'Karachi Traders',
      phone: '0300-1234567',
      address: '',
      notes: '',
      bankAccounts: [],
      isActive: true,
      openingBalance: 250_000,
      balance: 250_000,
      createdAt: expect.any(String),
    });
  });

  it('defaults the opening balance to zero', async () => {
    const { accessToken } = await loginAs('manager');

    const response = await authed('post', '/api/suppliers', accessToken)
      .send({ name: 'Rice Mill' })
      .expect(201);

    expect(response.body.data.supplier).toMatchObject({ openingBalance: 0, balance: 0 });
  });

  it('keeps an opening advance that the next delivery uses up', async () => {
    const { accessToken } = await loginAs('manager');

    const created = await authed('post', '/api/suppliers', accessToken)
      .send({ name: 'Dawood Rice', openingBalance: -30_000 })
      .expect(201);
    const { supplier } = created.body.data;
    expect(supplier).toMatchObject({ openingBalance: -30_000, balance: -30_000 });
    const advance = await authed('get', '/api/suppliers?balance=advance', accessToken).expect(200);
    expect(advance.body.data.suppliers.map((s) => s.id)).toEqual([supplier.id]);

    // Rs 460 received less the Rs 300 advance leaves Rs 160 owed.
    const oil = await createProduct({ name: 'Cooking Oil', unitType: 'piece', salePrice: 60_000 });
    const items = [{ productId: String(oil._id), quantity: 2, unitCost: 23_000 }];
    const draft = await authed('post', '/api/purchase-orders', accessToken)
      .send({ supplierId: supplier.id, items })
      .expect(201);
    const received = await authed(
      'post',
      `/api/purchase-orders/${draft.body.data.purchaseOrder.id}/receive`,
      accessToken,
    )
      .send({})
      .expect(200);
    expect(received.body.data.supplier.balance).toBe(16_000);

    const statement = await authed('get', `/api/suppliers/${supplier.id}/statement`, accessToken)
      .expect(200);
    expect(statement.body.data).toMatchObject({
      openingBalance: -30_000,
      entries: [{ kind: 'purchase', debit: 0, credit: 46_000, balance: 16_000 }],
      closingBalance: 16_000,
    });
  });

  it('validates the body', async () => {
    const { accessToken } = await loginAs('manager');

    for (const body of [
      {},
      { name: ' ' },
      { name: 'A'.repeat(121) },
      { name: 'A', openingBalance: -100_000_000_001 },
      { name: 'A', openingBalance: 100_000_000_001 },
      { name: 'A', openingBalance: 10.5 },
      { name: 'A', balance: 100 },
    ]) {
      const response = await authed('post', '/api/suppliers', accessToken).send(body);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await Supplier.countDocuments()).toBe(0);
  });

  it('keeps up to five bank accounts of the supplier', async () => {
    const { accessToken } = await loginAs('manager');
    const hbl = { bankName: ' HBL ', accountTitle: 'Karachi Traders', accountNumber: '0042-7900' };

    const created = await authed('post', '/api/suppliers', accessToken)
      .send({ name: 'Karachi Traders', bankAccounts: [hbl, { accountNumber: '0300 1234567' }] })
      .expect(201);
    const { supplier } = created.body.data;
    expect(supplier.bankAccounts).toEqual([
      { bankName: 'HBL', accountTitle: 'Karachi Traders', accountNumber: '0042-7900' },
      { bankName: '', accountTitle: '', accountNumber: '0300 1234567' },
    ]);

    const path = `/api/suppliers/${supplier.id}`;
    const updated = await authed('patch', path, accessToken)
      .send({ bankAccounts: [{ bankName: 'Meezan', accountTitle: 'Karachi Traders' }] })
      .expect(200);
    const saved = [{ bankName: 'Meezan', accountTitle: 'Karachi Traders', accountNumber: '' }];
    expect(updated.body.data.supplier.bankAccounts).toEqual(saved);
    const fetched = await authed('get', path, accessToken).expect(200);
    expect(fetched.body.data.supplier.bankAccounts).toEqual(saved);

    for (const bankAccounts of [
      Array.from({ length: 6 }, () => ({ accountNumber: '1' })),
      [{ bankName: 'HBL', accountTitle: ' ' }],
      [{ accountNumber: '1', iban: 'PK00' }],
      [{ accountNumber: '1'.repeat(41) }],
    ]) {
      const response = await authed('patch', path, accessToken).send({ bankAccounts });
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect((await Supplier.findById(supplier.id).lean()).bankAccounts).toEqual(saved);
  });
});

describe('GET /api/suppliers', () => {
  it('lists active suppliers by name by default', async () => {
    const { accessToken } = await loginAs('manager');
    await createSupplier({ name: 'Zubair Foods' });
    await createSupplier({ name: 'Ahmed Oils' });
    await createSupplier({ name: 'Closed Co', isActive: false });

    const response = await authed('get', '/api/suppliers', accessToken).expect(200);

    expect(response.body.data.suppliers.map((s) => s.name)).toEqual(['Ahmed Oils', 'Zubair Foods']);
    expect(response.body.data.pagination).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });
  });

  it('filters by status, balance and name or phone search', async () => {
    const { accessToken } = await loginAs('manager');
    await createSupplier({ name: 'Ahmed Oils', phone: '0321-5550000', openingBalance: 5000 });
    await createSupplier({ name: 'Bilal Dairy', phone: '0300-1112222' });
    await createSupplier({ name: 'Closed Co', isActive: false, openingBalance: 100 });
    await createSupplier({ name: 'Dawood Rice', balance: -300 });

    const names = async (query) => {
      const response = await authed('get', `/api/suppliers?${query}`, accessToken).expect(200);
      return response.body.data.suppliers.map((s) => s.name);
    };

    expect(await names('status=inactive')).toEqual(['Closed Co']);
    expect(await names('status=all')).toEqual(['Ahmed Oils', 'Bilal Dairy', 'Closed Co', 'Dawood Rice']);
    expect(await names('status=all&balance=unpaid')).toEqual(['Ahmed Oils', 'Closed Co']);
    expect(await names('balance=advance')).toEqual(['Dawood Rice']);
    expect(await names('balance=paid_up')).toEqual(['Bilal Dairy']);
    expect(await names('search=dairy')).toEqual(['Bilal Dairy']);
    expect(await names('search=0321')).toEqual(['Ahmed Oils']);
    expect(await names('search=.*')).toEqual([]);
  });

  it('paginates', async () => {
    const { accessToken } = await loginAs('manager');
    for (const name of ['A', 'B', 'C']) {
      await createSupplier({ name });
    }

    const response = await authed('get', '/api/suppliers?page=2&limit=2', accessToken).expect(200);

    expect(response.body.data.suppliers.map((s) => s.name)).toEqual(['C']);
    expect(response.body.data.pagination).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
  });

  it('validates the query', async () => {
    const { accessToken } = await loginAs('manager');

    for (const query of ['status=deleted', 'balance=owed', 'limit=101', 'sort=name']) {
      await authed('get', `/api/suppliers?${query}`, accessToken).expect(400);
    }
  });
});

describe('GET and PATCH /api/suppliers/:supplierId', () => {
  it('returns one supplier', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier({ name: 'Ahmed Oils' });

    const response = await authed('get', `/api/suppliers/${supplier._id}`, accessToken).expect(200);

    expect(response.body.data.supplier).toMatchObject({ id: String(supplier._id), name: 'Ahmed Oils' });
  });

  it('returns 404 for a missing supplier and 400 for an invalid id', async () => {
    const { accessToken } = await loginAs('manager');

    const missing = await authed('get', `/api/suppliers/${FAKE_ID}`, accessToken).expect(404);
    expect(missing.body.error.code).toBe('SUPPLIER_NOT_FOUND');
    await authed('get', '/api/suppliers/not-an-id', accessToken).expect(400);
    await authed('patch', `/api/suppliers/${FAKE_ID}`, accessToken).send({ name: 'X' }).expect(404);
  });

  it('updates contact details and deactivates', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier({ name: 'Ahmed Oils', openingBalance: 700 });

    const response = await authed('patch', `/api/suppliers/${supplier._id}`, accessToken)
      .send({ name: 'Ahmed Oil Mills', address: 'Jodia Bazar', notes: 'Calls on Mondays', isActive: false })
      .expect(200);

    expect(response.body.data.supplier).toMatchObject({
      name: 'Ahmed Oil Mills',
      address: 'Jodia Bazar',
      notes: 'Calls on Mondays',
      isActive: false,
      openingBalance: 700,
      balance: 700,
    });
  });

  it('never lets a client change balances', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 700 });
    const path = `/api/suppliers/${supplier._id}`;

    await authed('patch', path, accessToken).send({}).expect(400);
    await authed('patch', path, accessToken).send({ balance: 0 }).expect(400);
    await authed('patch', path, accessToken).send({ openingBalance: 0 }).expect(400);
    expect(await balanceOf(supplier)).toBe(700);
  });
});

describe('POST /api/suppliers/:supplierId/payments', () => {
  it('records a cash payment and lowers the balance', async () => {
    const { accessToken, user } = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 10_000 });

    const response = await pay(accessToken, supplier, { amount: 4000, note: ' First instalment ' })
      .expect(201);

    const { payment, supplier: updated } = response.body.data;
    expect(payment).toEqual({
      id: expect.any(String),
      paymentNumber: 'PAY-000001',
      supplierId: String(supplier._id),
      amount: 4000,
      account: { id: String(cash._id), name: 'Cash in shop', type: 'cash' },
      method: 'cash',
      paidAt: expect.any(String),
      paidTo: '',
      reference: '',
      purchaseOrder: null,
      attachments: [],
      note: 'First instalment',
      status: 'completed',
      voidedAt: null,
      voidReason: null,
      createdBy: { id: user.id, name: 'Test manager' },
      createdAt: expect.any(String),
    });
    expect(updated.balance).toBe(6000);
    expect(await balanceOf(supplier)).toBe(6000);
  });

  it('accepts a past payment date and rejects a future one', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 10_000 });

    const past = await pay(accessToken, supplier, {
      amount: 100,
      paidAt: '2026-01-10T09:30:00+05:00',
    }).expect(201);
    expect(past.body.data.payment.paidAt).toBe('2026-01-10T04:30:00.000Z');

    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await pay(accessToken, supplier, { amount: 100, paidAt: future }).expect(400);
    await pay(accessToken, supplier, { amount: 100, paidAt: '2026-01-10' }).expect(400);
    expect(await balanceOf(supplier)).toBe(9900);
  });

  it('keeps what is paid over the balance as an advance', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 5000 });

    const response = await pay(accessToken, supplier, { amount: 8000 }).expect(201);

    expect(response.body.data.supplier.balance).toBe(-3000);
    expect(await accountBalanceOf(cash)).toBe(992_000);
    // Paying with nothing owed adds to the advance; voiding a payment takes it back.
    const second = await pay(accessToken, supplier, { amount: 1000 }).expect(201);
    expect(await balanceOf(supplier)).toBe(-4000);
    const { accessToken: adminToken } = await loginAs('super_admin');
    await authed(
      'post',
      `/api/suppliers/${supplier._id}/payments/${second.body.data.payment.id}/void`,
      adminToken,
    )
      .send({ reason: 'Paid twice' })
      .expect(200);
    expect(await balanceOf(supplier)).toBe(-3000);
    expect(await accountBalanceOf(cash)).toBe(992_000);
  });

  it('validates the body and the supplier', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 5000 });

    for (const body of [
      { amount: 0 },
      { amount: -5 },
      { amount: 1.5 },
      { amount: 100, method: 'card' },
      { amount: 100, paidTo: 'A'.repeat(201) },
      { amount: 100, reference: 'A'.repeat(101) },
      { amount: 100, purchaseOrderId: 'not-an-id' },
      { amount: 100, attachmentIds: ['not-an-id'] },
    ]) {
      await pay(accessToken, supplier, body).expect(400);
    }
    await authed('post', `/api/suppliers/${supplier._id}/payments`, accessToken)
      .send({ amount: 100, clientRequestId: 'not-a-uuid' })
      .expect(400);

    const missing = await pay(accessToken, { _id: FAKE_ID }, { amount: 100 }).expect(404);
    expect(missing.body.error.code).toBe('SUPPLIER_NOT_FOUND');
  });

  it('replays the same request id without paying twice', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 10_000 });
    const body = { clientRequestId: crypto.randomUUID(), amount: 3000 };

    const first = await pay(accessToken, supplier, body).expect(201);
    const replay = await pay(accessToken, supplier, body).expect(200);

    expect(replay.body.data.payment.id).toBe(first.body.data.payment.id);
    expect(replay.body.data.supplier.balance).toBe(7000);
    expect(await SupplierPayment.countDocuments()).toBe(1);
  });

  it('pays once when the same request arrives twice at the same time', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 10_000 });
    const body = { clientRequestId: crypto.randomUUID(), amount: 3000 };

    const responses = await Promise.all([pay(accessToken, supplier, body), pay(accessToken, supplier, body)]);

    expect(responses.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(await balanceOf(supplier)).toBe(7000);
    expect(await SupplierPayment.countDocuments()).toBe(1);
  });

  it('rejects a request id reused by another user or for another supplier', async () => {
    const manager = await loginAs('manager');
    const otherManager = await loginAs('manager', 'other.manager@example.com');
    const supplier = await createSupplier({ openingBalance: 10_000 });
    const other = await createSupplier({ openingBalance: 10_000 });
    const body = { clientRequestId: crypto.randomUUID(), amount: 3000 };
    await pay(manager.accessToken, supplier, body).expect(201);

    const otherUser = await pay(otherManager.accessToken, supplier, body).expect(409);
    expect(otherUser.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const otherSupplier = await pay(manager.accessToken, other, body).expect(409);
    expect(otherSupplier.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await balanceOf(other)).toBe(10_000);
  });

  it('counts each of two concurrent payments exactly once', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 5000 });

    const responses = await Promise.all([
      pay(accessToken, supplier, { amount: 3000 }),
      pay(accessToken, supplier, { amount: 3000 }),
    ]);

    expect(responses.map((r) => r.status)).toEqual([201, 201]);
    expect(await balanceOf(supplier)).toBe(-1000);
    expect(await accountBalanceOf(cash)).toBe(994_000);
  });
});

describe('supplier payment accounts and details', () => {
  const insertOrder = (supplier, user, overrides) =>
    PurchaseOrder.create({
      supplier: supplier._id,
      supplierName: supplier.name,
      status: 'received',
      items: [
        {
          product: FAKE_ID,
          productName: 'Cooking Oil',
          unitType: 'piece',
          quantity: 1,
          unitCost: 5000,
          location: 'warehouse',
        },
      ],
      orderTotal: 5000,
      createdBy: user.id,
      ...overrides,
    });

  it('takes the payment out of its account with who was paid, the order and photos', async () => {
    const { accessToken, user } = await loginAs('manager');
    const supplier = await createSupplier({ name: 'Ahmed Oils', openingBalance: 10_000 });
    const bank = await MoneyAccount.create({ name: 'Meezan Bank', type: 'bank', balance: 50_000 });
    const order = await insertOrder(supplier, user, { poNumber: 'PO-000007' });
    const photo = await Attachment.create({
      fileName: 'slip.webp',
      contentType: 'image/webp',
      size: 100,
      uploadedBy: user.id,
    });

    const response = await pay(accessToken, supplier, {
      accountId: String(bank._id),
      amount: 4000,
      paidAt: '2026-01-10T09:30:00+05:00',
      paidTo: ' HBL 0042-7900 ',
      reference: ' TXN-123 ',
      purchaseOrderId: String(order._id),
      attachmentIds: [String(photo._id)],
    }).expect(201);

    const { payment } = response.body.data;
    expect(payment).toMatchObject({
      account: { id: String(bank._id), name: 'Meezan Bank', type: 'bank' },
      method: 'bank',
      paidAt: '2026-01-10T04:30:00.000Z',
      paidTo: 'HBL 0042-7900',
      reference: 'TXN-123',
      purchaseOrder: { id: String(order._id), poNumber: 'PO-000007' },
      attachments: [{ id: String(photo._id), contentType: 'image/webp' }],
    });
    const listed = await authed('get', `/api/suppliers/${supplier._id}/payments`, accessToken)
      .expect(200);
    expect(listed.body.data.payments).toEqual([payment]);

    expect(await accountBalanceOf(bank)).toBe(46_000);
    expect(await accountBalanceOf(cash)).toBe(1_000_000);
    expect(await AccountEntry.find().lean()).toEqual([
      expect.objectContaining({
        account: bank._id,
        type: 'supplier_payment',
        amount: -4000,
        balanceAfter: 46_000,
        occurredAt: new Date('2026-01-10T04:30:00.000Z'),
        ref: { kind: 'supplier_payment', id: supplier._id, label: 'PAY-000001 (Ahmed Oils)' },
      }),
    ]);
    const linked = await Attachment.findById(photo._id).lean();
    expect(linked.owner).toEqual({ kind: 'supplier_payment', id: expect.anything() });
    expect(String(linked.owner.id)).toBe(payment.id);
  });

  it('refuses an order of another supplier, a cancelled or a missing one', async () => {
    const { accessToken, user } = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 10_000 });
    const other = await createSupplier();
    const otherOrder = await insertOrder(other, user, { poNumber: 'PO-000001' });
    const cancelled = await insertOrder(supplier, user, { poNumber: 'PO-000002', status: 'cancelled' });

    for (const order of [otherOrder, cancelled, { _id: FAKE_ID }]) {
      const response = await pay(accessToken, supplier, {
        amount: 100,
        purchaseOrderId: String(order._id),
      }).expect(400);
      expect(response.body.error.code).toBe('PURCHASE_ORDER_INVALID');
    }
    expect(await balanceOf(supplier)).toBe(10_000);
    expect(await accountBalanceOf(cash)).toBe(1_000_000);
    expect(await SupplierPayment.countDocuments()).toBe(0);
    expect(await AccountEntry.countDocuments()).toBe(0);
  });

  it('needs an active account to pay from', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 10_000 });
    const closed = await MoneyAccount.create({ name: 'Old wallet', type: 'wallet', isActive: false });

    const missing = await pay(accessToken, supplier, { amount: 100, accountId: undefined })
      .expect(400);
    expect(missing.body.error.code).toBe('VALIDATION_ERROR');
    const unknown = await pay(accessToken, supplier, { amount: 100, accountId: FAKE_ID }).expect(404);
    expect(unknown.body.error.code).toBe('ACCOUNT_NOT_FOUND');
    const inactive = await pay(accessToken, supplier, {
      amount: 100,
      accountId: String(closed._id),
    }).expect(400);
    expect(inactive.body.error.code).toBe('ACCOUNT_INACTIVE');

    expect(await balanceOf(supplier)).toBe(10_000);
    expect(await SupplierPayment.countDocuments()).toBe(0);
    expect(await AccountEntry.countDocuments()).toBe(0);
  });

  it("rolls back when a photo is not the user's own upload", async () => {
    const { accessToken } = await loginAs('manager');
    const other = await loginAs('super_admin');
    const supplier = await createSupplier({ openingBalance: 10_000 });
    const photo = await Attachment.create({
      fileName: 'slip.webp',
      contentType: 'image/webp',
      size: 100,
      uploadedBy: other.user.id,
    });

    const response = await pay(accessToken, supplier, {
      amount: 100,
      attachmentIds: [String(photo._id)],
    }).expect(400);

    expect(response.body.error.code).toBe('ATTACHMENT_INVALID');
    expect(await balanceOf(supplier)).toBe(10_000);
    expect(await accountBalanceOf(cash)).toBe(1_000_000);
    expect(await SupplierPayment.countDocuments()).toBe(0);
  });
});

describe('GET /api/suppliers/:supplierId/payments', () => {
  it('lists payments newest first with pagination', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 10_000 });
    const other = await createSupplier({ openingBalance: 10_000 });
    await pay(accessToken, supplier, { amount: 100, paidAt: '2026-01-01T10:00:00Z' }).expect(201);
    await pay(accessToken, supplier, { amount: 200, paidAt: '2026-03-01T10:00:00Z' }).expect(201);
    await pay(accessToken, supplier, { amount: 300, paidAt: '2026-02-01T10:00:00Z' }).expect(201);
    await pay(accessToken, other, { amount: 400 }).expect(201);

    const response = await authed('get', `/api/suppliers/${supplier._id}/payments?limit=2`, accessToken)
      .expect(200);

    expect(response.body.data.payments.map((p) => p.amount)).toEqual([200, 300]);
    expect(response.body.data.payments[0].createdBy.name).toBe('Test manager');
    expect(response.body.data.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
  });

  it('returns 404 for a missing supplier', async () => {
    const { accessToken } = await loginAs('manager');

    await authed('get', `/api/suppliers/${FAKE_ID}/payments`, accessToken).expect(404);
  });
});

describe('POST /api/suppliers/:supplierId/payments/:paymentId/void', () => {
  // Voiding is off for managers until the owner turns it on.
  async function loginVoidingManager() {
    const manager = await loginAs('manager');
    await User.updateOne({ _id: manager.user.id }, { grantedPermissions: ['voidSupplierPayments'] });
    return manager;
  }

  async function createPaidSupplier() {
    const manager = await loginVoidingManager();
    const supplier = await createSupplier({ openingBalance: 10_000 });
    const response = await pay(manager.accessToken, supplier, { amount: 4000 }).expect(201);
    const voidPath = `/api/suppliers/${supplier._id}/payments/${response.body.data.payment.id}/void`;
    return { manager, supplier, voidPath };
  }

  it('refuses a manager until the owner turns on voidSupplierPayments', async () => {
    const { supplier, voidPath } = await createPaidSupplier();
    const admin = await loginAs('super_admin');
    const manager = await loginAs('manager', 'other.manager@example.com');
    const voidAsManager = () =>
      authed('post', voidPath, manager.accessToken).send({ reason: 'Entered twice' });

    const denied = await voidAsManager().expect(403);
    expect(denied.body.error.code).toBe('PERMISSION_DENIED');
    expect(await balanceOf(supplier)).toBe(6000);

    await authed('put', `/api/admin/users/${manager.user.id}/permissions`, admin.accessToken)
      .send({ permissions: { ...MANAGER_PERMISSIONS, voidSupplierPayments: true } })
      .expect(200);
    await voidAsManager().expect(200);
    expect(await balanceOf(supplier)).toBe(10_000);
  });

  it('lets a cashier who pays suppliers void only with voidSupplierPayments on', async () => {
    const { supplier, voidPath } = await createPaidSupplier();
    const cashier = await loginAs('cashier');
    const grant = (keys) => User.updateOne({ _id: cashier.user.id }, { grantedPermissions: keys });
    const voidAsCashier = () =>
      authed('post', voidPath, cashier.accessToken).send({ reason: 'Entered twice' });

    await grant(['supplierPayments']);
    await voidAsCashier().expect(403);
    await grant(['supplierPayments', 'voidSupplierPayments']);
    await voidAsCashier().expect(200);
    expect(await balanceOf(supplier)).toBe(10_000);
  });

  it('lets a manager given the switch void a payment and restores the balance', async () => {
    const { manager, supplier, voidPath } = await createPaidSupplier();

    const response = await authed('post', voidPath, manager.accessToken)
      .send({ reason: 'Entered twice' })
      .expect(200);

    expect(response.body.data.payment).toMatchObject({
      status: 'voided',
      voidedAt: expect.any(String),
      voidReason: 'Entered twice',
    });
    expect(response.body.data.supplier.balance).toBe(10_000);
    expect(await balanceOf(supplier)).toBe(10_000);
  });

  it('puts the money back in its account with a reversal entry', async () => {
    const { manager, supplier, voidPath } = await createPaidSupplier();
    expect(await accountBalanceOf(cash)).toBe(996_000);

    await authed('post', voidPath, manager.accessToken).send({ reason: 'Entered twice' }).expect(200);

    expect(await accountBalanceOf(cash)).toBe(1_000_000);
    const entries = await AccountEntry.find().sort({ createdAt: 1, _id: 1 }).lean();
    const ref = { kind: 'supplier_payment', id: supplier._id, label: `PAY-000001 (${supplier.name})` };
    expect(entries).toEqual([
      expect.objectContaining({ type: 'supplier_payment', amount: -4000, ref }),
      expect.objectContaining({
        account: cash._id,
        type: 'reversal',
        amount: 4000,
        balanceAfter: 1_000_000,
        note: 'Entered twice',
        ref,
      }),
    ]);
  });

  it('shows and voids a payment made before money accounts without touching an account', async () => {
    const { accessToken, user } = await loginVoidingManager();
    const supplier = await createSupplier({ openingBalance: 10_000, balance: 6000 });
    const { insertedId } = await SupplierPayment.collection.insertOne({
      paymentNumber: 'PAY-000001',
      supplier: supplier._id,
      amount: 4000,
      method: 'cash',
      paidAt: new Date('2026-01-10T04:30:00.000Z'),
      note: '',
      status: 'completed',
      createdBy: new Types.ObjectId(user.id),
    });

    const listed = await authed('get', `/api/suppliers/${supplier._id}/payments`, accessToken)
      .expect(200);
    expect(listed.body.data.payments[0]).toMatchObject({
      account: null,
      method: 'cash',
      paidTo: '',
      reference: '',
      purchaseOrder: null,
      attachments: [],
    });

    await authed('post', `/api/suppliers/${supplier._id}/payments/${insertedId}/void`, accessToken)
      .send({ reason: 'Old entry' })
      .expect(200);

    expect(await balanceOf(supplier)).toBe(10_000);
    expect(await AccountEntry.countDocuments()).toBe(0);
  });

  it('lets a super_admin void a payment', async () => {
    const { supplier, voidPath } = await createPaidSupplier();
    const admin = await loginAs('super_admin');

    await authed('post', voidPath, admin.accessToken).send({ reason: 'Entered twice' }).expect(200);

    expect(await balanceOf(supplier)).toBe(10_000);
  });

  it('voids a payment only once', async () => {
    const { manager, supplier, voidPath } = await createPaidSupplier();

    const responses = await Promise.all([
      authed('post', voidPath, manager.accessToken).send({ reason: 'Twice' }),
      authed('post', voidPath, manager.accessToken).send({ reason: 'Twice' }),
    ]);

    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(responses.find((r) => r.status === 409).body.error.code).toBe('PAYMENT_ALREADY_VOIDED');
    expect(await balanceOf(supplier)).toBe(10_000);
  });

  it('needs a reason and a payment of this supplier', async () => {
    const { manager, supplier, voidPath } = await createPaidSupplier();
    const other = await createSupplier();
    const paymentId = voidPath.split('/')[5];

    await authed('post', voidPath, manager.accessToken).send({ reason: ' ' }).expect(400);
    const wrongSupplier = await authed(
      'post',
      `/api/suppliers/${other._id}/payments/${paymentId}/void`,
      manager.accessToken,
    )
      .send({ reason: 'Wrong' })
      .expect(404);
    expect(wrongSupplier.body.error.code).toBe('PAYMENT_NOT_FOUND');
    expect(await balanceOf(supplier)).toBe(6000);
    expect(await balanceOf(other)).toBe(0);
  });
});

describe('GET /api/supplier-payments', () => {
  const list = (token, query = '') => authed('get', `/api/supplier-payments${query}`, token);

  it("lists every supplier's payments newest first, by supplier, account and days", async () => {
    const { accessToken, user } = await loginAs('manager');
    const ahmed = await createSupplier({ name: 'Ahmed Oils', openingBalance: 10_000 });
    const rice = await createSupplier({ name: 'Rice Mill', openingBalance: 10_000 });
    const bank = await MoneyAccount.create({ name: 'Meezan Bank', type: 'bank' });
    const fromBank = { accountId: String(bank._id) };
    await pay(accessToken, ahmed, { amount: 100, paidAt: '2026-01-05T10:00:00+05:00' }).expect(201);
    await pay(accessToken, rice, {
      ...fromBank,
      amount: 200,
      // 5 Jan in UTC, but already 6 Jan in Karachi.
      paidAt: '2026-01-06T02:00:00+05:00',
      paidTo: 'Rashid',
    }).expect(201);
    await pay(accessToken, ahmed, { ...fromBank, amount: 300, paidAt: '2026-01-07T10:00:00+05:00' })
      .expect(201);

    const all = await list(accessToken).expect(200);
    expect(all.body.data.payments.map((payment) => payment.amount)).toEqual([300, 200, 100]);
    expect(all.body.data.payments[1]).toMatchObject({
      paymentNumber: 'PAY-000002',
      supplier: { id: String(rice._id), name: 'Rice Mill' },
      account: { id: String(bank._id), name: 'Meezan Bank', type: 'bank' },
      method: 'bank',
      amount: 200,
      paidAt: '2026-01-05T21:00:00.000Z',
      paidTo: 'Rashid',
      reference: '',
      purchaseOrder: null,
      attachments: [],
      status: 'completed',
      createdBy: { id: user.id, name: 'Test manager' },
    });
    expect(all.body.data.pagination).toEqual({ page: 1, limit: 20, total: 3, totalPages: 1 });

    const amounts = async (query) =>
      (await list(accessToken, query).expect(200)).body.data.payments.map((payment) => payment.amount);
    expect(await amounts(`?supplierId=${ahmed._id}`)).toEqual([300, 100]);
    expect(await amounts(`?accountId=${bank._id}`)).toEqual([300, 200]);
    expect(await amounts('?dateFrom=2026-01-06&dateTo=2026-01-06')).toEqual([200]);
    expect(await amounts(`?supplierId=${ahmed._id}&accountId=${bank._id}&dateFrom=2026-01-01`))
      .toEqual([300]);
    expect(await amounts('?page=2&limit=2')).toEqual([100]);
  });

  it('opens to cashiers who pay suppliers or keep the accounts, and to no other cashier', async () => {
    const cashier = await loginAs('cashier');

    await request(app).get('/api/supplier-payments').expect(401);
    const denied = await list(cashier.accessToken).expect(403);
    expect(denied.body.error.code).toBe('PERMISSION_DENIED');
    for (const key of ['supplierPayments', 'accounts']) {
      await User.updateOne({ _id: cashier.user.id }, { grantedPermissions: [key] });
      await list(cashier.accessToken).expect(200);
    }
  });

  it('validates the query', async () => {
    const { accessToken } = await loginAs('manager');

    for (const query of [
      '?supplierId=x',
      '?accountId=x',
      '?dateFrom=2026-02-01&dateTo=2026-01-01',
      '?status=voided',
    ]) {
      await list(accessToken, query).expect(400);
    }
  });
});

describe('GET /api/suppliers/:supplierId/statement', () => {
  const at = (iso) => new Date(iso);

  /** Opening 10,000; PO 50,000; payment 20,000; payment 5,000 later voided; PO 7,000. */
  async function createHistory(user) {
    const supplier = await createSupplier({ name: 'Ahmed Oils', openingBalance: 10_000, balance: 47_000 });
    const order = (poNumber, receivedAt, receivedTotal) => ({
      poNumber,
      supplier: supplier._id,
      supplierName: supplier.name,
      status: 'received',
      items: [
        {
          product: FAKE_ID,
          productName: 'Cooking Oil',
          unitType: 'piece',
          quantity: 1,
          unitCost: receivedTotal,
          location: 'warehouse',
          receivedQuantity: 1,
          receivedUnitCost: receivedTotal,
        },
      ],
      orderTotal: receivedTotal,
      receivedTotal,
      receivedAt: at(receivedAt),
      createdBy: user.id,
    });
    await PurchaseOrder.create([
      order('PO-000001', '2026-01-05T09:00:00+05:00', 50_000),
      order('PO-000002', '2026-02-02T12:00:00+05:00', 7000),
    ]);
    await SupplierPayment.create([
      {
        paymentNumber: 'PAY-000001',
        supplier: supplier._id,
        amount: 20_000,
        // 5 Jan in UTC, but already 6 Jan in Karachi.
        paidAt: at('2026-01-06T02:00:00+05:00'),
        createdBy: user.id,
      },
      {
        paymentNumber: 'PAY-000002',
        supplier: supplier._id,
        amount: 5000,
        paidAt: at('2026-02-01T10:00:00+05:00'),
        status: 'voided',
        voidedAt: at('2026-02-03T10:00:00+05:00'),
        voidReason: 'Bounced',
        createdBy: user.id,
      },
    ]);
    return supplier;
  }

  const statement = (token, supplier, query) =>
    authed('get', `/api/suppliers/${supplier._id}/statement?${query}`, token);

  it('lists purchases, payments and voids with running balances', async () => {
    const { accessToken, user } = await loginAs('manager');
    const supplier = await createHistory(user);

    const response = await statement(accessToken, supplier, 'dateFrom=2026-01-01&dateTo=2026-02-28')
      .expect(200);

    const { data } = response.body;
    expect(data.supplier).toMatchObject({ id: String(supplier._id), balance: 47_000 });
    expect(data.openingBalance).toBe(10_000);
    expect(data.entries).toEqual([
      {
        date: '2026-01-05T04:00:00.000Z',
        kind: 'purchase',
        reference: 'PO-000001',
        debit: 0,
        credit: 50_000,
        balance: 60_000,
      },
      {
        date: '2026-01-05T21:00:00.000Z',
        kind: 'payment',
        reference: 'PAY-000001',
        debit: 20_000,
        credit: 0,
        balance: 40_000,
      },
      {
        date: '2026-02-01T05:00:00.000Z',
        kind: 'payment',
        reference: 'PAY-000002',
        debit: 5000,
        credit: 0,
        balance: 35_000,
      },
      {
        date: '2026-02-02T07:00:00.000Z',
        kind: 'purchase',
        reference: 'PO-000002',
        debit: 0,
        credit: 7000,
        balance: 42_000,
      },
      {
        date: '2026-02-03T05:00:00.000Z',
        kind: 'payment_void',
        reference: 'PAY-000002',
        debit: 0,
        credit: 5000,
        balance: 47_000,
      },
    ]);
    expect(data.closingBalance).toBe(47_000);
  });

  it('folds earlier entries into the opening balance using shop-timezone days', async () => {
    const { accessToken, user } = await loginAs('manager');
    const supplier = await createHistory(user);

    const response = await statement(accessToken, supplier, 'dateFrom=2026-01-06&dateTo=2026-02-02')
      .expect(200);

    const { data } = response.body;
    expect(data.openingBalance).toBe(60_000);
    expect(data.entries.map((entry) => [entry.reference, entry.balance])).toEqual([
      ['PAY-000001', 40_000],
      ['PAY-000002', 35_000],
      ['PO-000002', 42_000],
    ]);
    expect(data.closingBalance).toBe(42_000);
  });

  it('validates the dates and the supplier', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();

    await statement(accessToken, supplier, 'dateFrom=2026-02-01&dateTo=2026-01-01').expect(400);
    await statement(accessToken, supplier, 'dateFrom=01-02-2026').expect(400);
    await statement(accessToken, supplier, 'from=2026-01-01').expect(400);
    await statement(accessToken, { _id: FAKE_ID }, '').expect(404);
  });
});
