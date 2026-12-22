const request = require('supertest');
const { createApp } = require('../../src/app');
const { AccountEntry } = require('../../src/models/AccountEntry');
const { AuditLog } = require('../../src/models/AuditLog');
const { MoneyAccount } = require('../../src/models/MoneyAccount');
const { OnlineOrder } = require('../../src/models/OnlineOrder');
const { Sale } = require('../../src/models/Sale');
const { Stock } = require('../../src/models/Stock');
const { pullOrders } = require('../../src/services/online-order.service');
const {
  createFakeShop365,
  sampleProducts,
  makeOrder,
  moveOrder,
} = require('../../scripts/fake-shop365');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const DAAL = '6750a1b2c3d4e5f6a7b8c902';
const DAAL_1KG = '6750a1b2c3d4e5f6a7b8c904';

let fake;
let shopUrl;

beforeAll(async () => {
  fake = createFakeShop365();
  shopUrl = await fake.listen();
});

afterAll(() => fake.close());

beforeEach(() => {
  Object.assign(fake.state, {
    connection: 'allowed',
    businessStatus: 'active',
    requests: [],
    products: sampleProducts(),
    linkCalls: [],
    stockPushes: [],
    orders: [],
    statusCalls: [],
  });
});

const loginAs = (role) => createUserAndLogin(app, { role, email: `${role}@example.com` });

