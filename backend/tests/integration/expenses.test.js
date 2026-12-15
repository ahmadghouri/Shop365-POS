const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { AccountEntry } = require('../../src/models/AccountEntry');
const { Attachment } = require('../../src/models/Attachment');
const { AuditLog } = require('../../src/models/AuditLog');
const { Expense } = require('../../src/models/Expense');
const { MoneyAccount } = require('../../src/models/MoneyAccount');
const { Stock } = require('../../src/models/Stock');
const { StockMovement } = require('../../src/models/StockMovement');
const { User } = require('../../src/models/User');
const settingsService = require('../../src/services/settings.service');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const FAKE_ID = '0123456789abcdef01234567';
// 10:00 on 10 and 20 November 2026 in Karachi.
const NOV_10 = '2026-11-10T05:00:00.000Z';
const NOV_20 = '2026-11-20T05:00:00.000Z';

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

/** A cashier whose only management permissions are `permissions`. */
async function loginCashierWith(permissions) {
  const cashier = await loginAs('cashier');
  await User.updateOne({ _id: cashier.user.id }, { grantedPermissions: permissions });
  return cashier;
}

const createExpense = (token, body) =>
  authed('post', '/api/expenses', token).send({
    clientRequestId: crypto.randomUUID(),
    category: 'Office',
    paidTo: 'Office',
    ...body,
  });

const listExpenses = (token, query = '') => authed('get', `/api/expenses${query}`, token);

const voidExpense = (token, expenseId, reason = 'Entered twice') =>
  authed('post', `/api/expenses/${expenseId}/void`, token).send({ reason });

let accountSequence = 0;

function insertAccount(overrides = {}) {
  accountSequence += 1;
  return MoneyAccount.create({ name: `Account ${accountSequence}`, type: 'cash', ...overrides });
}

const balanceOf = async (accountId) => (await MoneyAccount.findById(accountId).lean()).balance;

async function stockOf(productId, location) {
  return (await Stock.findOne({ product: productId, location }).lean()).quantity;
}

/** Daal at Rs 400/kg average cost, 5 kg in the shop and 10 kg in the warehouse. */
const createDaal = (overrides = {}) =>
  createProduct({ avgCost: 40_000, stock: { shop: 5000, warehouse: 10_000 }, ...overrides });

