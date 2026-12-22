const request = require('supertest');
const { createApp } = require('../../src/app');
const { AuditLog } = require('../../src/models/AuditLog');
const { OnlineConnection } = require('../../src/models/OnlineConnection');
const { OnlineOrder } = require('../../src/models/OnlineOrder');
const { User } = require('../../src/models/User');
const { pullOrders } = require('../../src/services/online-order.service');
const { pushStock, syncOnce } = require('../../src/services/online-sync.service');
const {
  createFakeShop365,
  sampleProducts,
  sampleRiders,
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
    riders: sampleRiders(),
    riderCalls: [],
  });
});

const loginAs = (role) => createUserAndLogin(app, { role, email: `${role}@example.com` });

const call = (method, path, token) =>
  request(app)[method](`/api/online-orders${path}`).set('Authorization', `Bearer ${token}`);

async function connectedOwner() {
  const owner = await loginAs('super_admin');
  await request(app)
    .put('/api/online-store')
    .set('Authorization', `Bearer ${owner.accessToken}`)
    .send({ url: shopUrl, key: fake.key })
    .expect(200);
  return owner;
}

/** Daal Mash with 3.5 kg in the shop, its "1 kg" unit linked to the Shop365 1 kg size. */
async function linkedDaal(owner) {
  const product = await createProduct({ stock: { shop: 3500 } });
  const unitId = String(product.units.find((unit) => unit.label === '1 kg')._id);
  await request(app)
    .put(`/api/online-links/products/${product.id}`)
    .set('Authorization', `Bearer ${owner.accessToken}`)
    .send({ unitId, shop365ProductId: DAAL, shop365SizeId: DAAL_1KG, title: 'Daal Mash', sizeName: '1 kg' })
    .expect(200);
  return { product, posRef: `${product.id}:${unitId}` };
}

/** What Shop365 now offers of Daal Mash 1 kg. */
const shop365Stock = () =>
  fake.state.products
    .find((product) => product.id === DAAL)
    .sizes.find((size) => size.id === DAAL_1KG).stock_quantity;

const daalOrder = (posRef, quantity = 2, fields = {}) =>
  makeOrder({
    items: [
      {
        product_id: DAAL,
        size_id: DAAL_1KG,
        title: 'Daal Mash',
        size_name: '1 kg',
        pos_ref: posRef,
        quantity,
        unit_price_paisa: 48000,
      },
    ],
    ...fields,
  });

describe('access', () => {
  it('is closed to cashiers and to managers without the online store switch', async () => {
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');

    await call('get', '', cashier.accessToken).expect(403);
    await call('get', '', manager.accessToken).expect(403);
    await User.updateOne({ _id: manager.user.id }, { grantedPermissions: ['onlineOrders'] });
    await call('get', '', manager.accessToken).expect(200);
  });
});

