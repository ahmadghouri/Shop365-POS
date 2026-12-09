const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { Expense } = require('../../src/models/Expense');
const { MoneyAccount } = require('../../src/models/MoneyAccount');
const { Supplier } = require('../../src/models/Supplier');
const { SupplierPayment } = require('../../src/models/SupplierPayment');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createSupplier } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

// 10:00 on 10 and 20 November 2026 in Karachi.
const NOV_10 = new Date('2026-11-10T05:00:00.000Z');
const NOV_20 = new Date('2026-11-20T05:00:00.000Z');
const NOVEMBER = 'dateFrom=2026-11-01&dateTo=2026-11-15';

const authed = (path, token) => request(app).get(path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

let sequence = 0;

function insertExpense(userId, fields) {
  sequence += 1;
  return Expense.create({
    expenseNumber: `EXP-${String(sequence).padStart(6, '0')}`,
    paidTo: 'Office',
    createdBy: userId,
    clientRequestId: crypto.randomUUID(),
    ...fields,
  });
}

function insertPayment(userId, supplier, fields) {
  sequence += 1;
  return SupplierPayment.create({
    paymentNumber: `PAY-${String(sequence).padStart(6, '0')}`,
    supplier: supplier._id,
    createdBy: userId,
    ...fields,
  });
}

describe('GET /api/finance/summary', () => {
  it('adds up accounts, supplier balances on both sides, and payments and expenses in the range', async () => {
    const manager = await loginAs('manager');
    const userId = manager.user.id;
    await MoneyAccount.create([
      { name: 'Cash in shop', type: 'cash', balance: 500_000 },
      { name: 'Meezan Bank', type: 'bank', balance: -100_000 },
      { name: 'Old wallet', type: 'wallet', balance: 900_000, isActive: false },
    ]);
    const hamza = await createSupplier({ name: 'Hamza Traders', openingBalance: 300_000 });
    await createSupplier({ name: 'Al-Rehman', openingBalance: 700_000 });
    await createSupplier({ name: 'Bismillah Oil', balance: -50_000 });
    await createSupplier({ name: 'Settled', openingBalance: 0 });
    await insertPayment(userId, hamza, { amount: 40_000, paidAt: NOV_10 });
    await insertPayment(userId, hamza, { amount: 99_000, paidAt: NOV_20 });
    await insertPayment(userId, hamza, { amount: 10_000, paidAt: NOV_10, status: 'voided' });
    await insertExpense(userId, { category: 'Office', amount: 20_000, paidAt: NOV_10 });
    await insertExpense(userId, { category: 'Staff', amount: 50_000, paidAt: NOV_10 });
    await insertExpense(userId, { category: 'Office', amount: 5_000, paidAt: NOV_10 });
    await insertExpense(userId, { category: 'Rent', amount: 80_000, paidAt: NOV_20 });
    await insertExpense(userId, {
      category: 'Office',
      amount: 7_000,
      paidAt: NOV_10,
      status: 'voided',
    });

    const response = await authed(
      `/api/finance/summary?${NOVEMBER}`,
      manager.accessToken,
    ).expect(200);

    const supplierRow = async (name) => {
      const { _id, balance } = await Supplier.findOne({ name }).lean();
      return { id: String(_id), name, balance };
    };
    expect(response.body.data.summary).toEqual({
      accounts: { total: 400_000, count: 2 },
      suppliers: {
        unpaid: 1_000_000,
        unpaidCount: 2,
        advance: 50_000,
        advanceCount: 1,
        unpaidSuppliers: [await supplierRow('Al-Rehman'), await supplierRow('Hamza Traders')],
        advanceSuppliers: [await supplierRow('Bismillah Oil')],
      },
      supplierPayments: { amount: 40_000, count: 1 },
      expenses: {
        amount: 75_000,
        count: 3,
        byCategory: [
          { category: 'Staff', amount: 50_000, count: 1 },
          { category: 'Office', amount: 25_000, count: 2 },
        ],
      },
    });
  });

  it('returns zeros for an empty shop', async () => {
    const admin = await loginAs('super_admin');

    const response = await authed('/api/finance/summary', admin.accessToken).expect(200);

    expect(response.body.data.summary).toEqual({
      accounts: { total: 0, count: 0 },
      suppliers: {
        unpaid: 0,
        unpaidCount: 0,
        advance: 0,
        advanceCount: 0,
        unpaidSuppliers: [],
        advanceSuppliers: [],
      },
      supplierPayments: { amount: 0, count: 0 },
      expenses: { amount: 0, count: 0, byCategory: [] },
    });
  });

  it('needs the accounts permission and rejects a reversed date range', async () => {
    await request(app).get('/api/finance/summary').expect(401);
    const cashier = await loginAs('cashier');
    const denied = await authed('/api/finance/summary', cashier.accessToken).expect(403);
    expect(denied.body.error.code).toBe('PERMISSION_DENIED');

    await User.updateOne({ _id: cashier.user.id }, { grantedPermissions: ['accounts'] });
    await authed('/api/finance/summary', cashier.accessToken).expect(200);
    await authed(
      '/api/finance/summary?dateFrom=2026-11-15&dateTo=2026-11-01',
      cashier.accessToken,
    ).expect(400);
  });
});
