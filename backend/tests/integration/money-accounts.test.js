const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { runInTransaction } = require('../../src/lib/transaction');
const { AccountEntry } = require('../../src/models/AccountEntry');
const { Attachment } = require('../../src/models/Attachment');
const { AuditLog } = require('../../src/models/AuditLog');
const { MoneyAccount } = require('../../src/models/MoneyAccount');
const { User } = require('../../src/models/User');
const { postAccountEntry } = require('../../src/services/money-account.service');
const { seedCashAccount, CASH_ACCOUNT_NAME } = require('../../scripts/seed');
const { seedDemoAccounts } = require('../../scripts/seed-demo');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');

useTestDatabase();

const app = createApp();

const FAKE_ID = '0123456789abcdef01234567';
const DAY_MS = 24 * 60 * 60 * 1000;
const TIME_ZONE = 'Asia/Karachi';

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

const createAccount = (token, body) =>
  authed('post', '/api/money-accounts', token).send({ type: 'cash', ...body });

const moneyIn = (token, accountId, body) =>
  authed('post', `/api/money-accounts/${accountId}/money-in`, token).send({
    clientRequestId: crypto.randomUUID(),
    note: 'Sales banked',
    ...body,
  });

const transfer = (token, body) =>
  authed('post', '/api/money-accounts/transfers', token).send({
    clientRequestId: crypto.randomUUID(),
    ...body,
  });

const voidEntry = (token, entryId, reason = 'Entered twice') =>
  authed('post', `/api/money-accounts/entries/${entryId}/void`, token).send({ reason });

const ledger = (token, accountId, query = '') =>
  authed('get', `/api/money-accounts/${accountId}/entries${query}`, token);

const balanceOf = async (accountId) => (await MoneyAccount.findById(accountId).lean()).balance;

let accountSequence = 0;

/** Inserts an account directly (no opening entry, balance 0 unless given). */
function insertAccount(overrides = {}) {
  accountSequence += 1;
  return MoneyAccount.create({ name: `Account ${accountSequence}`, type: 'cash', ...overrides });
}

/** `YYYY-MM-DD` of `date` in the shop time zone. */
const shopDay = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(date);