describe('pulling orders', () => {
  it('stores new orders with their POS product, size and base units', async () => {
    const owner = await connectedOwner();
    const { product, posRef } = await linkedDaal(owner);
    fake.state.orders.push(
      daalOrder(posRef),
      makeOrder({ items: [{ product_id: 'x', quantity: 1, unit_price_paisa: 500, title: 'Unlinked' }] }),
    );

    const result = await pullOrders();
    const response = await call('get', '', owner.accessToken).expect(200);

    expect(result).toEqual({ ok: true, code: null, received: 2, sales: { made: 0, failed: 0 } });
    expect(response.body.data.newCount).toBe(2);
    const daal = response.body.data.orders.find((order) => order.items[0].title === 'Daal Mash');
    expect(daal).toMatchObject({
      number: expect.stringMatching(/^S365-/),
      status: 'pending',
      customer: { name: 'Bilal', phone: '03001234567', address: 'House 12, Model Town, Lahore' },
      total: 106000,
      paymentMethod: 'cash_on_delivery',
      items: [
        {
          title: 'Daal Mash',
          sizeName: '1 kg',
          quantity: 2,
          unitPrice: 48000,
          lineTotal: 96000,
          extras: [],
          productId: product.id,
          linked: true,
        },
      ],
    });
    const stored = await OnlineOrder.findOne({ shop365Id: fake.state.orders[0].id }).lean();
    expect(stored.items[0].baseQuantity).toBe(2000);
    const unlinked = response.body.data.orders.find((order) => order.items[0].title === 'Unlinked');
    expect(unlinked.items[0]).toMatchObject({ productId: null, linked: false });
  });

  it('continues from the saved cursor and keeps the newest copy', async () => {
    const owner = await connectedOwner();
    const { posRef } = await linkedDaal(owner);
    const order = daalOrder(posRef);
    fake.state.orders.push(order);
    await pullOrders();

    moveOrder(order, 'picked_up');
    await pullOrders();
    const cursor = (await OnlineConnection.findOne().lean()).orderCursor;
    const second = fake.state.requests.filter((r) => r.path === '/api/pos/v1/orders');

    expect((await OnlineOrder.findOne().lean()).status).toBe('picked_up');
    expect(cursor).toEqual({ updatedSince: order.updated_at, afterId: order.id });
    expect(second).toHaveLength(2);
  });

  it('keeps a Shop365 problem for the owner', async () => {
    await connectedOwner();
    fake.state.connection = 'paused';

    expect(await pullOrders()).toEqual({
      ok: false,
      code: 'POS_CONNECTION_PAUSED',
      received: 0,
      sales: { made: 0, failed: 0 },
    });
    expect((await OnlineConnection.findOne().lean()).lastOrderPull).toMatchObject({
      ok: false,
      code: 'POS_CONNECTION_PAUSED',
    });
  });
});

describe('held stock', () => {
  it('holds open orders in the online quantity until they are cancelled', async () => {
    const owner = await connectedOwner();
    const { posRef } = await linkedDaal(owner);
    const order = daalOrder(posRef, 2);
    fake.state.orders.push(order);

    // 3500 g: 3 x 1 kg. The order was created at `orders_seen_until`, so Shop365 takes it
    // off itself and the POS does not: 3 - 2 = 1 on Shop365, not 3 - 2 - 2.
    await syncOnce();
    const first = shop365Stock();
    // The cursor moved past the order: now the POS holds it and sends 1; Shop365 keeps 1.
    await syncOnce();
    const second = shop365Stock();
    moveOrder(order, 'cancelled', { cancel_reason: 'Customer asked' });
    await syncOnce();

    expect(fake.state.stockPushes.map((push) => push.items[0].stock_quantity)).toEqual([3, 1, 3]);
    expect(fake.state.stockPushes[0].orders_seen_until).toBe(order.created_at);
    expect([first, second, shop365Stock()]).toEqual([1, 1, 3]);
  });

  it('stops holding a delivered order once it is a sale, which took the stock', async () => {
    const owner = await connectedOwner();
    const { posRef } = await linkedDaal(owner);
    const order = daalOrder(posRef, 1);
    fake.state.orders.push(order);
    await syncOnce();
    await syncOnce();

    moveOrder(order, 'delivered');
    await syncOnce();

    // 3500 g with 1 kg ordered: 2 on Shop365 all along. Delivered: the sale took 1 kg and
    // nothing is held, still 2, so nothing is sent again.
    expect(fake.state.stockPushes.map((push) => push.items[0].stock_quantity)).toEqual([3, 2]);
    expect(shop365Stock()).toBe(2);
    expect((await OnlineOrder.findOne().lean()).sale).not.toBeNull();
  });
});