const api = (method, path, token) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${token}`);

async function connectedOwner() {
  const owner = await loginAs('super_admin');
  await api('put', '/online-store', owner.accessToken)
    .send({ url: shopUrl, key: fake.key })
    .expect(200);
  return owner;
}

/** Daal Mash with 3.5 kg in the shop at 400 Rs/kg average cost, its "1 kg" unit linked. */
async function linkedDaal(owner) {
  const product = await createProduct({ stock: { shop: 3500 }, avgCost: 40_000 });
  const unitId = String(product.units.find((unit) => unit.label === '1 kg')._id);
  await api('put', `/online-links/products/${product.id}`, owner.accessToken)
    .send({ unitId, shop365ProductId: DAAL, shop365SizeId: DAAL_1KG, title: 'Daal Mash', sizeName: '1 kg' })
    .expect(200);
  return { product, posRef: `${product.id}:${unitId}` };
}

const daalLine = (posRef, quantity = 2) => ({
  product_id: DAAL,
  size_id: DAAL_1KG,
  title: 'Daal Mash',
  size_name: '1 kg',
  pos_ref: posRef,
  quantity,
  unit_price_paisa: 48000,
});

/** Pulls an order as new, then delivers it on Shop365 and pulls again. */
async function deliver(order) {
  fake.state.orders.push(order);
  await pullOrders();
  moveOrder(order, 'delivered');
  return pullOrders();
}

const shopQuantity = async (productId) =>
  (await Stock.findOne({ product: productId, location: 'shop' }).lean()).quantity;

describe('a delivered order becomes an online sale', () => {
  it('takes the stock, puts the money in "Shop365 online" and stops holding the items', async () => {
    const owner = await connectedOwner();
    const { product, posRef } = await linkedDaal(owner);
    const order = makeOrder({ items: [daalLine(posRef, 2)] });

    const result = await deliver(order);

    expect(result.sales).toEqual({ made: 1, failed: 0 });
    const sale = await Sale.findOne({ channel: 'online' }).lean();
    expect(sale).toMatchObject({
      cashierName: 'Shop365 online',
      paymentMethod: 'online',
      paymentReference: order.number,
      subtotal: 96000,
      discount: 0,
      roundOff: 0,
      // 106000 paid on Shop365, less the 10000 delivery fee that stays with Shop365.
      total: 96000,
      cashReceived: 0,
      online: {
        number: order.number,
        paymentMethod: 'cash_on_delivery',
        deliveryFee: 10000,
        deliveryIncome: 0,
        accountName: 'Shop365 online',
        otherItems: [],
      },
    });
    expect(sale.items).toMatchObject([
      { name: 'Daal Mash', unitLabel: '1 kg', count: 2, quantity: 2000, unitPrice: 48000, lineTotal: 96000, lineCost: 80000 },
    ]);
    expect(sale.createdAt.toISOString()).toBe(order.updated_at);
    expect(await shopQuantity(product._id)).toBe(1500);
    const ledger = await api('get', '/inventory/movements?type=sale', owner.accessToken).expect(200);
    expect(ledger.body.data.movements).toMatchObject([
      { location: 'shop', type: 'sale', quantity: -2000, onlineOrder: order.number },
    ]);

    const account = await MoneyAccount.findOne({ name: 'Shop365 online' }).lean();
    expect(account).toMatchObject({ type: 'wallet', balance: 96000, isActive: true });
    const entry = await AccountEntry.findOne({ account: account._id }).lean();
    expect(entry).toMatchObject({ type: 'sales', amount: 96000, note: `Shop365 order ${order.number}` });

    // The page shows the fee, which is not in the sale, by whose rider took the order.
    const delivery = async () =>
      (await api('get', '/reports/delivery-charges', owner.accessToken).expect(200)).body.data;
    const platform = await delivery();
    expect(platform.totals).toMatchObject({
      all: { count: 1, amount: 10000 },
      till: { count: 0, amount: 0 },
      shop365Rider: { count: 1, amount: 10000 },
    });
    expect(platform.charges).toMatchObject([
      { invoiceNo: sale.invoiceNo, source: 'shop365Rider', amount: 10000, onlineNumber: order.number },
    ]);
    await OnlineOrder.updateOne({ shop365Id: order.id }, { deliveryMode: 'restaurant' });
    expect((await delivery()).totals.shopRider).toEqual({ count: 1, amount: 10000 });

    const stored = await OnlineOrder.findOne({ shop365Id: order.id }).lean();
    expect(stored).toMatchObject({ sale: sale._id, saleInvoiceNo: sale.invoiceNo, saleError: null });
    expect(await AuditLog.exists({ action: 'online_order.sale', entityLabel: order.number })).toBeTruthy();
  });

  it('keeps the sale out of the till totals of the X-Report', async () => {
    const owner = await connectedOwner();
    const { product, posRef } = await linkedDaal(owner);
    await deliver(makeOrder({ items: [daalLine(posRef, 2)] }));
    // 500 g at the counter for Rs 250 cash.
    await api('post', '/sales', owner.accessToken)
      .send({
        clientRequestId: '5b0a4f0e-6c39-4a55-9d43-0d5c6f1c7a10',
        items: [{ productId: product.id, quantity: 500 }],
        cashReceived: 25_000,
        expectedTotal: 25_000,
      })
      .expect(201);
    const online = await Sale.findOne({ channel: 'online' }).lean();
    const day = (date) =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(date);
    const [dateFrom, dateTo] = [day(online.createdAt), day(new Date())].sort();

    const response = await api(
      'get',
      `/reports/x-report?dateFrom=${dateFrom}&dateTo=${dateTo}`,
      owner.accessToken,
    ).expect(200);

    const { data } = response.body;
    expect(data.departments.sales).toEqual([
      { name: 'GROCERY', gross: 25_000, discount: 0, net: 25_000 },
    ]);
    expect(data.summary).toMatchObject({ saleCount: 1, netTotal: 25_000 });
    expect(data).toMatchObject({
      collected: 25_000,
      creditSales: 0,
      cashInDrawer: 25_000,
      online: { count: 1, amount: 96_000 },
    });
  });

  it('puts the delivery fee in the account too when a shop rider delivered', async () => {
    const owner = await connectedOwner();
    const { posRef } = await linkedDaal(owner);
    const order = makeOrder({ items: [daalLine(posRef, 2)], delivery_mode: 'restaurant' });

    await deliver(order);

    // The sale, and so its profit, is the items only.
    const sale = await Sale.findOne({ channel: 'online' }).lean();
    expect(sale).toMatchObject({
      total: 96000,
      roundOff: 0,
      online: { deliveryFee: 10000, deliveryIncome: 10000 },
    });
    const account = await MoneyAccount.findOne({ name: 'Shop365 online' }).lean();
    expect(account.balance).toBe(106000);
    const entries = await AccountEntry.find({ account: account._id }).sort({ amount: 1 }).lean();
    expect(entries).toMatchObject([
      { type: 'sales', amount: 10000, note: `Delivery of Shop365 order ${order.number}` },
      { type: 'sales', amount: 96000, note: `Shop365 order ${order.number}` },
    ]);
  });

  it('makes the sale only once', async () => {
    const owner = await connectedOwner();
    const { posRef } = await linkedDaal(owner);
    const order = makeOrder({ items: [daalLine(posRef, 1)] });
    await deliver(order);

    moveOrder(order, 'delivered');
    await pullOrders();
    await pullOrders();

    expect(await Sale.countDocuments({ channel: 'online' })).toBe(1);
    expect((await MoneyAccount.findOne({ name: 'Shop365 online' }).lean()).balance).toBe(48000);
  });

  it('keeps the voucher as the discount and unlinked lines as other items', async () => {
    const owner = await connectedOwner();
    const { product, posRef } = await linkedDaal(owner);
    const lines = [daalLine(posRef, 1), { product_id: 'x', title: 'Gift wrap', quantity: 2, unit_price_paisa: 500 }];
    // 48000 + 1000 + 10000 delivery - 2000 voucher.
    const order = makeOrder({ items: lines, voucher_discount_paisa: 2000, total_paisa: 57000 });

    await deliver(order);

    const sale = await Sale.findOne({ channel: 'online' }).lean();
    expect(sale).toMatchObject({ subtotal: 49000, discount: 2000, roundOff: 0, total: 47000 });
    expect(sale.items).toHaveLength(1);
    expect(sale.online.otherItems).toEqual([{ title: 'Gift wrap', quantity: 2, lineTotal: 1000 }]);
    expect(await shopQuantity(product._id)).toBe(2500);
  });

  it('makes no sale for a cancelled order', async () => {
    const owner = await connectedOwner();
    const { posRef } = await linkedDaal(owner);
    const order = makeOrder({ items: [daalLine(posRef, 1)] });
    fake.state.orders.push(order);
    await pullOrders();
    moveOrder(order, 'cancelled', { cancel_reason: 'Customer asked' });
    await pullOrders();

    expect(await Sale.countDocuments()).toBe(0);
  });
});

describe('online money accounts', () => {
  it('sends each payment method to the account the owner chose', async () => {
    const owner = await connectedOwner();
    const { posRef } = await linkedDaal(owner);
    const jazzcash = await MoneyAccount.create({ name: 'Shop JazzCash', type: 'wallet' });

    const saved = await api('put', '/online-store/money-accounts', owner.accessToken)
      .send({ cash_on_delivery: null, jazzcash: String(jazzcash._id), meezan_bank: null })
      .expect(200);
    await deliver(makeOrder({ items: [daalLine(posRef, 1)], payment: { method: 'jazzcash' } }));

    expect(saved.body.data.connection.moneyAccounts).toEqual({
      cash_on_delivery: null,
      jazzcash: String(jazzcash._id),
      meezan_bank: null,
    });
    expect((await MoneyAccount.findById(jazzcash._id).lean()).balance).toBe(48000);
    expect(await MoneyAccount.exists({ name: 'Shop365 online' })).toBeNull();
    expect(await AuditLog.exists({ action: 'online_store.money_accounts' })).toBeTruthy();
  });

  it('refuses an inactive account, and is for the owner only', async () => {
    const owner = await connectedOwner();
    const manager = await loginAs('manager');
    const closed = await MoneyAccount.create({ name: 'Old bank', type: 'bank', isActive: false });
    const body = { cash_on_delivery: String(closed._id), jazzcash: null, meezan_bank: null };

    const refused = await api('put', '/online-store/money-accounts', owner.accessToken)
      .send(body)
      .expect(400);
    await api('put', '/online-store/money-accounts', manager.accessToken).send(body).expect(403);

    expect(refused.body.error.code).toBe('ACCOUNT_INVALID');
  });

  it('keeps the order held with a reason while its account is inactive, then tries again', async () => {
    const owner = await connectedOwner();
    const { product, posRef } = await linkedDaal(owner);
    const account = await MoneyAccount.create({ name: 'COD box', type: 'cash' });
    await api('put', '/online-store/money-accounts', owner.accessToken)
      .send({ cash_on_delivery: String(account._id), jazzcash: null, meezan_bank: null })
      .expect(200);
    await MoneyAccount.updateOne({ _id: account._id }, { isActive: false });
    const order = makeOrder({ items: [daalLine(posRef, 1)] });

    const first = await deliver(order);
    const waiting = await OnlineOrder.findOne({ shop365Id: order.id }).lean();
    await MoneyAccount.updateOne({ _id: account._id }, { isActive: true });
    const second = await pullOrders();

    expect(first.sales).toEqual({ made: 0, failed: 1 });
    expect(waiting).toMatchObject({ sale: null, saleError: { code: 'ONLINE_ACCOUNT_INACTIVE' } });
    expect(second.sales).toEqual({ made: 1, failed: 0 });
    expect(await shopQuantity(product._id)).toBe(2500);
    const listed = await api('get', '/online-orders?view=delivered', owner.accessToken).expect(200);
    expect(listed.body.data.orders[0]).toMatchObject({
      sale: { invoiceNo: expect.stringMatching(/^INV-/) },
      saleError: null,
    });
  });
});

describe('online sales at the till and in reports', () => {
  async function onlineSale() {
    const owner = await connectedOwner();
    const { posRef } = await linkedDaal(owner);
    const order = makeOrder({ items: [daalLine(posRef, 1)] });
    await deliver(order);
    return { owner, order, sale: await Sale.findOne({ channel: 'online' }).lean() };
  }

  it('cannot be voided or returned at the till', async () => {
    const { owner, sale } = await onlineSale();

    const voided = await api('post', `/sales/${sale._id}/void`, owner.accessToken)
      .send({ reason: 'Test' })
      .expect(409);
    const returned = await api('post', `/sales/${sale._id}/returns`, owner.accessToken)
      .send({ items: [{ lineId: String(sale.items[0]._id), quantity: 1000, restock: true }], reason: 'Test' })
      .expect(409);

    expect(voided.body.error.code).toBe('ONLINE_SALE_LOCKED');
    expect(returned.body.error.code).toBe('ONLINE_SALE_LOCKED');
  });

  it('filters the sales list by channel and finds the Shop365 order number', async () => {
    const { owner, order, sale } = await onlineSale();
    const list = (query) => api('get', `/sales?${query}`, owner.accessToken).expect(200);

    const online = await list('channel=online');
    const till = await list('channel=till');
    const found = await list(`search=${order.number.toLowerCase()}`);
    const detail = await api('get', `/sales/${sale._id}`, owner.accessToken).expect(200);

    expect(online.body.data.sales).toMatchObject([
      { channel: 'online', onlineNumber: order.number, paymentMethod: 'online' },
    ]);
    expect(till.body.data.sales).toEqual([]);
    expect(found.body.data.sales).toHaveLength(1);
    expect(detail.body.data.sale).toMatchObject({
      channel: 'online',
      online: { number: order.number, paymentMethod: 'cash_on_delivery', accountName: 'Shop365 online' },
    });
  });

  it('shows Shop and Online side by side in the sales summary', async () => {
    // Today, the default range: the sale is dated when Shop365 delivered it, a moment ago.
    const { owner } = await onlineSale();
    const report = (path) => api('get', `/reports/${path}`, owner.accessToken).expect(200);

    const all = await report('sales-summary');
    const tillOnly = await report('sales-summary?channel=till');
    const top = await report('top-products?channel=online');

    expect(all.body.data.summary).toMatchObject({ saleCount: 1, netSales: 48000 });
    expect(all.body.data.byChannel).toEqual([
      { channel: 'till', saleCount: 0, netSales: 0, refunds: 0, grossProfit: 0 },
      { channel: 'online', saleCount: 1, netSales: 48000, refunds: 0, grossProfit: 8000 },
    ]);
    expect(all.body.data.byCashier).toEqual([]);
    expect(tillOnly.body.data.summary.saleCount).toBe(0);
    expect(top.body.data.products).toMatchObject([{ name: 'Daal Mash', revenue: 48000 }]);
  });
});