describe('money account access', () => {
  it('rejects requests without a token', async () => {
    const response = await request(app).get('/api/money-accounts').expect(401);
    expect(response.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('rejects a plain cashier on every route', async () => {
    const { accessToken } = await loginAs('cashier');
    const account = await insertAccount();
    const base = `/api/money-accounts/${account._id}`;

    for (const [method, path] of [
      ['get', '/api/money-accounts'],
      ['post', '/api/money-accounts'],
      ['patch', base],
      ['get', `${base}/entries`],
      ['post', `${base}/money-in`],
      ['post', '/api/money-accounts/transfers'],
      ['post', `/api/money-accounts/entries/${FAKE_ID}/void`],
    ]) {
      const response = await authed(method, path, accessToken).send({ name: 'X' });
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('PERMISSION_DENIED');
    }
  });

  it('lets a cashier given accounts create accounts and add money', async () => {
    const cashier = await loginAs('cashier');
    await User.updateOne({ _id: cashier.user.id }, { grantedPermissions: ['accounts'] });

    const created = await createAccount(cashier.accessToken, { name: 'Till' }).expect(201);
    await moneyIn(cashier.accessToken, created.body.data.account.id, { amount: 500 }).expect(201);
    await ledger(cashier.accessToken, created.body.data.account.id).expect(200);
  });

  it('lets a cashier who pays suppliers list accounts, but not change them or see a ledger', async () => {
    const cashier = await loginAs('cashier');
    await User.updateOne({ _id: cashier.user.id }, { grantedPermissions: ['supplierPayments'] });
    const account = await insertAccount({ name: 'Till' });

    const list = await authed('get', '/api/money-accounts', cashier.accessToken).expect(200);
    expect(list.body.data.accounts.map((a) => a.name)).toEqual(['Till']);

    for (const response of [
      await createAccount(cashier.accessToken, { name: 'Bank' }),
      await moneyIn(cashier.accessToken, account._id, { amount: 500 }),
      await ledger(cashier.accessToken, account._id),
    ]) {
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('PERMISSION_DENIED');
    }
  });

  it('stops a manager whose accounts permission is off from changing accounts', async () => {
    const manager = await loginAs('manager');
    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['accounts'] });

    await authed('get', '/api/money-accounts', manager.accessToken).expect(200);
    const response = await createAccount(manager.accessToken, { name: 'Till' }).expect(403);
    expect(response.body.error.code).toBe('PERMISSION_DENIED');
  });
});

describe('POST /api/money-accounts', () => {
  it('creates an account and posts the opening balance as its first entry', async () => {
    const { accessToken } = await loginAs('manager');

    const response = await createAccount(accessToken, {
      name: '  Meezan Bank ',
      type: 'bank',
      bankName: 'Meezan Bank',
      accountTitle: 'Corner Mart',
      accountNumber: '0101-0102345678',
      openingBalance: 150_000,
    }).expect(201);

    const { account } = response.body.data;
    expect(account).toEqual({
      id: expect.any(String),
      name: 'Meezan Bank',
      type: 'bank',
      bankName: 'Meezan Bank',
      accountTitle: 'Corner Mart',
      accountNumber: '0101-0102345678',
      openingBalance: 150_000,
      balance: 150_000,
      isActive: true,
      createdAt: expect.any(String),
    });
    const entries = await AccountEntry.find({ account: account.id }).lean();
    expect(entries).toEqual([
      expect.objectContaining({ type: 'opening', amount: 150_000, balanceAfter: 150_000 }),
    ]);
    const audit = await AuditLog.findOne({ action: 'money_account.create' }).lean();
    expect(audit).toMatchObject({ entityType: 'money_account', entityLabel: 'Meezan Bank' });
  });

  it('posts no entry for a zero opening balance', async () => {
    const { accessToken } = await loginAs('manager');

    const response = await createAccount(accessToken, { name: 'Till' }).expect(201);

    expect(response.body.data.account).toMatchObject({ type: 'cash', openingBalance: 0, balance: 0 });
    expect(await AccountEntry.countDocuments()).toBe(0);
  });

  it('rejects a name already used in any letter case, leaving no entry behind', async () => {
    const { accessToken } = await loginAs('manager');
    await createAccount(accessToken, { name: 'Cash in shop', openingBalance: 1000 }).expect(201);

    const response = await createAccount(accessToken, { name: 'CASH IN SHOP', openingBalance: 500 })
      .expect(409);

    expect(response.body.error.code).toBe('ACCOUNT_NAME_TAKEN');
    expect(await MoneyAccount.countDocuments()).toBe(1);
    expect(await AccountEntry.countDocuments()).toBe(1);
  });

  it('validates the body', async () => {
    const { accessToken } = await loginAs('manager');

    for (const body of [
      { name: ' ' },
      { name: 'A'.repeat(61) },
      { name: 'A', type: 'credit_card' },
      { name: 'A', openingBalance: -1 },
      { name: 'A', openingBalance: 10.5 },
      { name: 'A', balance: 100 },
      { name: 'A', accountNumber: '1'.repeat(41) },
    ]) {
      const response = await createAccount(accessToken, body);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await MoneyAccount.countDocuments()).toBe(0);
  });
});

describe('GET /api/money-accounts', () => {
  it('lists active accounts by name, or all of them', async () => {
    const { accessToken } = await loginAs('manager');
    await insertAccount({ name: 'Meezan Bank', type: 'bank', balance: 5000 });
    await insertAccount({ name: 'Cash in shop' });
    await insertAccount({ name: 'Old wallet', type: 'wallet', isActive: false });

    const active = await authed('get', '/api/money-accounts', accessToken).expect(200);
    const all = await authed('get', '/api/money-accounts?status=all', accessToken).expect(200);

    expect(active.body.data.accounts.map((a) => [a.name, a.balance])).toEqual([
      ['Cash in shop', 0],
      ['Meezan Bank', 5000],
    ]);
    expect(all.body.data.accounts.map((a) => a.name)).toEqual([
      'Cash in shop',
      'Meezan Bank',
      'Old wallet',
    ]);
  });
});

describe('PATCH /api/money-accounts/:accountId', () => {
  it('changes the name, bank details and status, and audits the change', async () => {
    const { accessToken } = await loginAs('manager');
    const account = await insertAccount({ name: 'Bank', type: 'bank', balance: 700 });

    const response = await authed('patch', `/api/money-accounts/${account._id}`, accessToken)
      .send({ name: 'HBL', accountNumber: '1234', isActive: false })
      .expect(200);

    expect(response.body.data.account).toMatchObject({
      name: 'HBL',
      accountNumber: '1234',
      isActive: false,
      balance: 700,
    });
    const audit = await AuditLog.findOne({ action: 'money_account.update' }).lean();
    expect(audit.changes).toEqual([
      { field: 'name', from: 'Bank', to: 'HBL' },
      { field: 'accountNumber', from: '', to: '1234' },
      { field: 'isActive', from: true, to: false },
    ]);
  });

  it('keeps the type and opening balance fixed, and names unique', async () => {
    const { accessToken } = await loginAs('manager');
    const account = await insertAccount({ name: 'Bank' });
    await insertAccount({ name: 'Till' });
    const patch = (body) =>
      authed('patch', `/api/money-accounts/${account._id}`, accessToken).send(body);

    expect((await patch({ type: 'bank' })).status).toBe(400);
    expect((await patch({ openingBalance: 100 })).status).toBe(400);
    expect((await patch({})).status).toBe(400);
    const taken = await patch({ name: 'till' }).expect(409);
    expect(taken.body.error.code).toBe('ACCOUNT_NAME_TAKEN');
    const missing = await authed('patch', `/api/money-accounts/${FAKE_ID}`, accessToken)
      .send({ name: 'X' })
      .expect(404);
    expect(missing.body.error.code).toBe('ACCOUNT_NOT_FOUND');
  });
});

describe('POST /api/money-accounts/:accountId/money-in', () => {
  it('adds money once, even when the request is sent again', async () => {
    const { accessToken } = await loginAs('manager');
    const account = await insertAccount({ balance: 1000 });
    const body = { clientRequestId: crypto.randomUUID(), amount: 25_000, note: 'Owner investment' };

    const first = await moneyIn(accessToken, account._id, body).expect(201);
    const replay = await moneyIn(accessToken, account._id, body).expect(200);

    expect(first.body.data.entry).toMatchObject({
      entryNumber: 'IN-000001',
      accountId: String(account._id),
      type: 'money_in',
      amount: 25_000,
      note: 'Owner investment',
      attachments: [],
      status: 'completed',
      createdBy: { id: expect.any(String), name: 'Test manager' },
    });
    expect(first.body.data.account.balance).toBe(26_000);
    expect(replay.body.data.entry.id).toBe(first.body.data.entry.id);
    expect(await balanceOf(account._id)).toBe(26_000);
    expect(await AccountEntry.countDocuments()).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'money_in.create' })).toBe(1);
  });

  it('refuses a request id already used for another account', async () => {
    const { accessToken } = await loginAs('manager');
    const [till, bank] = await Promise.all([insertAccount(), insertAccount()]);
    const clientRequestId = crypto.randomUUID();
    await moneyIn(accessToken, till._id, { clientRequestId, amount: 100 }).expect(201);

    const response = await moneyIn(accessToken, bank._id, { clientRequestId, amount: 100 })
      .expect(409);

    expect(response.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await balanceOf(bank._id)).toBe(0);
  });

  it('keeps the photos of the money in', async () => {
    const manager = await loginAs('manager');
    const account = await insertAccount();
    const photo = await Attachment.create({
      fileName: 'slip.webp',
      contentType: 'image/webp',
      size: 100,
      uploadedBy: manager.user.id,
    });

    const response = await moneyIn(manager.accessToken, account._id, {
      amount: 100,
      attachmentIds: [String(photo._id)],
    }).expect(201);

    const { entry } = response.body.data;
    expect(entry.attachments).toEqual([{ id: String(photo._id), contentType: 'image/webp' }]);
    const linked = await Attachment.findById(photo._id).lean();
    expect(linked.owner).toEqual({ kind: 'account_entry', id: expect.anything() });
    expect(String(linked.owner.id)).toBe(entry.id);
  });

  it("rolls back when a photo is not the user's own upload", async () => {
    const { accessToken } = await loginAs('manager');
    const other = await loginAs('super_admin');
    const account = await insertAccount();
    const photo = await Attachment.create({
      fileName: 'slip.webp',
      contentType: 'image/webp',
      size: 100,
      uploadedBy: other.user.id,
    });

    const response = await moneyIn(accessToken, account._id, {
      amount: 100,
      attachmentIds: [String(photo._id)],
    }).expect(400);

    expect(response.body.error.code).toBe('ATTACHMENT_INVALID');
    expect(await balanceOf(account._id)).toBe(0);
    expect(await AccountEntry.countDocuments()).toBe(0);
  });

  it('refuses an inactive or unknown account and invalid bodies', async () => {
    const { accessToken } = await loginAs('manager');
    const closed = await insertAccount({ isActive: false });

    const inactive = await moneyIn(accessToken, closed._id, { amount: 100 }).expect(400);
    expect(inactive.body.error.code).toBe('ACCOUNT_INACTIVE');
    const missing = await moneyIn(accessToken, FAKE_ID, { amount: 100 }).expect(404);
    expect(missing.body.error.code).toBe('ACCOUNT_NOT_FOUND');

    const open = await insertAccount();
    for (const body of [
      { amount: 0 },
      { amount: -100 },
      { amount: 100, note: ' ' },
      { amount: 100, occurredAt: new Date(Date.now() + DAY_MS).toISOString() },
      { amount: 100, attachmentIds: Array.from({ length: 6 }, () => FAKE_ID) },
    ]) {
      const response = await moneyIn(accessToken, open._id, body);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await AccountEntry.countDocuments()).toBe(0);
  });
});