describe('expense access', () => {
  it('rejects requests without a token', async () => {
    const response = await request(app).get('/api/expenses').expect(401);
    expect(response.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('rejects a cashier without accounts on every route', async () => {
    const { accessToken } = await loginCashierWith(['supplierPayments', 'reports']);

    for (const [method, path] of [
      ['get', '/api/expenses'],
      ['post', '/api/expenses'],
      ['get', `/api/expenses/${FAKE_ID}`],
      ['post', `/api/expenses/${FAKE_ID}/void`],
    ]) {
      const response = await authed(method, path, accessToken).send({ reason: 'x' });
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('PERMISSION_DENIED');
    }
  });

  it('lets a cashier given accounts add and list expenses, but not void them', async () => {
    const { accessToken } = await loginCashierWith(['accounts']);
    const till = await insertAccount();

    const created = await createExpense(accessToken, { amount: 500, accountId: till._id })
      .expect(201);
    await listExpenses(accessToken).expect(200);
    await authed('get', `/api/expenses/${created.body.data.expense.id}`, accessToken).expect(200);
    const response = await voidExpense(accessToken, created.body.data.expense.id).expect(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('lets a manager whose accounts permission is off list, but not add', async () => {
    const manager = await loginAs('manager');
    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['accounts'] });

    await listExpenses(manager.accessToken).expect(200);
    const response = await createExpense(manager.accessToken, { amount: 500, accountId: FAKE_ID })
      .expect(403);
    expect(response.body.error.code).toBe('PERMISSION_DENIED');
  });
});

describe('POST /api/expenses', () => {
  it('pays money from an account with an expense ledger entry', async () => {
    const manager = await loginAs('manager');
    const till = await insertAccount({ name: 'Cash in shop', balance: 100_000 });

    const response = await createExpense(manager.accessToken, {
      category: 'office',
      paidTo: '  Ali (cleaner) ',
      amount: 30_000,
      accountId: till._id,
      paidAt: NOV_10,
      reference: 'Slip 12',
      note: 'November wage',
    }).expect(201);

    const { expense } = response.body.data;
    expect(expense).toEqual({
      id: expect.any(String),
      expenseNumber: 'EXP-000001',
      category: 'Office',
      paidTo: 'Ali (cleaner)',
      amount: 30_000,
      account: { id: String(till._id), name: 'Cash in shop', type: 'cash' },
      paidAt: NOV_10,
      reference: 'Slip 12',
      note: 'November wage',
      items: [],
      itemsCost: 0,
      attachments: [],
      status: 'completed',
      voidedAt: null,
      voidReason: null,
      createdBy: { id: manager.user.id, name: 'Test manager' },
      createdAt: expect.any(String),
    });
    expect(await balanceOf(till._id)).toBe(70_000);
    const entries = await AccountEntry.find({ account: till._id }).lean();
    expect(entries).toEqual([
      expect.objectContaining({
        type: 'expense',
        amount: -30_000,
        balanceAfter: 70_000,
        occurredAt: new Date(NOV_10),
        note: 'Paid to Ali (cleaner)',
        ref: { kind: 'expense', id: expect.anything(), label: 'EXP-000001 (Office)' },
      }),
    ]);
    expect(String(entries[0].ref.id)).toBe(expense.id);
    expect(await StockMovement.countDocuments()).toBe(0);
    const audit = await AuditLog.findOne({ action: 'expense.create' }).lean();
    expect(audit).toMatchObject({ entityType: 'expense', entityLabel: 'EXP-000001 (Office)' });
  });

  it('gives products from stock with an expense movement and their cost', async () => {
    const { accessToken } = await loginAs('manager');
    const daal = await createDaal();

    const response = await createExpense(accessToken, {
      items: [
        { productId: String(daal._id), location: 'shop', quantity: 500 },
        { productId: String(daal._id), location: 'warehouse', quantity: 1500 },
      ],
    }).expect(201);

    const { expense } = response.body.data;
    expect(expense).toMatchObject({ amount: 0, account: null, itemsCost: 80_000 });
    expect(expense.items).toEqual([
      {
        productId: String(daal._id),
        productName: 'Daal Mash',
        unitType: 'weight',
        location: 'shop',
        quantity: 500,
        unitCost: 40_000,
        cost: 20_000,
      },
      expect.objectContaining({ location: 'warehouse', quantity: 1500, cost: 60_000 }),
    ]);
    expect(await stockOf(daal._id, 'shop')).toBe(4500);
    expect(await stockOf(daal._id, 'warehouse')).toBe(8500);
    const movements = await StockMovement.find().sort({ location: 1 }).lean();
    expect(movements).toEqual([
      expect.objectContaining({ location: 'shop', type: 'expense', quantity: -500, balanceAfter: 4500 }),
      expect.objectContaining({ location: 'warehouse', type: 'expense', quantity: -1500 }),
    ]);
    expect(movements.map((movement) => movement.ref)).toEqual([
      { kind: 'expense', id: expect.anything() },
      { kind: 'expense', id: expect.anything() },
    ]);
    expect(String(movements[0].ref.id)).toBe(expense.id);
    expect(await AccountEntry.countDocuments()).toBe(0);
  });

  it('records money and products together, with photos', async () => {
    const manager = await loginAs('manager');
    const till = await insertAccount({ balance: 5000 });
    const daal = await createDaal();
    const photo = await Attachment.create({
      fileName: 'slip.webp',
      contentType: 'image/webp',
      size: 100,
      uploadedBy: manager.user.id,
    });

    const response = await createExpense(manager.accessToken, {
      category: 'Staff',
      paidTo: 'Bilal',
      amount: 20_000,
      accountId: till._id,
      items: [{ productId: String(daal._id), location: 'shop', quantity: 1000 }],
      attachmentIds: [String(photo._id)],
    }).expect(201);

    const { expense } = response.body.data;
    expect(expense).toMatchObject({ amount: 20_000, itemsCost: 40_000 });
    expect(expense.attachments).toEqual([{ id: String(photo._id), contentType: 'image/webp' }]);
    // Balances may go below zero.
    expect(await balanceOf(till._id)).toBe(-15_000);
    expect(await stockOf(daal._id, 'shop')).toBe(4000);
    const linked = await Attachment.findById(photo._id).lean();
    expect(linked.owner.kind).toBe('expense');
    expect(String(linked.owner.id)).toBe(expense.id);
  });

  it('replays the same request id once, with 200', async () => {
    const { accessToken } = await loginAs('manager');
    const till = await insertAccount();
    const body = { clientRequestId: crypto.randomUUID(), amount: 1000, accountId: till._id };

    const first = await createExpense(accessToken, body).expect(201);
    const second = await createExpense(accessToken, body).expect(200);

    expect(second.body.data.expense).toEqual(first.body.data.expense);
    expect(await Expense.countDocuments()).toBe(1);
    expect(await balanceOf(till._id)).toBe(-1000);
  });

  it('refuses a category that is not in the settings', async () => {
    const { accessToken } = await loginAs('manager');
    const till = await insertAccount();
    const admin = await loginAs('super_admin');
    await settingsService.updateSettings({ expenseCategories: ['Rent'] }, admin.user.id);

    const response = await createExpense(accessToken, { amount: 1000, accountId: till._id })
      .expect(400);

    expect(response.body.error).toMatchObject({
      code: 'EXPENSE_CATEGORY_INVALID',
      details: [{ field: 'category', message: 'Choose a category from the list' }],
    });
    expect(await Expense.countDocuments()).toBe(0);
    expect(await balanceOf(till._id)).toBe(0);
  });

  it.each([
    ['no amount and no items', {}, 'amount'],
    ['an amount without an account', { amount: 1000 }, 'accountId'],
    ['a missing paid to', { amount: 1000, accountId: FAKE_ID, paidTo: ' ' }, 'paidTo'],
    ['a negative amount', { amount: -5, accountId: FAKE_ID }, 'amount'],
    ['a time in the future', { amount: 1, accountId: FAKE_ID, paidAt: '2999-01-01T00:00:00Z' }, 'paidAt'],
    [
      'a zero quantity',
      { items: [{ productId: FAKE_ID, location: 'shop', quantity: 0 }] },
      'items.0.quantity',
    ],
    [
      'an unknown location',
      { items: [{ productId: FAKE_ID, location: 'office', quantity: 1 }] },
      'items.0.location',
    ],
  ])('rejects %s', async (_label, body, field) => {
    const { accessToken } = await loginAs('manager');

    const response = await createExpense(accessToken, body).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
  });

  it('rejects short stock with 409 and writes nothing', async () => {
    const { accessToken } = await loginAs('manager');
    const till = await insertAccount();
    const daal = await createDaal();

    const response = await createExpense(accessToken, {
      amount: 1000,
      accountId: till._id,
      items: [{ productId: String(daal._id), location: 'shop', quantity: 6000 }],
    }).expect(409);

    expect(response.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(response.body.error.details).toEqual([
      expect.objectContaining({ location: 'shop', requested: 6000, available: 5000 }),
    ]);
    expect(await Expense.countDocuments()).toBe(0);
    expect(await AccountEntry.countDocuments()).toBe(0);
    expect(await StockMovement.countDocuments()).toBe(0);
    expect(await balanceOf(till._id)).toBe(0);
    expect(await stockOf(daal._id, 'shop')).toBe(5000);

    // The number was not used up.
    const next = await createExpense(accessToken, { amount: 1000, accountId: till._id }).expect(201);
    expect(next.body.data.expense.expenseNumber).toBe('EXP-000001');
  });

  it('refuses a shop-only product from the warehouse, and unknown products', async () => {
    const { accessToken } = await loginAs('manager');
    const chicken = await createDaal({ name: 'Chicken', shopOnly: true });

    const shopOnly = await createExpense(accessToken, {
      items: [{ productId: String(chicken._id), location: 'warehouse', quantity: 100 }],
    }).expect(400);
    expect(shopOnly.body.error).toMatchObject({
      code: 'SHOP_ONLY_PRODUCT',
      details: [{ productId: String(chicken._id), productName: 'Chicken' }],
    });

    const unknown = await createExpense(accessToken, {
      items: [{ productId: FAKE_ID, location: 'shop', quantity: 100 }],
    }).expect(400);
    expect(unknown.body.error.code).toBe('PRODUCT_NOT_FOUND');
    expect(await stockOf(chicken._id, 'warehouse')).toBe(10_000);
  });

  it('refuses an inactive account', async () => {
    const { accessToken } = await loginAs('manager');
    const closed = await insertAccount({ isActive: false });

    const response = await createExpense(accessToken, { amount: 1000, accountId: closed._id })
      .expect(400);

    expect(response.body.error.code).toBe('ACCOUNT_INACTIVE');
    expect(await Expense.countDocuments()).toBe(0);
  });

  it("rolls back when a photo is not the user's own upload", async () => {
    const { accessToken } = await loginAs('manager');
    const other = await loginAs('super_admin');
    const till = await insertAccount();
    const photo = await Attachment.create({
      fileName: 'slip.webp',
      contentType: 'image/webp',
      size: 100,
      uploadedBy: other.user.id,
    });

    const response = await createExpense(accessToken, {
      amount: 1000,
      accountId: till._id,
      attachmentIds: [String(photo._id)],
    }).expect(400);

    expect(response.body.error.code).toBe('ATTACHMENT_INVALID');
    expect(await balanceOf(till._id)).toBe(0);
    expect(await Expense.countDocuments()).toBe(0);
  });
});

describe('GET /api/expenses', () => {
  /** Three expenses: Office from the till (10 Nov), Staff from the bank (20 Nov), Office goods. */
  async function seedExpenses(token) {
    const [till, bank] = await Promise.all([insertAccount(), insertAccount({ type: 'bank' })]);
    const daal = await createDaal();
    const office = await createExpense(token, {
      paidTo: 'Office',
      amount: 10_000,
      accountId: till._id,
      paidAt: NOV_10,
    }).expect(201);
    const staff = await createExpense(token, {
      category: 'Staff',
      paidTo: 'Bilal',
      amount: 50_000,
      accountId: bank._id,
      paidAt: NOV_20,
    }).expect(201);
    const goods = await createExpense(token, {
      paidTo: 'Office kitchen',
      paidAt: NOV_20,
      items: [{ productId: String(daal._id), location: 'shop', quantity: 500 }],
    }).expect(201);
    return {
      till,
      bank,
      office: office.body.data.expense,
      staff: staff.body.data.expense,
      goods: goods.body.data.expense,
    };
  }

  const numbers = (response) => response.body.data.expenses.map((expense) => expense.expenseNumber);

  it('lists newest first with totals and pagination', async () => {
    const { accessToken } = await loginAs('manager');
    await seedExpenses(accessToken);

    const response = await listExpenses(accessToken).expect(200);

    expect(numbers(response)).toEqual(['EXP-000003', 'EXP-000002', 'EXP-000001']);
    expect(response.body.data.totals).toEqual({ amount: 60_000, itemsCost: 20_000 });
    expect(response.body.data.pagination).toEqual({ page: 1, limit: 20, total: 3, totalPages: 1 });
  });

  it('filters by shop-timezone dates, category, account, status and search', async () => {
    const admin = await loginAs('super_admin');
    const { till, bank, staff } = await seedExpenses(admin.accessToken);
    await voidExpense(admin.accessToken, staff.id).expect(200);

    const byDate = await listExpenses(admin.accessToken, '?dateFrom=2026-11-10&dateTo=2026-11-10');
    expect(numbers(byDate)).toEqual(['EXP-000001']);
    expect(byDate.body.data.totals).toEqual({ amount: 10_000, itemsCost: 0 });

    const byCategory = await listExpenses(admin.accessToken, '?category=Office');
    expect(numbers(byCategory)).toEqual(['EXP-000003', 'EXP-000001']);

    const byAccount = await listExpenses(admin.accessToken, `?accountId=${till._id}`);
    expect(numbers(byAccount)).toEqual(['EXP-000001']);

    // Voided expenses are listed but never counted in the totals.
    const byBank = await listExpenses(admin.accessToken, `?accountId=${bank._id}`);
    expect(numbers(byBank)).toEqual(['EXP-000002']);
    expect(byBank.body.data.totals).toEqual({ amount: 0, itemsCost: 0 });
    const voided = await listExpenses(admin.accessToken, '?status=voided');
    expect(numbers(voided)).toEqual(['EXP-000002']);
    const completed = await listExpenses(admin.accessToken, '?status=completed');
    expect(numbers(completed)).toEqual(['EXP-000003', 'EXP-000001']);
    expect(completed.body.data.totals).toEqual({ amount: 10_000, itemsCost: 20_000 });

    const byNumber = await listExpenses(admin.accessToken, '?search=exp-000003');
    expect(numbers(byNumber)).toEqual(['EXP-000003']);
    const byPaidTo = await listExpenses(admin.accessToken, '?search=office');
    expect(numbers(byPaidTo)).toEqual(['EXP-000003', 'EXP-000001']);
  });

  it('rejects bad filters', async () => {
    const { accessToken } = await loginAs('manager');

    for (const query of ['?dateFrom=2026-11-20&dateTo=2026-11-10', '?status=open', '?accountId=1']) {
      const response = await listExpenses(accessToken, query).expect(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('hides costs without the reports permission', async () => {
    const manager = await loginAs('manager');
    const { goods } = await seedExpenses(manager.accessToken);
    const cashier = await loginCashierWith(['accounts']);

    const list = await listExpenses(cashier.accessToken).expect(200);
    expect(list.body.data.totals).toEqual({ amount: 60_000 });
    const listed = list.body.data.expenses.find((expense) => expense.id === goods.id);
    expect(listed).not.toHaveProperty('itemsCost');
    expect(listed.items[0]).not.toHaveProperty('unitCost');
    expect(listed.items[0]).not.toHaveProperty('cost');

    const detail = await authed('get', `/api/expenses/${goods.id}`, cashier.accessToken).expect(200);
    expect(detail.body.data.expense).not.toHaveProperty('itemsCost');
    expect(detail.body.data.expense.items[0]).toEqual({
      productId: expect.any(String),
      productName: 'Daal Mash',
      unitType: 'weight',
      location: 'shop',
      quantity: 500,
    });
  });
});

describe('GET /api/expenses/:expenseId', () => {
  it('returns one expense, 404 for an unknown one and 400 for a bad id', async () => {
    const { accessToken } = await loginAs('manager');
    const till = await insertAccount();
    const created = await createExpense(accessToken, { amount: 1000, accountId: till._id });

    const response = await authed('get', `/api/expenses/${created.body.data.expense.id}`, accessToken)
      .expect(200);
    expect(response.body.data.expense).toEqual(created.body.data.expense);

    const missing = await authed('get', `/api/expenses/${FAKE_ID}`, accessToken).expect(404);
    expect(missing.body.error.code).toBe('EXPENSE_NOT_FOUND');
    await authed('get', '/api/expenses/not-an-id', accessToken).expect(400);
  });
});

describe('POST /api/expenses/:expenseId/void', () => {
  it('puts the items back and reverses the money', async () => {
    const admin = await loginAs('super_admin');
    const till = await insertAccount({ balance: 100_000 });
    const daal = await createDaal();
    const created = await createExpense(admin.accessToken, {
      amount: 30_000,
      accountId: till._id,
      items: [{ productId: String(daal._id), location: 'warehouse', quantity: 2000 }],
    }).expect(201);
    const { id } = created.body.data.expense;

    const response = await voidExpense(admin.accessToken, id, ' Wrong person ').expect(200);

    expect(response.body.data.expense).toMatchObject({
      id,
      status: 'voided',
      voidReason: 'Wrong person',
      voidedAt: expect.any(String),
    });
    expect(await balanceOf(till._id)).toBe(100_000);
    expect(await stockOf(daal._id, 'warehouse')).toBe(10_000);
    const restock = await StockMovement.findOne({ type: 'expense_void' }).lean();
    expect(restock).toMatchObject({ location: 'warehouse', quantity: 2000, balanceAfter: 10_000 });
    expect(String(restock.ref.id)).toBe(id);

    const entries = await AccountEntry.find({ account: till._id }).sort({ createdAt: 1 }).lean();
    expect(entries).toEqual([
      expect.objectContaining({
        type: 'expense',
        amount: -30_000,
        status: 'voided',
        voidReason: 'Wrong person',
      }),
      expect.objectContaining({
        type: 'reversal',
        amount: 30_000,
        balanceAfter: 100_000,
        note: 'Wrong person',
        ref: { kind: 'expense', id: expect.anything(), label: 'EXP-000001 (Office)' },
      }),
    ]);
    const audit = await AuditLog.findOne({ action: 'expense.void' }).lean();
    expect(audit.entityLabel).toBe('EXP-000001 (Office)');
  });

  it('voids an items-only expense without touching any account', async () => {
    const admin = await loginAs('super_admin');
    const daal = await createDaal();
    const created = await createExpense(admin.accessToken, {
      items: [{ productId: String(daal._id), location: 'shop', quantity: 500 }],
    }).expect(201);

    await voidExpense(admin.accessToken, created.body.data.expense.id).expect(200);

    expect(await stockOf(daal._id, 'shop')).toBe(5000);
    expect(await AccountEntry.countDocuments()).toBe(0);
  });

  it('refuses a manager, a second void, an unknown expense and a missing reason', async () => {
    const admin = await loginAs('super_admin');
    const manager = await loginAs('manager');
    const till = await insertAccount();
    const created = await createExpense(admin.accessToken, { amount: 1000, accountId: till._id });
    const { id } = created.body.data.expense;

    const forbidden = await voidExpense(manager.accessToken, id).expect(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');
    await voidExpense(admin.accessToken, id, ' ').expect(400);
    await voidExpense(admin.accessToken, id).expect(200);
    const again = await voidExpense(admin.accessToken, id).expect(409);
    expect(again.body.error.code).toBe('EXPENSE_ALREADY_VOIDED');
    const missing = await voidExpense(admin.accessToken, FAKE_ID).expect(404);
    expect(missing.body.error.code).toBe('EXPENSE_NOT_FOUND');
    expect(await balanceOf(till._id)).toBe(0);
  });
});
