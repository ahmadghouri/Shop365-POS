const crypto = require('node:crypto');
const { Types } = require('mongoose');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { AccountEntry } = require('../../src/models/AccountEntry');
const { AuditLog } = require('../../src/models/AuditLog');
const { CashCount } = require('../../src/models/CashCount');
const { Customer } = require('../../src/models/Customer');
const { DrawerEntry } = require('../../src/models/DrawerEntry');
const { MoneyAccount } = require('../../src/models/MoneyAccount');
const { Settings, SETTINGS_KEY } = require('../../src/models/Settings');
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

const TWO_DAYS_AGO = () => new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

const sell = (token, body) =>
  authed('post', '/api/sales', token)
    .send({ clientRequestId: crypto.randomUUID(), ...body })
    .expect(201)
    .then((response) => response.body.data.sale);

const takeKhata = (token, customer, amount) =>
  authed('post', `/api/customers/${customer._id}/payments`, token)
    .send({ clientRequestId: crypto.randomUUID(), amount })
    .expect(201)
    .then((response) => response.body.data.payment);

const count = (token, body) =>
  authed('post', '/api/cash-counts', token).send({ clientRequestId: crypto.randomUUID(), ...body });

const approve = (token, id) => authed('post', `/api/cash-counts/${id}/approve`, token).send({});

const reject = (token, id, body = {}) =>
  authed('post', `/api/cash-counts/${id}/reject`, token).send(body);

const today = (token) =>
  authed('get', '/api/cash-counts/today', token)
    .expect(200)
    .then((response) => response.body.data);

/**
 * The cashier sells Rs 300 and Rs 600 in cash and Rs 300 by JazzCash, a manager refunds Rs 300
 * of the cash bill, and the cashier takes Rs 150 of khata in cash plus Rs 90 that a manager
 * voids. The manager's own khata is in their drawer, not the cashier's: Rs 750 is expected.
 */
async function seedPeriod() {
  const cashier = await loginAs('cashier');
  const manager = await loginAs('manager');
  const surf = await createProduct({
    unitType: 'piece',
    salePrice: 30_000,
    stock: { warehouse: 0, shop: 50 },
  });
  const line = (quantity) => ({ productId: String(surf._id), quantity });
  const cash = (quantity) => ({
    items: [line(quantity)],
    cashReceived: 30_000 * quantity,
    expectedTotal: 30_000 * quantity,
  });

  await sell(cashier.accessToken, cash(1));
  const big = await sell(cashier.accessToken, cash(2));
  await sell(cashier.accessToken, { items: [line(1)], expectedTotal: 30_000, paymentMethod: 'jazzcash' });
  await authed('post', `/api/sales/${big.id}/returns`, manager.accessToken)
    .send({ items: [{ lineId: big.items[0].id, quantity: 1, restock: true }], reason: 'Return' })
    .expect(201);

  const customer = await Customer.create({ name: 'Bilal', creditLimit: 0, balance: 100_000 });
  await takeKhata(cashier.accessToken, customer, 15_000);
  const voided = await takeKhata(cashier.accessToken, customer, 9_000);
  await authed('post', `/api/customers/${customer._id}/payments/${voided.id}/void`, manager.accessToken)
    .send({ reason: 'Entered twice' })
    .expect(200);
  await takeKhata(manager.accessToken, customer, 7_000);
  return { cashier, manager };
}

// 1 × Rs 500 + 2 × Rs 100 + 1 × Rs 50 + Rs 20 in coins = Rs 770.
const RS_770 = { notes: { 500: 1, 100: 2, 50: 1 }, coins: 2_000 };

