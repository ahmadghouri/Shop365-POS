const request = require('supertest');
const { Types } = require('mongoose');
const { createApp } = require('../../src/app');
const { AuditLog } = require('../../src/models/AuditLog');
const { OnlineConnection } = require('../../src/models/OnlineConnection');
const { OnlineLink } = require('../../src/models/OnlineLink');
const { OnlineOrder } = require('../../src/models/OnlineOrder');
const { Stock } = require('../../src/models/Stock');
const { User } = require('../../src/models/User');
const { pushStock, onlineQuantity } = require('../../src/services/online-sync.service');
const { createFakeShop365, sampleProducts } = require('../../scripts/fake-shop365');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

// Ids of the fake Shop365's sample products (scripts/fake-shop365.js).
const SOAP = '6750a1b2c3d4e5f6a7b8c901';
const DAAL = '6750a1b2c3d4e5f6a7b8c902';
const DAAL_500G = '6750a1b2c3d4e5f6a7b8c903';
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
  });
});

const loginAs = (role) => createUserAndLogin(app, { role, email: `${role}@example.com` });

const call = (method, path, token) =>
  request(app)[method](`/api/online-links${path}`).set('Authorization', `Bearer ${token}`);

/** The owner, signed in, with this POS connected to the fake Shop365. */
async function connectedOwner() {
  const owner = await loginAs('super_admin');
  await request(app)
    .put('/api/online-store')
    .set('Authorization', `Bearer ${owner.accessToken}`)
    .send({ url: shopUrl, key: fake.key })
    .expect(200);
  return owner;
}

const daalLink = (unitId, overrides = {}) => ({
  unitId,
  shop365ProductId: DAAL,
  shop365SizeId: DAAL_1KG,
  title: 'Daal Mash',
  sizeName: '1 kg',
  ...overrides,
});

/** Daal Mash (by weight) with 3.5 kg in the shop, and the id of its "1 kg" unit. */
async function daalWithStock(shop = 3500) {
  const product = await createProduct({ stock: { shop, warehouse: 10_000 } });
  const unitId = String(product.units.find((unit) => unit.label === '1 kg')._id);
  return { product, unitId };
}

const link = (token, productId, body) => call('put', `/products/${productId}`, token).send(body);

const fakeTarget = (productId, sizeId = null) => {
  const product = fake.state.products.find((candidate) => candidate.id === productId);
  return sizeId ? product.sizes.find((size) => size.id === sizeId) : product;
};

describe('access', () => {
  it('is closed to cashiers and, until the owner turns it on, to managers', async () => {
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');

    await call('get', '/shop365-products', cashier.accessToken).expect(403);
    const refused = await call('get', '/shop365-products', manager.accessToken).expect(403);

    expect(refused.body.error.code).toBe('PERMISSION_DENIED');
  });

  it('opens to a manager with the online store switched on', async () => {
    await connectedOwner();
    const manager = await loginAs('manager');
    await User.updateOne({ _id: manager.user.id }, { grantedPermissions: ['onlineOrders'] });

    await call('get', '/shop365-products', manager.accessToken).expect(200);
  });
});

describe('GET /api/online-links/shop365-products', () => {
  it('lists the Shop365 products and sizes in POS names', async () => {
    const owner = await connectedOwner();

    const response = await call('get', '/shop365-products', owner.accessToken).expect(200);

    expect(response.body.data.products).toHaveLength(2);
    expect(response.body.data.products[1]).toEqual({
      id: DAAL,
      title: 'Daal Mash',
      isActive: true,
      price: 48000,
      sku: null,
      barcode: null,
      posRef: null,
      trackStock: false,
      stockQuantity: null,
      sizes: [
        expect.objectContaining({ id: DAAL_500G, name: '500 g', price: 24000 }),
        expect.objectContaining({ id: DAAL_1KG, name: '1 kg', price: 48000 }),
      ],
    });
  });

  it('asks to connect first', async () => {
    const owner = await loginAs('super_admin');

    const response = await call('get', '/shop365-products', owner.accessToken).expect(409);

    expect(response.body.error.code).toBe('NOT_CONNECTED');
  });

  it('explains a Shop365 problem', async () => {
    const owner = await connectedOwner();
    fake.state.connection = 'paused';

    const response = await call('get', '/shop365-products', owner.accessToken).expect(502);

    expect(response.body.error.code).toBe('POS_CONNECTION_PAUSED');
  });
});