describe('POST /api/online-orders/:orderId/status', () => {
  async function pulledOrder() {
    const owner = await connectedOwner();
    const { posRef } = await linkedDaal(owner);
    fake.state.orders.push(daalOrder(posRef));
    await pullOrders();
    const order = await OnlineOrder.findOne().lean();
    return { owner, orderId: String(order._id), remote: fake.state.orders[0] };
  }

  it('accepts, then packs, through Shop365, with the audit log', async () => {
    const { owner, orderId, remote } = await pulledOrder();

    const accepted = await call('post', `/${orderId}/status`, owner.accessToken)
      .send({ status: 'confirmed' })
      .expect(200);
    const packing = await call('post', `/${orderId}/status`, owner.accessToken)
      .send({ status: 'preparing' })
      .expect(200);

    expect(accepted.body.data.order.status).toBe('confirmed');
    expect(packing.body.data.order.status).toBe('preparing');
    expect(fake.state.statusCalls).toEqual([
      { id: remote.id, status: 'confirmed' },
      { id: remote.id, status: 'preparing' },
    ]);
    const actions = (await AuditLog.find().sort({ createdAt: 1 }).lean()).map((entry) => entry.action);
    expect(actions).toEqual(
      expect.arrayContaining(['online_order.accept', 'online_order.packing']),
    );
  });

  it('rejects with a reason, and needs one', async () => {
    const { owner, orderId, remote } = await pulledOrder();

    await call('post', `/${orderId}/status`, owner.accessToken)
      .send({ status: 'cancelled' })
      .expect(400);
    const rejected = await call('post', `/${orderId}/status`, owner.accessToken)
      .send({ status: 'cancelled', reason: ' Out of stock ' })
      .expect(200);

    expect(rejected.body.data.order).toMatchObject({ status: 'cancelled', cancelReason: 'Out of stock' });
    expect(fake.state.statusCalls).toEqual([
      { id: remote.id, status: 'cancelled', reason: 'Out of stock' },
    ]);
  });

  it('explains an order that moved on, and stores where it is now', async () => {
    const { owner, orderId, remote } = await pulledOrder();
    moveOrder(remote, 'picked_up');

    const response = await call('post', `/${orderId}/status`, owner.accessToken)
      .send({ status: 'confirmed' })
      .expect(409);

    expect(response.body.error).toMatchObject({
      code: 'ORDER_STATUS_NOT_ALLOWED',
      message: 'This order is already with the rider',
    });
    expect((await OnlineOrder.findById(orderId).lean()).status).toBe('picked_up');
  });

  it('counts a retry that already took effect as done', async () => {
    const { owner, orderId, remote } = await pulledOrder();
    moveOrder(remote, 'confirmed');

    const response = await call('post', `/${orderId}/status`, owner.accessToken)
      .send({ status: 'confirmed' })
      .expect(200);

    expect(response.body.data.order.status).toBe('confirmed');
  });

  // Shop365 lists a change only once it settled: these moves are not in the next pull yet.
  it('shows where a refused order is now before Shop365 lists the change', async () => {
    const { owner, orderId, remote } = await pulledOrder();
    remote.status = 'picked_up';

    await call('post', `/${orderId}/status`, owner.accessToken)
      .send({ status: 'cancelled', reason: 'Late' })
      .expect(409);

    expect((await OnlineOrder.findById(orderId).lean()).status).toBe('picked_up');
  });

  it('shows a retry that already took effect before Shop365 lists it', async () => {
    const { owner, orderId, remote } = await pulledOrder();
    remote.status = 'confirmed';

    const response = await call('post', `/${orderId}/status`, owner.accessToken)
      .send({ status: 'confirmed' })
      .expect(200);

    expect(response.body.data.order.status).toBe('confirmed');
  });

  it('leaves "delivered" to the pull, which brings the whole order for its sale', async () => {
    const { owner, orderId, remote } = await pulledOrder();
    remote.status = 'delivered';

    await call('post', `/${orderId}/status`, owner.accessToken)
      .send({ status: 'confirmed' })
      .expect(409);

    const order = await OnlineOrder.findById(orderId).lean();
    expect(order).toMatchObject({ status: 'pending', sale: null });
  });
});