describe('cash counts', () => {
  it('closes the open period against the cash it should hold and keeps the float back', async () => {
    const { cashier } = await seedPeriod();

    expect(await today(cashier.accessToken)).toEqual({
      period: { since: null },
      expected: {
        openingFloat: 0,
        cashSales: 90_000,
        cashRefunds: 30_000,
        khataPayments: 15_000,
        total: 75_000,
      },
      salesMoney: [
        { method: 'cash', takings: 75_000, account: null },
        { method: 'jazzcash', takings: 30_000, account: null },
        { method: 'easypaisa', takings: 0, account: null },
        { method: 'bank', takings: 0, account: null },
        { method: 'card', takings: 0, account: null },
      ],
      pending: null,
      cashCounts: [],
    });

    const body = { clientRequestId: crypto.randomUUID(), ...RS_770, retained: 20_000, note: 'Evening' };
    const created = await authed('post', '/api/cash-counts', cashier.accessToken)
      .send(body)
      .expect(201);
    const { cashCount } = created.body.data;
    expect(cashCount).toEqual({
      id: expect.any(String),
      cashier: { id: cashier.user.id, name: 'Test cashier' },
      period: { since: null, until: expect.any(String) },
      notes: [
        { value: 5000, count: 0 },
        { value: 1000, count: 0 },
        { value: 500, count: 1 },
        { value: 100, count: 2 },
        { value: 50, count: 1 },
        { value: 20, count: 0 },
        { value: 10, count: 0 },
      ],
      coins: 2_000,
      counted: 77_000,
      expected: {
        openingFloat: 0,
        cashSales: 90_000,
        cashRefunds: 30_000,
        khataPayments: 15_000,
        total: 75_000,
      },
      difference: 2_000,
      shortage: 0,
      excess: 2_000,
      retained: 20_000,
      handedOver: 57_000,
      note: 'Evening',
      status: 'pending',
      takings: { cash: 75_000, jazzcash: 30_000, easypaisa: 0, bank: 0, card: 0 },
      review: null,
      postings: [],
      createdAt: expect.any(String),
    });
    expect(cashCount.period.until).toBe(cashCount.createdAt);
    expect(await AccountEntry.countDocuments()).toBe(0);

    const replay = await authed('post', '/api/cash-counts', cashier.accessToken)
      .send(body)
      .expect(200);
    expect(replay.body.data.cashCount.id).toBe(cashCount.id);
    // The next period starts after the waiting count, with the kept float.
    expect(await today(cashier.accessToken)).toMatchObject({
      period: { since: cashCount.createdAt },
      expected: { openingFloat: 20_000, cashSales: 0, total: 20_000 },
      pending: cashCount,
      cashCounts: [cashCount],
    });
  });

  it('records a short drawer as a shortage', async () => {
    const { cashier } = await seedPeriod();

    const response = await count(cashier.accessToken, { notes: { 500: 1 } }).expect(201);

    expect(response.body.data.cashCount).toMatchObject({
      counted: 50_000,
      difference: -25_000,
      shortage: 25_000,
      excess: 0,
      handedOver: 50_000,
    });
  });

  it('lets one count per cashier wait, and keeps back no more than was counted', async () => {
    const { cashier } = await seedPeriod();

    const tooMuch = await count(cashier.accessToken, { ...RS_770, retained: 77_100 }).expect(400);
    expect(tooMuch.body.error.details).toEqual([
      { field: 'retained', message: 'Keep back no more than you counted' },
    ]);
    await count(cashier.accessToken, RS_770).expect(201);
    const second = await count(cashier.accessToken, RS_770).expect(409);
    expect(second.body.error.code).toBe('CASH_COUNT_PENDING');
    expect(await CashCount.countDocuments()).toBe(1);
  });

  it('lists the counts of chosen days for management and cashiers with reports', async () => {
    const { cashier, manager } = await seedPeriod();
    const other = await loginAs('cashier', 'other.cashier@example.com');
    const own = (await count(cashier.accessToken, { notes: { 1000: 1 } }).expect(201)).body.data;
    const others = (await count(other.accessToken, { notes: { 10: 3 } }).expect(201)).body.data;

    const all = await authed('get', '/api/cash-counts', manager.accessToken).expect(200);
    expect(all.body.data.cashCounts).toEqual([others.cashCount, own.cashCount]);
    expect(all.body.data.pagination).toMatchObject({ total: 2 });
    const lastYear = await authed(
      'get',
      '/api/cash-counts?dateFrom=2025-01-01&dateTo=2025-01-31',
      manager.accessToken,
    ).expect(200);
    expect(lastYear.body.data.cashCounts).toEqual([]);

    await authed('get', '/api/cash-counts', cashier.accessToken).expect(403);
    await User.updateOne({ _id: cashier.user.id }, { grantedPermissions: ['reports'] });
    await authed('get', '/api/cash-counts', cashier.accessToken).expect(200);
    // Management approves counts, so it always sees them.
    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['reports'] });
    await authed('get', '/api/cash-counts', manager.accessToken).expect(200);
  });

  it.each([
    ['an unknown note', { notes: { 25: 1 } }],
    ['a negative count', { notes: { 100: -1 } }],
    ['a part of a note', { notes: { 100: 1.5 } }],
    ['negative coins', { notes: {}, coins: -100 }],
    ['negative kept cash', { notes: {}, retained: -100 }],
    ['no notes at all', {}],
  ])('rejects %s', async (_label, body) => {
    const { accessToken } = await loginAs('cashier');

    const response = await count(accessToken, body).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('reviewing a cash count', () => {
  /** Cash goes to "Cash in shop" and JazzCash to the wallet; other methods have no account. */
  async function chooseAccounts() {
    const drawer = await MoneyAccount.create({ name: 'Cash in shop', type: 'cash' });
    const wallet = await MoneyAccount.create({ name: 'JazzCash', type: 'wallet', balance: 100_000 });
    await Settings.updateOne(
      { key: SETTINGS_KEY },
      { $set: { 'salesAccounts.cash': drawer._id, 'salesAccounts.jazzcash': wallet._id } },
      { upsert: true },
    );
    return { drawer, wallet };
  }

  const balanceOf = async (account) => (await MoneyAccount.findById(account._id).lean()).balance;

  it('sends the handed-over cash and the JazzCash takings once approved', async () => {
    const { cashier, manager } = await seedPeriod();
    const { drawer, wallet } = await chooseAccounts();
    const counted = (await count(cashier.accessToken, { ...RS_770, retained: 20_000 }).expect(201))
      .body.data.cashCount;

    const approved = await approve(manager.accessToken, counted.id).expect(200);

    expect(approved.body.data.cashCount).toMatchObject({
      status: 'approved',
      review: { by: { id: manager.user.id, name: 'Test manager' }, at: expect.any(String), note: '' },
      postings: [
        { method: 'cash', account: { id: String(drawer._id), name: 'Cash in shop' }, amount: 57_000 },
        { method: 'jazzcash', account: { id: String(wallet._id), name: 'JazzCash' }, amount: 30_000 },
      ],
    });
    expect(await balanceOf(drawer)).toBe(57_000);
    expect(await balanceOf(wallet)).toBe(130_000);
    const entry = await AccountEntry.findOne({ account: drawer._id }).lean();
    expect(entry).toMatchObject({
      type: 'sales',
      amount: 57_000,
      note: 'Cash handed over',
      ref: { kind: 'cash_count', label: 'Cash count by Test cashier' },
    });
    expect(String(entry.ref.id)).toBe(counted.id);
    expect(await AuditLog.countDocuments({ action: 'cash_count.approve' })).toBe(1);
    const again = await approve(manager.accessToken, counted.id).expect(409);
    expect(again.body.error.code).toBe('CASH_COUNT_NOT_PENDING');
  });

  it('refuses to approve while money of the period has no account', async () => {
    const { cashier, manager } = await seedPeriod();
    const counted = (await count(cashier.accessToken, RS_770).expect(201)).body.data.cashCount;

    const refused = await approve(manager.accessToken, counted.id).expect(409);

    expect(refused.body.error).toMatchObject({
      code: 'SALES_ACCOUNT_MISSING',
      message: 'Choose a finance account for Cash and JazzCash in Settings under Sales money first.',
      details: [{ method: 'cash' }, { method: 'jazzcash' }],
    });
    expect(await AccountEntry.countDocuments()).toBe(0);
    await chooseAccounts();
    await approve(manager.accessToken, counted.id).expect(200);
  });

  it('rejects a count without moving money and gives its period back', async () => {
    const { cashier, manager } = await seedPeriod();
    const { drawer } = await chooseAccounts();
    const wrong = (await count(cashier.accessToken, { notes: { 500: 1 } }).expect(201)).body.data;

    const rejected = await reject(manager.accessToken, wrong.cashCount.id, { note: 'Count again' })
      .expect(200);

    expect(rejected.body.data.cashCount).toMatchObject({
      status: 'rejected',
      review: { by: { id: manager.user.id, name: 'Test manager' }, note: 'Count again' },
      postings: [],
    });
    expect(await DrawerEntry.countDocuments({ cashCount: { $ne: null } })).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'cash_count.reject' })).toBe(1);
    await approve(manager.accessToken, wrong.cashCount.id).expect(409);
    await reject(manager.accessToken, wrong.cashCount.id).expect(409);
    const right = (await count(cashier.accessToken, RS_770).expect(201)).body.data.cashCount;
    expect(right.expected.total).toBe(75_000);
    await approve(manager.accessToken, right.id).expect(200);
    expect(await balanceOf(drawer)).toBe(77_000);
  });

  it('refuses a count whose period another count closed first', async () => {
    const { cashier, manager } = await seedPeriod();
    await chooseAccounts();
    const waiting = (await count(cashier.accessToken, RS_770).expect(201)).body.data.cashCount;
    // A count saved before periods existed closes the period behind the waiting one's back.
    await CashCount.collection.insertOne({
      cashier: new Types.ObjectId(cashier.user.id),
      cashierName: 'Test cashier',
      notes: [],
      coins: 0,
      counted: 0,
      expectedSales: 0,
      expectedKhata: 0,
      expected: 0,
      difference: 0,
      clientRequestId: crypto.randomUUID(),
      createdAt: new Date(),
    });

    const response = await approve(manager.accessToken, waiting.id).expect(409);

    expect(response.body.error.code).toBe('CASH_COUNT_OUTDATED');
    expect(await AccountEntry.countDocuments()).toBe(0);
    await reject(manager.accessToken, waiting.id).expect(200);
  });

  it('lists waiting counts of every day and lets only management review them', async () => {
    const { cashier, manager } = await seedPeriod();
    await chooseAccounts();
    const other = await loginAs('cashier', 'other.cashier@example.com');
    const yesterday = (await count(other.accessToken, { notes: { 10: 1 } }).expect(201)).body.data
      .cashCount;
    await CashCount.collection.updateOne(
      { _id: new Types.ObjectId(yesterday.id) },
      { $set: { createdAt: TWO_DAYS_AGO() } },
    );
    const todays = (await count(cashier.accessToken, RS_770).expect(201)).body.data.cashCount;

    const waiting = await authed('get', '/api/cash-counts?status=pending', manager.accessToken)
      .expect(200);
    expect(waiting.body.data.cashCounts.map(({ id }) => id)).toEqual([todays.id, yesterday.id]);
    const ofToday = await authed('get', '/api/cash-counts', manager.accessToken).expect(200);
    expect(ofToday.body.data.cashCounts.map(({ id }) => id)).toEqual([todays.id]);

    await User.updateOne({ _id: cashier.user.id }, { grantedPermissions: ['reports'] });
    await approve(cashier.accessToken, todays.id).expect(403);
    await reject(cashier.accessToken, todays.id).expect(403);
    await approve(manager.accessToken, new Types.ObjectId()).expect(404);
    await approve(manager.accessToken, 'not-an-id').expect(400);

    const admin = await loginAs('super_admin', 'owner@example.com');
    await approve(admin.accessToken, todays.id).expect(200);
    const approvedOnes = await authed('get', '/api/cash-counts?status=approved', manager.accessToken)
      .expect(200);
    expect(approvedOnes.body.data.cashCounts.map(({ id }) => id)).toEqual([todays.id]);
  });

  it('lets managers and the owner count their own drawer; a manager never reviews their own', async () => {
    const { manager } = await seedPeriod();
    await chooseAccounts();
    const other = await loginAs('manager', 'other.manager@example.com');
    const owner = await loginAs('super_admin', 'owner@example.com');
    // The Rs 70 of khata the manager took is in their own drawer.
    expect((await today(manager.accessToken)).expected).toMatchObject({ khataPayments: 7_000, total: 7_000 });

    const own = (await count(manager.accessToken, { notes: { 50: 1, 20: 1 } }).expect(201)).body.data
      .cashCount;
    expect(own).toMatchObject({ cashier: { id: manager.user.id }, counted: 7_000, difference: 0 });
    for (const review of [approve, reject]) {
      const refused = await review(manager.accessToken, own.id).expect(403);
      expect(refused.body.error.code).toBe('CANNOT_REVIEW_OWN_COUNT');
    }
    await approve(other.accessToken, own.id).expect(200);

    const owners = (await count(owner.accessToken, { notes: { 10: 1 } }).expect(201)).body.data
      .cashCount;
    await approve(owner.accessToken, owners.id).expect(200);
  });
});