describe('PUT /api/online-links/products/:productId', () => {
  it('links a size on Shop365 first, then keeps the link with its online quantity', async () => {
    const owner = await connectedOwner();
    const { product, unitId } = await daalWithStock();

    const response = await link(owner.accessToken, product.id, daalLink(unitId, { buffer: 500 }))
      .expect(200);

    expect(fake.state.linkCalls).toEqual([
      {
        links: [
          {
            product_id: DAAL,
            size_id: DAAL_1KG,
            pos_ref: `${product.id}:${unitId}`,
            track_stock: true,
          },
        ],
      },
    ]);
    expect(response.body.data.links).toEqual([
      {
        id: expect.any(String),
        productId: product.id,
        unitId,
        shop365: { productId: DAAL, sizeId: DAAL_1KG, title: 'Daal Mash', sizeName: '1 kg' },
        sellOnline: true,
        buffer: 500,
        fixedQuantity: null,
        // (3500 g in the shop - 500 g kept) / 1 kg
        onlineQuantity: 3,
        sentQuantity: null,
        sentAt: null,
        syncError: null,
      },
    ]);
    const entry = await AuditLog.findOne({ action: 'online_store.link' }).lean();
    expect(entry).toMatchObject({ entityType: 'product', entityLabel: 'Daal Mash' });
  });

  it('links one piece of a piece product, but asks a weight product for a size', async () => {
    const owner = await connectedOwner();
    const soap = await createProduct({ name: 'Lux Soap', unitType: 'piece', stock: { shop: 7 } });
    const { product: daal } = await daalWithStock();

    const soapLink = { unitId: null, shop365ProductId: SOAP, shop365SizeId: null, title: 'Lux Soap' };
    const linked = await link(owner.accessToken, soap.id, soapLink).expect(200);
    const refused = await link(owner.accessToken, daal.id, { ...soapLink, shop365ProductId: DAAL })
      .expect(400);

    expect(linked.body.data.links[0]).toMatchObject({ unitId: null, onlineQuantity: 7 });
    expect(refused.body.error.code).toBe('UNIT_REQUIRED');
  });

  it('refuses a Shop365 item already linked to another product, without asking Shop365', async () => {
    const owner = await connectedOwner();
    const { product, unitId } = await daalWithStock();
    await link(owner.accessToken, product.id, daalLink(unitId)).expect(200);
    const other = await createProduct({ name: 'Daal Chana' });
    const otherUnit = String(other.units[2]._id);

    const response = await link(owner.accessToken, other.id, daalLink(otherUnit)).expect(409);

    expect(response.body.error).toMatchObject({
      code: 'SHOP365_ITEM_LINKED',
      message: 'This Shop365 item is already linked to Daal Mash',
    });
    expect(fake.state.linkCalls).toHaveLength(1);
  });

  it('moves a link to another Shop365 item in one call, and changes rules without Shop365', async () => {
    const owner = await connectedOwner();
    const { product, unitId } = await daalWithStock();
    await link(owner.accessToken, product.id, daalLink(unitId)).expect(200);

    await link(owner.accessToken, product.id, daalLink(unitId, { shop365SizeId: DAAL_500G }))
      .expect(200);
    const rules = await link(
      owner.accessToken,
      product.id,
      daalLink(unitId, { shop365SizeId: DAAL_500G, sellOnline: false, fixedQuantity: 2 }),
    ).expect(200);

    expect(fake.state.linkCalls).toHaveLength(2);
    expect(fake.state.linkCalls[1].links).toEqual([
      { product_id: DAAL, size_id: DAAL_1KG, pos_ref: null, track_stock: false },
      { product_id: DAAL, size_id: DAAL_500G, pos_ref: `${product.id}:${unitId}`, track_stock: true },
    ]);
    expect(rules.body.data.links[0]).toMatchObject({ sellOnline: false, onlineQuantity: 0 });
    expect(await OnlineLink.countDocuments()).toBe(1);
  });

  it('keeps nothing when Shop365 does not know the item', async () => {
    const owner = await connectedOwner();
    const { product, unitId } = await daalWithStock();

    const response = await link(
      owner.accessToken,
      product.id,
      daalLink(unitId, { shop365SizeId: '6750a1b2c3d4e5f6a7b8c9ff' }),
    ).expect(409);

    expect(response.body.error.code).toBe('PRODUCT_NOT_FOUND');
    expect(await OnlineLink.countDocuments()).toBe(0);
  });

  it('rejects a bad body', async () => {
    const owner = await connectedOwner();
    const { product, unitId } = await daalWithStock();

    const response = await link(owner.accessToken, product.id, daalLink(unitId, { buffer: -1 }))
      .expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(fake.state.linkCalls).toHaveLength(0);
  });
});