describe('riders', () => {
  const ASIF = '6750a1b2c3d4e5f6a7c00001';
  const KAMRAN = '6750a1b2c3d4e5f6a7c00002';

  async function orderIn(status) {
    const owner = await connectedOwner();
    const { posRef } = await linkedDaal(owner);
    fake.state.orders.push(daalOrder(posRef, 2, { status }));
    await pullOrders();
    const order = await OnlineOrder.findOne().lean();
    return { owner, orderId: String(order._id), remote: fake.state.orders[0] };
  }

  it("lists the shop's Shop365 riders", async () => {
    const owner = await connectedOwner();

    const response = await call('get', '/riders', owner.accessToken).expect(200);

    expect(response.body.data.riders).toEqual([
      { shop365Id: ASIF, name: 'Asif', phone: '03001111111', isOnline: true, busy: false },
      { shop365Id: KAMRAN, name: 'Kamran', phone: '03002222222', isOnline: false, busy: false },
    ]);
  });

  it('gives a packing order to a rider, stores the rider and writes the audit log', async () => {
    const { owner, orderId, remote } = await orderIn('preparing');

    const response = await call('post', `/${orderId}/rider`, owner.accessToken)
      .send({ riderId: ASIF })
      .expect(200);

    expect(response.body.data.order).toMatchObject({
      status: 'preparing',
      deliveryMode: 'restaurant',
      rider: { shop365Id: ASIF, name: 'Asif', phone: '03001111111', stage: 'accepted' },
    });
    expect(fake.state.riderCalls).toEqual([{ id: remote.id, action: 'rider', rider_id: ASIF }]);
    const audit = await AuditLog.findOne({ action: 'online_order.rider' }).lean();
    expect(audit.changes).toEqual([expect.objectContaining({ field: 'rider', from: null, to: 'Asif' })]);
  });

  it("shows Shop365's reason when the rider is refused", async () => {
    const { owner, orderId } = await orderIn('preparing');

    const response = await call('post', `/${orderId}/rider`, owner.accessToken)
      .send({ riderId: KAMRAN })
      .expect(409);

    expect(response.body.error).toMatchObject({
      code: 'RIDER_NOT_ALLOWED',
      message: 'Kamran is offline right now. Assign another rider.',
    });
    expect((await OnlineOrder.findById(orderId).lean()).rider).toBeNull();
  });

  it('checks the rider id', async () => {
    const { owner, orderId } = await orderIn('preparing');

    await call('post', `/${orderId}/rider`, owner.accessToken).send({ riderId: 'x' }).expect(400);
    await call('post', `/${orderId}/rider`, owner.accessToken).send({}).expect(400);
    expect(fake.state.riderCalls).toEqual([]);
  });

  it('sends an order to the Shop365 riders', async () => {
    const { owner, orderId, remote } = await orderIn('confirmed');

    const response = await call('post', `/${orderId}/send-to-platform`, owner.accessToken)
      .send()
      .expect(200);

    expect(response.body.data.order).toMatchObject({ deliveryMode: 'platform', rider: null });
    expect(fake.state.riderCalls).toEqual([{ id: remote.id, action: 'send-to-platform' }]);
    const audit = await AuditLog.findOne({ action: 'online_order.platform' }).lean();
    expect(audit.changes).toEqual([
      expect.objectContaining({ field: 'rider', from: null, to: 'Shop365 riders' }),
    ]);
  });

  it('refuses to send an order that is already on the way, and stores where it is', async () => {
    const { owner, orderId, remote } = await orderIn('preparing');
    moveOrder(remote, 'out_for_delivery');

    const response = await call('post', `/${orderId}/send-to-platform`, owner.accessToken)
      .send()
      .expect(409);

    expect(response.body.error.code).toBe('ORDER_STATUS_NOT_ALLOWED');
    expect((await OnlineOrder.findById(orderId).lean()).status).toBe('out_for_delivery');
  });

  it('is closed to cashiers', async () => {
    const cashier = await loginAs('cashier');

    await call('get', '/riders', cashier.accessToken).expect(403);
  });
});

describe('stock push without orders pulled', () => {
  it('still sends null as orders_seen_until', async () => {
    const owner = await connectedOwner();
    await linkedDaal(owner);

    await pushStock();

    expect(fake.state.stockPushes[0].orders_seen_until).toBeNull();
  });
});