describe('POST /api/money-accounts/transfers', () => {
  it('moves money between two accounts in one go, once per request id', async () => {
    const { accessToken } = await loginAs('manager');
    const till = await insertAccount({ name: 'Till', balance: 10_000 });
    const bank = await insertAccount({ name: 'Bank', type: 'bank', balance: 2000 });
    const body = {
      clientRequestId: crypto.randomUUID(),
      fromAccountId: String(till._id),
      toAccountId: String(bank._id),
      amount: 8000,
      note: 'Deposited',
    };

    const first = await transfer(accessToken, body).expect(201);
    await transfer(accessToken, body).expect(200);

    const [out, into] = first.body.data.entries;
    expect(out).toMatchObject({
      entryNumber: 'MOV-000001',
      accountId: String(till._id),
      type: 'transfer_out',
      amount: -8000,
      ref: { kind: 'money_account', id: String(bank._id), label: 'Bank' },
    });
    expect(into).toMatchObject({
      entryNumber: 'MOV-000001',
      accountId: String(bank._id),
      type: 'transfer_in',
      amount: 8000,
      ref: { kind: 'money_account', id: String(till._id), label: 'Till' },
    });
    expect(first.body.data.accounts.map((a) => a.balance)).toEqual([2000, 10_000]);
    expect(await balanceOf(till._id)).toBe(2000);
    expect(await balanceOf(bank._id)).toBe(10_000);
    expect(await AccountEntry.countDocuments()).toBe(2);
  });

  it('lets the balance go below zero', async () => {
    const { accessToken } = await loginAs('manager');
    const [till, bank] = await Promise.all([insertAccount(), insertAccount()]);

    await transfer(accessToken, {
      fromAccountId: String(till._id),
      toAccountId: String(bank._id),
      amount: 500,
    }).expect(201);

    expect(await balanceOf(till._id)).toBe(-500);
  });

  it('refuses the same account on both sides', async () => {
    const { accessToken } = await loginAs('manager');
    const till = await insertAccount();

    const response = await transfer(accessToken, {
      fromAccountId: String(till._id),
      toAccountId: String(till._id).toUpperCase(),
      amount: 500,
    }).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('changes nothing when either account is inactive or missing', async () => {
    const { accessToken } = await loginAs('manager');
    const till = await insertAccount({ balance: 1000 });
    const closed = await insertAccount({ isActive: false });

    for (const [fromAccountId, toAccountId, status, code] of [
      [till._id, closed._id, 400, 'ACCOUNT_INACTIVE'],
      [closed._id, till._id, 400, 'ACCOUNT_INACTIVE'],
      [till._id, FAKE_ID, 404, 'ACCOUNT_NOT_FOUND'],
    ]) {
      const response = await transfer(accessToken, {
        fromAccountId: String(fromAccountId),
        toAccountId: String(toAccountId),
        amount: 500,
      });
      expect(response.status).toBe(status);
      expect(response.body.error.code).toBe(code);
    }
    expect(await balanceOf(till._id)).toBe(1000);
    expect(await balanceOf(closed._id)).toBe(0);
    expect(await AccountEntry.countDocuments()).toBe(0);
  });
});

describe('GET /api/money-accounts/:accountId/entries', () => {
  it('shows the balance before the dates, a running balance and the balance at the end', async () => {
    const { accessToken } = await loginAs('manager');
    const now = Date.now();
    const at = (daysAgo) => new Date(now - daysAgo * DAY_MS).toISOString();
    const created = await createAccount(accessToken, { name: 'Till', openingBalance: 10_000 });
    const till = created.body.data.account;
    const bank = await insertAccount({ name: 'Bank' });
    await moneyIn(accessToken, till.id, { amount: 5000, occurredAt: at(3) }).expect(201);
    await moneyIn(accessToken, till.id, { amount: 2000, occurredAt: at(2) }).expect(201);
    await transfer(accessToken, {
      fromAccountId: till.id,
      toAccountId: String(bank._id),
      amount: 1000,
      occurredAt: at(1),
    }).expect(201);
    const range = `?dateFrom=${shopDay(new Date(at(2)))}&dateTo=${shopDay(new Date(now))}`;

    const response = await ledger(accessToken, till.id, range).expect(200);

    const { data } = response.body;
    expect(data.account).toMatchObject({ name: 'Till', balance: 16_000 });
    expect(data.openingBalance).toBe(5000);
    expect(data.entries.map((e) => [e.type, e.amount, e.balance])).toEqual([
      ['money_in', 2000, 7000],
      ['transfer_out', -1000, 6000],
      ['opening', 10_000, 16_000],
    ]);
    expect(data.closingBalance).toBe(16_000);
    expect(data.pagination).toEqual({ page: 1, limit: 20, total: 3, totalPages: 1 });

    const secondPage = await ledger(accessToken, till.id, `${range}&limit=2&page=2`).expect(200);
    expect(secondPage.body.data.entries.map((e) => [e.type, e.balance])).toEqual([
      ['opening', 16_000],
    ]);
    expect(secondPage.body.data.openingBalance).toBe(5000);
  });

  it('answers 404 for an unknown account and 400 for a reversed range', async () => {
    const { accessToken } = await loginAs('manager');
    const till = await insertAccount();

    const missing = await ledger(accessToken, FAKE_ID).expect(404);
    expect(missing.body.error.code).toBe('ACCOUNT_NOT_FOUND');
    await ledger(accessToken, till._id, '?dateFrom=2026-12-02&dateTo=2026-12-01').expect(400);
  });
});

describe('POST /api/money-accounts/entries/:entryId/void', () => {
  it('lets only the super admin void money in, which posts a reversal', async () => {
    const manager = await loginAs('manager');
    const admin = await loginAs('super_admin');
    const till = await insertAccount({ balance: 1000 });
    const added = await moneyIn(manager.accessToken, till._id, { amount: 4000 }).expect(201);
    const entryId = added.body.data.entry.id;

    const denied = await voidEntry(manager.accessToken, entryId).expect(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');

    const response = await voidEntry(admin.accessToken, entryId, 'Wrong account').expect(200);

    expect(response.body.data.entries).toEqual([
      expect.objectContaining({ id: entryId, status: 'voided', voidReason: 'Wrong account' }),
    ]);
    expect(await balanceOf(till._id)).toBe(1000);
    const reversal = await AccountEntry.findOne({ type: 'reversal' }).lean();
    expect(reversal).toMatchObject({ amount: -4000, balanceAfter: 1000, note: 'Wrong account' });
    expect(reversal.ref).toMatchObject({ kind: 'account_entry', label: 'IN-000001' });

    const again = await voidEntry(admin.accessToken, entryId).expect(409);
    expect(again.body.error.code).toBe('ENTRY_ALREADY_VOIDED');
  });

  it('voids both sides of a move from either side, even after an account closed', async () => {
    const admin = await loginAs('super_admin');
    const till = await insertAccount({ balance: 5000 });
    const bank = await insertAccount();
    const moved = await transfer(admin.accessToken, {
      fromAccountId: String(till._id),
      toAccountId: String(bank._id),
      amount: 3000,
    }).expect(201);
    await MoneyAccount.updateOne({ _id: bank._id }, { isActive: false });

    const response = await voidEntry(admin.accessToken, moved.body.data.entries[1].id).expect(200);

    expect(response.body.data.entries.map((e) => [e.type, e.status])).toEqual([
      ['transfer_out', 'voided'],
      ['transfer_in', 'voided'],
    ]);
    expect(await balanceOf(till._id)).toBe(5000);
    expect(await balanceOf(bank._id)).toBe(0);
    expect(await AccountEntry.countDocuments({ type: 'reversal' })).toBe(2);
  });

  it('refuses entries that are not money in or a move', async () => {
    const admin = await loginAs('super_admin');
    const created = await createAccount(admin.accessToken, { name: 'Till', openingBalance: 100 });
    const opening = await AccountEntry.findOne({ account: created.body.data.account.id }).lean();

    const notVoidable = await voidEntry(admin.accessToken, opening._id).expect(400);
    expect(notVoidable.body.error.code).toBe('ENTRY_NOT_VOIDABLE');
    const missing = await voidEntry(admin.accessToken, FAKE_ID).expect(404);
    expect(missing.body.error.code).toBe('ENTRY_NOT_FOUND');
    await voidEntry(admin.accessToken, FAKE_ID, ' ').expect(400);
  });
});

describe('postAccountEntry', () => {
  const post = (fields) => runInTransaction((session) => postAccountEntry(fields, session));

  it('moves the balance, stores the balance after the entry and may go below zero', async () => {
    const { user } = await loginAs('manager');
    const till = await insertAccount({ balance: 300 });

    const entry = await post({
      accountId: till._id,
      amount: -500,
      type: 'expense',
      note: 'Tea for staff',
      ref: { kind: 'expense', id: FAKE_ID, label: 'EXP-000001' },
      userId: user.id,
    });

    expect(entry).toMatchObject({ type: 'expense', amount: -500, balanceAfter: -200 });
    expect(entry.ref).toMatchObject({ kind: 'expense', label: 'EXP-000001' });
    expect(await balanceOf(till._id)).toBe(-200);
  });

  it('refuses an inactive or unknown account, except for a reversal', async () => {
    const { user } = await loginAs('manager');
    const closed = await insertAccount({ isActive: false });
    const fields = { accountId: closed._id, amount: -100, type: 'supplier_payment', userId: user.id };

    await expect(post(fields)).rejects.toMatchObject({ statusCode: 400, code: 'ACCOUNT_INACTIVE' });
    await expect(post({ ...fields, accountId: FAKE_ID })).rejects.toMatchObject({
      statusCode: 404,
      code: 'ACCOUNT_NOT_FOUND',
    });
    await post({ ...fields, amount: 100, type: 'reversal' });
    expect(await balanceOf(closed._id)).toBe(100);
  });
});

describe('account seeds', () => {
  it('creates the cash account once', async () => {
    expect(await seedCashAccount()).toBe('created');
    expect(await seedCashAccount()).toBe('exists');

    const accounts = await MoneyAccount.find().lean();
    expect(accounts).toEqual([
      expect.objectContaining({ name: CASH_ACCOUNT_NAME, type: 'cash', balance: 0, isActive: true }),
    ]);
  });

  it('leaves an account with the same name in another letter case alone', async () => {
    await insertAccount({ name: 'cash IN shop', isActive: false });

    expect(await seedCashAccount()).toBe('exists');
    expect(await MoneyAccount.countDocuments()).toBe(1);
  });

  it('adds the demo bank and wallet once, with their opening entries', async () => {
    const { user } = await loginAs('manager');

    await seedDemoAccounts(user.id);
    await seedDemoAccounts(user.id);

    const accounts = await MoneyAccount.find().sort({ name: 1 }).lean();
    expect(accounts.map((a) => [a.name, a.type, a.balance])).toEqual([
      ['JazzCash', 'wallet', 800_000],
      ['Meezan Bank', 'bank', 15_000_000],
    ]);
    expect(await AccountEntry.countDocuments({ type: 'opening' })).toBe(2);
  });
});