describe('DELETE /api/online-links/:linkId', () => {
  it('stops stock tracking on Shop365 and forgets the link', async () => {
    const owner = await connectedOwner();
    const { product, unitId } = await daalWithStock();
    const linked = await link(owner.accessToken, product.id, daalLink(unitId)).expect(200);

    const response = await call('delete', `/${linked.body.data.links[0].id}`, owner.accessToken)
      .expect(200);

    expect(response.body.data.links).toEqual([]);
    expect(fake.state.linkCalls[1].links).toEqual([
      { product_id: DAAL, size_id: DAAL_1KG, pos_ref: null, track_stock: false },
    ]);
    expect(fakeTarget(DAAL, DAAL_1KG).track_stock).toBe(false);
    expect(await AuditLog.countDocuments({ action: 'online_store.unlink' })).toBe(1);
  });

  /** An online order with one line of this product and size. */
  const openOrder = (product, unitId, overrides = {}) =>
    OnlineOrder.create({
      shop365Id: 'order-1',
      number: 'S365-AAA111',
      status: 'confirmed',
      placedAt: new Date(),
      remoteUpdatedAt: new Date(),
      total: 96_000,
      items: [
        {
          shop365ItemId: 'item-1',
          shop365ProductId: DAAL,
          quantity: 2,
          unitPrice: 48_000,
          lineTotal: 96_000,
          product: product._id,
          unit: unitId,
          baseQuantity: 2000,
        },
      ],
      ...overrides,
    });

  it('keeps the link while an order with that item is open', async () => {
    const owner = await connectedOwner();
    const { product, unitId } = await daalWithStock();
    const linked = await link(owner.accessToken, product.id, daalLink(unitId)).expect(200);
    await openOrder(product, unitId);

    const removed = await call('delete', `/${linked.body.data.links[0].id}`, owner.accessToken)
      .expect(409);
    const moved = await link(owner.accessToken, product.id, daalLink(unitId, { shop365SizeId: DAAL_500G }))
      .expect(409);
    const rules = await link(owner.accessToken, product.id, daalLink(unitId, { buffer: 500 }))
      .expect(200);

    expect(removed.body.error).toMatchObject({
      code: 'LINK_IN_OPEN_ORDER',
      message:
        'Shop365 order S365-AAA111 with this item is still open. Change the link after it is delivered or cancelled.',
    });
    expect(moved.body.error.code).toBe('LINK_IN_OPEN_ORDER');
    expect(rules.body.data.links[0]).toMatchObject({ buffer: 500 });
    // Shop365 was asked only for the first link.
    expect(fake.state.linkCalls).toHaveLength(1);
    expect(await OnlineLink.countDocuments()).toBe(1);
  });

  it('lets the link go once the order is cancelled or a sale', async () => {
    const owner = await connectedOwner();
    const { product, unitId } = await daalWithStock();
    const linked = await link(owner.accessToken, product.id, daalLink(unitId)).expect(200);
    await openOrder(product, unitId, { status: 'cancelled' });
    await openOrder(product, unitId, {
      shop365Id: 'order-2',
      status: 'delivered',
      sale: new Types.ObjectId(),
    });

    await call('delete', `/${linked.body.data.links[0].id}`, owner.accessToken).expect(200);

    expect(await OnlineLink.countDocuments()).toBe(0);
  });
});

