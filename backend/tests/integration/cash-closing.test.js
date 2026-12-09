const crypto = require('node:crypto');
const { Types } = require('mongoose');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { zonedDayRange } = require('../../src/lib/dates');
const { AccountEntry } = require('../../src/models/AccountEntry');
const { AuditLog } = require('../../src/models/AuditLog');
const { CashCount } = require('../../src/models/CashCount');
const { Customer } = require('../../src/models/Customer');
const { DrawerEntry } = require('../../src/models/DrawerEntry');
const { MoneyAccount } = require('../../src/models/MoneyAccount');
const { Sale } = require('../../src/models/Sale');
const { Settings, SETTINGS_KEY } = require('../../src/models/Settings');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

// Rs 100 a piece.
const PRICE = 10_000;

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

const closeDrawer = (token, body) =>
  count(token, body)
    .expect(201)
    .then((response) => response.body.data.cashCount);

const approve = (token, id) => authed('post', `/api/cash-counts/${id}/approve`, token).send({});

const reject = (token, id, body = {}) =>
  authed('post', `/api/cash-counts/${id}/reject`, token).send(body);

const today = (token) =>
  authed('get', '/api/cash-counts/today', token)
    .expect(200)
    .then((response) => response.body.data);

/** Rs 100 notes plus coins adding up to `paisa`. */
const cashOf = (paisa) => ({ notes: { 100: Math.floor(paisa / 10_000) }, coins: paisa % 10_000 });

/** A cashier, a manager, and bills of `quantity` × Rs 100 paid in cash or by JazzCash. */
async function setup() {
  const cashier = await loginAs('cashier');
  const manager = await loginAs('manager');
  const soap = await createProduct({
    unitType: 'piece',
    salePrice: PRICE,
    stock: { warehouse: 0, shop: 1_000 },
  });
  const items = (quantity) => [{ productId: String(soap._id), quantity }];
  const cashSale = (token, quantity) =>
    sell(token, {
      items: items(quantity),
      cashReceived: PRICE * quantity,
      expectedTotal: PRICE * quantity,
    });
  const jazzcashSale = (token, quantity) =>
    sell(token, { items: items(quantity), expectedTotal: PRICE * quantity, paymentMethod: 'jazzcash' });
  return { cashier, manager, cashSale, jazzcashSale };
}

/** Sends `method`'s sales money to a new account (Settings > Sales money). */
async function chooseAccount(method) {
  const account = await MoneyAccount.create({
    name: `${method} sales`,
    type: method === 'cash' ? 'cash' : 'wallet',
  });
  await Settings.updateOne(
    { key: SETTINGS_KEY },
    { $set: { [`salesAccounts.${method}`]: account._id } },
    { upsert: true },
  );
  return account;
}

const balanceOf = async (account) => (await MoneyAccount.findById(account._id).lean()).balance;

const amountsPostedTo = async (account) =>
  (await AccountEntry.find({ account: account._id }).sort({ createdAt: 1, _id: 1 }).lean()).map(
    (entry) => entry.amount,
  );

const sum = (values) => values.reduce((total, value) => total + value, 0);