describe('stock push', () => {
  async function linkedDaal(overrides) {
    const owner = await connectedOwner();
    const { product, unitId } = await daalWithStock();
    await link(owner.accessToken, product.id, daalLink(unitId, overrides)).expect(200);
    return { owner, product };
  }

  it('sends changed numbers only, and again after a stock change', async () => {
    const { product } = await linkedDaal();

    const first = await pushStock();
    const second = await pushStock();
    await Stock.updateOne({ product: product._id, location: 'shop' }, { quantity: 1200 });
    const third = await pushStock();

    expect([first.sent, second.sent, third.sent]).toEqual([1, 0, 1]);
    expect(fake.state.stockPushes.map((push) => push.items)).toEqual([
      [{ product_id: DAAL, size_id: DAAL_1KG, stock_quantity: 3 }],
      [{ product_id: DAAL, size_id: DAAL_1KG, stock_quantity: 1 }],
    ]);
    expect(fake.state.stockPushes[0]).toMatchObject({
      sync_id: expect.any(String),
      orders_seen_until: null,
    });
    expect(fakeTarget(DAAL, DAAL_1KG).stock_quantity).toBe(1);
    const stored = await OnlineConnection.findOne().lean();
    expect(stored.lastStockPush).toMatchObject({ ok: true, code: null, sent: 1 });
  });

  it('marks an item Shop365 no longer tracks and stops sending it', async () => {
    await linkedDaal();
    fakeTarget(DAAL, DAAL_1KG).track_stock = false;

    await pushStock();
    const again = await pushStock({ all: true });

    expect((await OnlineLink.findOne().lean()).syncError).toBe('ITEM_NOT_TRACKED');
    expect(again.sent).toBe(0);
    expect(fake.state.stockPushes).toHaveLength(1);
  });

  it('keeps a Shop365 problem for the owner and sends again later', async () => {
    const { owner } = await linkedDaal();
    fake.state.connection = 'paused';

    const failed = await pushStock();
    fake.state.connection = 'allowed';
    const view = await request(app)
      .get('/api/online-store')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const retried = await pushStock();

    expect(failed).toEqual({ ok: false, code: 'POS_CONNECTION_PAUSED', sent: 0 });
    expect(view.body.data.connection.lastStockPush).toMatchObject({
      ok: false,
      code: 'POS_CONNECTION_PAUSED',
      message: 'The Shop365 admin has switched off POS for this shop.',
    });
    expect(retried.sent).toBe(1);
  });

  it('does nothing without a connection', async () => {
    expect(await pushStock()).toEqual({ ok: false, code: 'NOT_CONNECTED', sent: 0 });
  });

  it('sends everything on "send now"', async () => {
    const { owner } = await linkedDaal();
    await pushStock();

    const response = await call('post', '/push', owner.accessToken).expect(200);

    expect(response.body.data.result).toEqual({ ok: true, code: null, sent: 1 });
    expect(fake.state.stockPushes).toHaveLength(2);
  });
});

describe('onlineQuantity', () => {
  const product = { isActive: true, unitType: 'piece', units: [{ _id: 'u1', quantity: 6 }] };
  const base = { unit: null, sellOnline: true, buffer: 0, fixedQuantity: null };

  it.each([
    ['whole pieces', base, 17, 17],
    ['less the buffer', { ...base, buffer: 2 }, 17, 15],
    ['whole packs', { ...base, unit: 'u1' }, 17, 2],
    ['never below 0', { ...base, buffer: 20 }, 17, 0],
    ['capped by the fixed number', { ...base, fixedQuantity: 5 }, 17, 5],
    ['not raised by the fixed number', { ...base, fixedQuantity: 50 }, 17, 17],
    ['0 when selling online is off', { ...base, sellOnline: false }, 17, 0],
    ['0 for a removed size', { ...base, unit: 'gone' }, 17, 0],
    ['0 after a sale past the stock', base, -3, 0],
  ])('%s', (_, linkFields, shopQuantity, expected) => {
    expect(onlineQuantity(linkFields, product, shopQuantity)).toBe(expected);
  });

  it('is 0 for an inactive or missing product', () => {
    expect(onlineQuantity(base, { ...product, isActive: false }, 9)).toBe(0);
    expect(onlineQuantity(base, null, 9)).toBe(0);
  });
});