describe('closing the drawer in counting periods', () => {
  it('closes several periods in one day, each with only its own sales', async () => {
    const { cashier, manager, cashSale } = await setup();
    const drawer = await chooseAccount('cash');
    await cashSale(cashier.accessToken, 2);
    await cashSale(cashier.accessToken, 3);

    const first = await closeDrawer(cashier.accessToken, cashOf(50_000));
    expect(first).toMatchObject({
      period: { since: null },
      expected: { openingFloat: 0, cashSales: 50_000, cashRefunds: 0, khataPayments: 0, total: 50_000 },
      difference: 0,
      handedOver: 50_000,
    });
    await approve(manager.accessToken, first.id).expect(200);

    await cashSale(cashier.accessToken, 4);
    expect(await today(cashier.accessToken)).toMatchObject({
      period: { since: first.createdAt },
      expected: { openingFloat: 0, cashSales: 40_000, cashRefunds: 0, khataPayments: 0, total: 40_000 },
      pending: null,
    });
    const second = await closeDrawer(cashier.accessToken, cashOf(40_000));
    expect(second).toMatchObject({
      period: { since: first.createdAt },
      expected: { cashSales: 40_000, total: 40_000 },
      takings: { cash: 40_000 },
      difference: 0,
      handedOver: 40_000,
    });
    const approved = (await approve(manager.accessToken, second.id).expect(200)).body.data.cashCount;

    expect(approved.postings).toEqual([
      { method: 'cash', account: { id: String(drawer._id), name: drawer.name }, amount: 40_000 },
    ]);
    expect(await amountsPostedTo(drawer)).toEqual([50_000, 40_000]);
    expect(await balanceOf(drawer)).toBe(first.handedOver + second.handedOver);
  });

  it('keeps the period open after a rejected count, so the next count takes all its sales', async () => {
    const { cashier, manager, cashSale } = await setup();
    const drawer = await chooseAccount('cash');
    await cashSale(cashier.accessToken, 2);
    const wrong = await closeDrawer(cashier.accessToken, cashOf(15_000));

    await reject(manager.accessToken, wrong.id, { note: 'Count again' }).expect(200);

    expect(await DrawerEntry.countDocuments({ cashCount: null })).toBe(1);
    expect(await today(cashier.accessToken)).toMatchObject({
      period: { since: null },
      expected: { cashSales: 20_000, total: 20_000 },
      pending: null,
    });
    await cashSale(cashier.accessToken, 1);
    const right = await closeDrawer(cashier.accessToken, cashOf(30_000));
    expect(right).toMatchObject({
      period: { since: null },
      expected: { openingFloat: 0, cashSales: 30_000, total: 30_000 },
      takings: { cash: 30_000 },
      difference: 0,
    });
    await approve(manager.accessToken, right.id).expect(200);
    expect(await amountsPostedTo(drawer)).toEqual([30_000]);
    expect(await balanceOf(drawer)).toBe(30_000);
    expect(await CashCount.findById(wrong.id).lean()).toMatchObject({
      status: 'rejected',
      expected: 20_000,
      postings: [],
    });
  });

  it('records a short drawer and sends only the cash handed over, never the cash expected', async () => {
    const { cashier, manager, cashSale } = await setup();
    const drawer = await chooseAccount('cash');
    await cashSale(cashier.accessToken, 5);

    const short = await closeDrawer(cashier.accessToken, cashOf(45_000));

    expect(short).toMatchObject({
      counted: 45_000,
      expected: { total: 50_000 },
      difference: -5_000,
      shortage: 5_000,
      excess: 0,
      retained: 0,
      handedOver: 45_000,
      takings: { cash: 50_000 },
    });
    const approved = (await approve(manager.accessToken, short.id).expect(200)).body.data.cashCount;
    expect(approved.postings).toEqual([
      { method: 'cash', account: { id: String(drawer._id), name: drawer.name }, amount: 45_000 },
    ]);
    expect(await amountsPostedTo(drawer)).toEqual([45_000]);
    expect(await AccountEntry.countDocuments({ amount: { $lt: 0 } })).toBe(0);
    expect(await balanceOf(drawer)).toBe(45_000);
  });

  it('records an over drawer as excess and sends the counted cash', async () => {
    const { cashier, manager, cashSale } = await setup();
    const drawer = await chooseAccount('cash');
    await cashSale(cashier.accessToken, 3);

    const over = await closeDrawer(cashier.accessToken, cashOf(32_000));

    expect(over).toMatchObject({
      counted: 32_000,
      expected: { total: 30_000 },
      difference: 2_000,
      shortage: 0,
      excess: 2_000,
      handedOver: 32_000,
    });
    await approve(manager.accessToken, over.id).expect(200);
    expect(await amountsPostedTo(drawer)).toEqual([32_000]);
  });

  it("keeps a float back as the next period's opening cash, never as its sales", async () => {
    const { cashier, manager, cashSale } = await setup();
    const drawer = await chooseAccount('cash');
    await cashSale(cashier.accessToken, 5);

    const tooMuch = await count(cashier.accessToken, { ...cashOf(50_000), retained: 50_100 })
      .expect(400);
    expect(tooMuch.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'retained' }],
    });
    expect(await CashCount.countDocuments()).toBe(0);

    const first = await closeDrawer(cashier.accessToken, { ...cashOf(50_000), retained: 10_000 });
    expect(first).toMatchObject({ counted: 50_000, difference: 0, retained: 10_000, handedOver: 40_000 });
    await approve(manager.accessToken, first.id).expect(200);
    expect(await amountsPostedTo(drawer)).toEqual([40_000]);

    const opened = await today(cashier.accessToken);
    expect(opened.expected).toEqual({
      openingFloat: 10_000,
      cashSales: 0,
      cashRefunds: 0,
      khataPayments: 0,
      total: 10_000,
    });
    expect(opened.salesMoney[0]).toMatchObject({ method: 'cash', takings: 0 });

    await cashSale(cashier.accessToken, 2);
    const second = await closeDrawer(cashier.accessToken, cashOf(30_000));
    expect(second).toMatchObject({
      expected: { openingFloat: 10_000, cashSales: 20_000, cashRefunds: 0, khataPayments: 0, total: 30_000 },
      takings: { cash: 20_000 },
      difference: 0,
      handedOver: 30_000,
    });
    await approve(manager.accessToken, second.id).expect(200);
    // The float comes back with the second hand-over, so the account holds exactly the sales.
    expect(await amountsPostedTo(drawer)).toEqual([40_000, 30_000]);
    expect(await balanceOf(drawer)).toBe(70_000);
  });

  it('takes a sale from before midnight into the next count, as periods are not days', async () => {
    const { cashier, cashSale } = await setup();
    const late = await cashSale(cashier.accessToken, 2);
    const { timezone } = await Settings.findOne({ key: SETTINGS_KEY }).lean();
    const lastNight = new Date(zonedDayRange({ timeZone: timezone }).start.getTime() - 30 * 60_000);
    const saleId = new Types.ObjectId(late.id);
    await Sale.collection.updateOne({ _id: saleId }, { $set: { createdAt: lastNight } });
    await DrawerEntry.collection.updateOne({ 'ref.id': saleId }, { $set: { createdAt: lastNight } });
    await cashSale(cashier.accessToken, 3);

    expect((await today(cashier.accessToken)).expected).toMatchObject({ cashSales: 50_000, total: 50_000 });
    const closed = await closeDrawer(cashier.accessToken, cashOf(50_000));

    expect(closed).toMatchObject({
      expected: { cashSales: 50_000, total: 50_000 },
      takings: { cash: 50_000 },
      difference: 0,
    });
    expect(await DrawerEntry.countDocuments({ cashCount: closed.id })).toBe(2);
  });

  it('puts every sale made while the drawer is counted in exactly one period', async () => {
    const { cashier, manager, cashSale } = await setup();
    await chooseAccount('cash');
    const quantities = [1, 2, 3, 4, 5, 6, 7, 8];

    const responses = await Promise.all([
      ...quantities.slice(0, 4).map((quantity) => cashSale(cashier.accessToken, quantity)),
      count(cashier.accessToken, cashOf(0)).expect(201),
      ...quantities.slice(4).map((quantity) => cashSale(cashier.accessToken, quantity)),
    ]);
    const first = responses[4].body.data.cashCount;
    await approve(manager.accessToken, first.id).expect(200);
    const second = await closeDrawer(cashier.accessToken, cashOf(0));

    const allSales = PRICE * sum(quantities);
    expect(first.takings.cash + second.takings.cash).toBe(allSales);
    expect(first.expected.cashSales + second.expected.cashSales).toBe(allSales);
    const entries = await DrawerEntry.find().lean();
    expect(entries).toHaveLength(quantities.length);
    expect(new Set(entries.map((entry) => String(entry.ref.id))).size).toBe(quantities.length);
    expect(entries.filter((entry) => entry.cashCount === null)).toEqual([]);
    const claimedBy = (cashCount) =>
      sum(entries.filter((entry) => String(entry.cashCount) === cashCount.id).map((entry) => entry.amount));
    expect(claimedBy(first)).toBe(first.takings.cash);
    expect(claimedBy(second)).toBe(second.takings.cash);
  });

  it('approves a count once when two managers approve it at the same moment', async () => {
    const { cashier, manager, cashSale, jazzcashSale } = await setup();
    const owner = await loginAs('super_admin', 'owner@example.com');
    const drawer = await chooseAccount('cash');
    const wallet = await chooseAccount('jazzcash');
    await cashSale(cashier.accessToken, 3);
    await jazzcashSale(cashier.accessToken, 1);
    const closed = await closeDrawer(cashier.accessToken, cashOf(30_000));

    const responses = await Promise.all([
      approve(manager.accessToken, closed.id),
      approve(owner.accessToken, closed.id),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const loser = responses.find((response) => response.status === 409);
    expect(loser.body.error.code).toBe('CASH_COUNT_NOT_PENDING');
    expect(await AccountEntry.countDocuments()).toBe(2);
    expect(await balanceOf(drawer)).toBe(30_000);
    expect(await balanceOf(wallet)).toBe(10_000);
    expect((await CashCount.findById(closed.id).lean()).postings).toHaveLength(2);
    expect(await AuditLog.countDocuments({ action: 'cash_count.approve' })).toBe(1);
  });

  it('lets one count wait at a time and moves sales made meanwhile to the next period', async () => {
    const { cashier, manager, cashSale } = await setup();
    const drawer = await chooseAccount('cash');
    await cashSale(cashier.accessToken, 2);

    const both = await Promise.all([
      count(cashier.accessToken, cashOf(20_000)),
      count(cashier.accessToken, cashOf(20_000)),
    ]);
    expect(both.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(both.find((response) => response.status === 409).body.error.code).toBe('CASH_COUNT_PENDING');
    const waiting = both.find((response) => response.status === 201).body.data.cashCount;
    const again = await count(cashier.accessToken, cashOf(20_000)).expect(409);
    expect(again.body.error.code).toBe('CASH_COUNT_PENDING');
    expect(await CashCount.countDocuments()).toBe(1);

    await cashSale(cashier.accessToken, 1);
    expect(await today(cashier.accessToken)).toMatchObject({
      period: { since: waiting.createdAt },
      expected: { cashSales: 10_000, total: 10_000 },
      pending: { id: waiting.id, status: 'pending' },
    });
    await approve(manager.accessToken, waiting.id).expect(200);
    expect(await amountsPostedTo(drawer)).toEqual([20_000]);

    const next = await closeDrawer(cashier.accessToken, cashOf(10_000));
    expect(next).toMatchObject({
      period: { since: waiting.createdAt },
      expected: { cashSales: 10_000, total: 10_000 },
      difference: 0,
    });
    expect(await CashCount.findById(waiting.id).lean()).toMatchObject({ expectedSales: 20_000 });
  });

  it('refuses approval while sales money has no active account, then approves once it has one', async () => {
    const { cashier, manager, cashSale, jazzcashSale } = await setup();
    await cashSale(cashier.accessToken, 3);
    const closed = await closeDrawer(cashier.accessToken, cashOf(30_000));

    const blocked = await approve(manager.accessToken, closed.id).expect(409);

    expect(blocked.body.error).toMatchObject({
      code: 'SALES_ACCOUNT_MISSING',
      details: [{ method: 'cash' }],
    });
    expect(await AccountEntry.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'cash_count.approve' })).toBe(0);
    expect((await CashCount.findById(closed.id).lean()).status).toBe('pending');
    const drawer = await chooseAccount('cash');
    await approve(manager.accessToken, closed.id).expect(200);
    expect(await amountsPostedTo(drawer)).toEqual([30_000]);

    // JazzCash takings need their own account even when no cash is handed over.
    await jazzcashSale(cashier.accessToken, 2);
    const walletOnly = await closeDrawer(cashier.accessToken, cashOf(0));
    const noWallet = await approve(manager.accessToken, walletOnly.id).expect(409);
    expect(noWallet.body.error).toMatchObject({
      code: 'SALES_ACCOUNT_MISSING',
      details: [{ method: 'jazzcash' }],
    });
    const wallet = await chooseAccount('jazzcash');
    await MoneyAccount.updateOne({ _id: wallet._id }, { isActive: false });
    await approve(manager.accessToken, walletOnly.id).expect(409);
    expect(await AccountEntry.countDocuments()).toBe(1);

    await MoneyAccount.updateOne({ _id: wallet._id }, { isActive: true });
    const approved = (await approve(manager.accessToken, walletOnly.id).expect(200)).body.data
      .cashCount;
    expect(approved.postings).toEqual([
      { method: 'jazzcash', account: { id: String(wallet._id), name: wallet.name }, amount: 20_000 },
    ]);
    expect(await balanceOf(wallet)).toBe(20_000);
    expect(await balanceOf(drawer)).toBe(30_000);
  });

  it('lowers the expected cash by refunds and voids and raises it by khata cash', async () => {
    const { cashier, manager, cashSale } = await setup();
    const drawer = await chooseAccount('cash');
    const earlier = await cashSale(cashier.accessToken, 3);
    const first = await closeDrawer(cashier.accessToken, cashOf(30_000));
    await approve(manager.accessToken, first.id).expect(200);

    await cashSale(cashier.accessToken, 2);
    const mistaken = await cashSale(cashier.accessToken, 1);
    // A refund of a bill from the approved period comes out of the open one.
    await authed('post', `/api/sales/${earlier.id}/returns`, manager.accessToken)
      .send({ items: [{ lineId: earlier.items[0].id, quantity: 1, restock: true }], reason: 'Damaged' })
      .expect(201);
    await authed('post', `/api/sales/${mistaken.id}/void`, manager.accessToken)
      .send({ reason: 'Wrong item' })
      .expect(200);
    const customer = await Customer.create({ name: 'Bilal', balance: 50_000 });
    await takeKhata(cashier.accessToken, customer, 15_000);
    const twice = await takeKhata(cashier.accessToken, customer, 5_000);
    await authed('post', `/api/customers/${customer._id}/payments/${twice.id}/void`, manager.accessToken)
      .send({ reason: 'Entered twice' })
      .expect(200);

    // Rs 300 sold - Rs 100 refunded - Rs 100 voided + Rs 150 khata = Rs 250.
    const expected = {
      openingFloat: 0,
      cashSales: 30_000,
      cashRefunds: 20_000,
      khataPayments: 15_000,
      total: 25_000,
    };
    expect((await today(cashier.accessToken)).expected).toEqual(expected);
    const second = await closeDrawer(cashier.accessToken, cashOf(25_000));
    expect(second).toMatchObject({ expected, takings: { cash: 25_000 }, difference: 0 });
    expect(await DrawerEntry.countDocuments({ cashier: manager.user.id })).toBe(0);
    expect(await CashCount.findById(first.id).lean()).toMatchObject({
      expectedSales: 30_000,
      expectedRefunds: 0,
      expected: 30_000,
    });
    await approve(manager.accessToken, second.id).expect(200);
    expect(await amountsPostedTo(drawer)).toEqual([30_000, 25_000]);
  });

  it('takes refunds and voids of bills saved before payment methods out of the cash', async () => {
    const { cashier, manager, cashSale } = await setup();
    const returned = await cashSale(cashier.accessToken, 2);
    const voided = await cashSale(cashier.accessToken, 1);
    await Sale.updateMany({}, { $unset: { paymentMethod: '' } });

    await authed('post', `/api/sales/${returned.id}/returns`, manager.accessToken)
      .send({ items: [{ lineId: returned.items[0].id, quantity: 1, restock: true }], reason: 'Damaged' })
      .expect(201);
    await authed('post', `/api/sales/${voided.id}/void`, manager.accessToken)
      .send({ reason: 'Wrong item' })
      .expect(200);

    expect((await today(cashier.accessToken)).expected).toMatchObject({
      cashSales: 30_000,
      cashRefunds: 20_000,
      total: 10_000,
    });
  });

  it("keeps each cashier's period to their own sales", async () => {
    const { cashier, manager, cashSale } = await setup();
    const other = await loginAs('cashier', 'other.cashier@example.com');
    const drawer = await chooseAccount('cash');
    await cashSale(cashier.accessToken, 2);
    await cashSale(other.accessToken, 5);
    expect((await today(cashier.accessToken)).expected.total).toBe(20_000);
    expect((await today(other.accessToken)).expected.total).toBe(50_000);

    const mine = await closeDrawer(cashier.accessToken, cashOf(20_000));
    expect(mine).toMatchObject({ expected: { cashSales: 20_000 }, takings: { cash: 20_000 } });
    expect(await DrawerEntry.countDocuments({ cashier: other.user.id, cashCount: null })).toBe(1);
    // A cashier's waiting count neither blocks nor closes another cashier's period.
    const theirs = await closeDrawer(other.accessToken, cashOf(50_000));
    expect(theirs).toMatchObject({
      period: { since: null },
      expected: { cashSales: 50_000 },
      takings: { cash: 50_000 },
    });

    await approve(manager.accessToken, theirs.id).expect(200);
    await approve(manager.accessToken, mine.id).expect(200);
    await cashSale(cashier.accessToken, 1);
    expect(await today(cashier.accessToken)).toMatchObject({
      period: { since: mine.createdAt },
      expected: { total: 10_000 },
    });
    expect(await today(other.accessToken)).toMatchObject({
      period: { since: theirs.createdAt },
      expected: { total: 0 },
    });
    expect(await amountsPostedTo(drawer)).toEqual([50_000, 20_000]);
  });

  it('writes approvals and rejections to the audit history', async () => {
    const { cashier, manager, cashSale } = await setup();
    await chooseAccount('cash');
    await cashSale(cashier.accessToken, 2);
    const kept = await closeDrawer(cashier.accessToken, { ...cashOf(20_000), retained: 5_000 });
    await approve(manager.accessToken, kept.id).expect(200);
    await cashSale(cashier.accessToken, 1);
    const wrong = await closeDrawer(cashier.accessToken, cashOf(1_000));
    await reject(manager.accessToken, wrong.id, { note: 'Count again' }).expect(200);

    const logs = await AuditLog.find({ entityType: 'cash_count' }).sort({ createdAt: 1, _id: 1 }).lean();

    expect(logs).toEqual([
      expect.objectContaining({
        action: 'cash_count.approve',
        actorName: 'Test manager',
        entityLabel: 'Cash count by Test cashier',
        changes: [{ field: 'handedOver', from: null, to: 15_000 }],
      }),
      expect.objectContaining({
        action: 'cash_count.reject',
        actorName: 'Test manager',
        entityLabel: 'Cash count by Test cashier',
        changes: [{ field: 'status', from: 'pending', to: 'rejected' }],
      }),
    ]);
    expect(logs.map((log) => String(log.actor))).toEqual([manager.user.id, manager.user.id]);
    expect(logs.map((log) => String(log.entityId))).toEqual([kept.id, wrong.id]);
  });
});
