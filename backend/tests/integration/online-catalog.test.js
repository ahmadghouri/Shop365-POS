const request = require('supertest');
const { createApp } = require('../../src/app');
const { AuditLog } = require('../../src/models/AuditLog');
const { OnlineCatalogItem } = require('../../src/models/OnlineCatalogItem');
const { OnlineLink } = require('../../src/models/OnlineLink');
const { Product } = require('../../src/models/Product');
const { User } = require('../../src/models/User');
const { pushCatalog } = require('../../src/services/online-catalog.service');
const { pushStock } = require('../../src/services/online-sync.service');
const { createFakeShop365, sampleProducts } = require('../../scripts/fake-shop365');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createCategory, createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

// Daal Mash on the fake Shop365, with its "1 kg" size (scripts/fake-shop365.js).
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
    catalogCalls: [],
  });
});

const loginAs = (role) => createUserAndLogin(app, { role, email: `${role}@example.com` });

const call = (method, path, token) =>
  request(app)[method](`/api/online-links${path}`).set('Authorization', `Bearer ${token}`);

async function connectedOwner() {
  const owner = await loginAs('super_admin');
  await request(app)
    .put('/api/online-store')
    .set('Authorization', `Bearer ${owner.accessToken}`)
    .send({ url: shopUrl, key: fake.key })
    .expect(200);
  return owner;
}

/** Daal Mash (Rs 500/kg, units 250 g, 500 g, 1 kg) in a "Daal" category. */
async function daal(fields = {}) {
  const category = await createCategory({ name: 'Daal' });
  return createProduct({ category: category._id, stock: { shop: 3500 }, ...fields });
}

const tick = (token, productIds, enabled = true) =>
  call('put', '/catalog', token).send({ productIds: productIds.map(String), enabled });

const sentItems = () => fake.state.catalogCalls.flatMap((body) => body.items);

describe('PUT /api/online-links/catalog', () => {
  it('ticks products for Shop365 and records who did it', async () => {
    const owner = await connectedOwner();
    const product = await daal();

    const response = await tick(owner.accessToken, [product._id]).expect(200);

    expect(response.body.data.catalog).toEqual([
      expect.objectContaining({ productId: String(product._id), enabled: true, shop365ProductId: null }),
    ]);
    const shown = await call('get', `/catalog/products/${product._id}`, owner.accessToken).expect(200);
    expect(shown.body.data.catalog).toMatchObject({ enabled: true, syncError: null });
    const audit = await AuditLog.findOne({ action: 'online_store.catalog' }).lean();
    expect(audit).toMatchObject({ entityLabel: 'Daal Mash' });
  });

  it('shows an unticked product as not sent', async () => {
    const owner = await connectedOwner();
    const product = await daal();

    const response = await call('get', `/catalog/products/${product._id}`, owner.accessToken).expect(200);

    expect(response.body.data.catalog).toEqual({
      productId: String(product._id),
      enabled: false,
      shop365ProductId: null,
      sentAt: null,
      syncError: null,
    });
  });

  it('is closed to a manager without the online store switch, and checks the products', async () => {
    const owner = await connectedOwner();
    const manager = await loginAs('manager');
    const product = await daal();

    await tick(manager.accessToken, [product._id]).expect(403);
    await User.updateOne({ _id: manager.user.id }, { grantedPermissions: ['onlineOrders'] });
    await tick(manager.accessToken, [product._id]).expect(200);
    await tick(owner.accessToken, ['6750a1b2c3d4e5f6a7b8c9ff']).expect(404);
    await tick(owner.accessToken, []).expect(400);
  });
});

describe('pushCatalog', () => {
  it('creates the product on Shop365 with every unit, links the units and then sends their stock', async () => {
    const owner = await connectedOwner();
    const product = await daal();
    await tick(owner.accessToken, [product._id]).expect(200);

    const result = await pushCatalog();

    expect(result).toEqual({ ok: true, code: null, sent: 1 });
    expect(sentItems()).toEqual([
      {
        pos_product_ref: String(product._id),
        title: 'Daal Mash',
        type: 'Daal',
        is_active: true,
        sizes: product.units.map((unit) => ({
          pos_ref: `${product._id}:${unit._id}`,
          name: unit.label,
          price_paisa: { '250 g': 12_500, '500 g': 25_000, '1 kg': 50_000 }[unit.label],
          barcode: null,
        })),
      },
    ]);
    const made = fake.state.products.find((item) => item.pos_product_ref === String(product._id));
    expect(made).toMatchObject({ is_active: false, type: 'Daal' });

    const entry = await OnlineCatalogItem.findOne({ product: product._id }).lean();
    expect(entry).toMatchObject({ shop365ProductId: made.id, syncError: null });
    const links = await OnlineLink.find({ product: product._id }).lean();
    expect(links).toHaveLength(3);
    expect(links.every((link) => link.shop365.productId === made.id && link.sellOnline)).toBe(true);

    await pushStock();
    const oneKg = made.sizes.find((size) => size.name === '1 kg');
    expect(oneKg.stock_quantity).toBe(3);
  });

  it('sends a product again only when it changed', async () => {
    const owner = await connectedOwner();
    const product = await daal();
    await tick(owner.accessToken, [product._id]).expect(200);
    await pushCatalog();

    expect((await pushCatalog()).sent).toBe(0);
    await Product.updateOne({ _id: product._id }, { salePrice: 52_000 });
    expect((await pushCatalog()).sent).toBe(1);
    expect(sentItems().at(-1).sizes.map((size) => size.price_paisa)).toEqual([13_000, 26_000, 52_000]);
    expect((await pushCatalog({ all: true })).sent).toBe(1);
  });

  it('hides an unticked product on Shop365 and stops sending it', async () => {
    const owner = await connectedOwner();
    const product = await daal();
    await tick(owner.accessToken, [product._id]).expect(200);
    await pushCatalog();

    await tick(owner.accessToken, [product._id], false).expect(200);
    await pushCatalog();

    expect(sentItems().at(-1)).toMatchObject({ is_active: false });
  });

  it('never sends a product unticked before it was ever sent', async () => {
    const owner = await connectedOwner();
    const product = await daal();
    await tick(owner.accessToken, [product._id]).expect(200);
    await tick(owner.accessToken, [product._id], false).expect(200);

    expect((await pushCatalog()).sent).toBe(0);
    expect(fake.state.catalogCalls).toHaveLength(0);
  });

  it('updates the Shop365 product a unit is already linked to by hand', async () => {
    const owner = await connectedOwner();
    const product = await daal();
    const oneKg = product.units.find((unit) => unit.label === '1 kg');
    await call('put', `/products/${product._id}`, owner.accessToken)
      .send({ unitId: String(oneKg._id), shop365ProductId: DAAL, shop365SizeId: DAAL_1KG })
      .expect(200);
    await tick(owner.accessToken, [product._id]).expect(200);

    await pushCatalog();

    expect(sentItems()[0]).toMatchObject({ product_id: DAAL });
    expect(fake.state.products.filter((item) => item.title === 'Daal Mash')).toHaveLength(1);
    const handMade = fake.state.products.find((item) => item.id === DAAL);
    expect(handMade.sizes.find((size) => size.id === DAAL_1KG).price_paisa).toBe(50_000);
  });

  it('sends one piece for a piece product without units', async () => {
    const owner = await connectedOwner();
    const soap = await createProduct({ name: 'Lux', unitType: 'piece', salePrice: 15_000 });
    await tick(owner.accessToken, [soap._id]).expect(200);

    await pushCatalog();

    expect(sentItems()[0].sizes).toEqual([
      { pos_ref: `${soap._id}:piece`, name: '1 pc', price_paisa: 15_000, barcode: null },
    ]);
    const link = await OnlineLink.findOne({ product: soap._id }).lean();
    expect(link).toMatchObject({ unit: null, shop365: expect.objectContaining({ sizeId: null }) });
  });

  it('marks a weight product without units instead of sending it', async () => {
    const owner = await connectedOwner();
    const loose = await daal({ units: [] });
    await tick(owner.accessToken, [loose._id]).expect(200);

    const result = await pushCatalog();

    expect(result.sent).toBe(0);
    expect(await OnlineCatalogItem.findOne({ product: loose._id }).lean()).toMatchObject({
      syncError: 'NO_SALE_SIZES',
    });
  });

  it('keeps going when Shop365 cannot be reached, and says so', async () => {
    const owner = await connectedOwner();
    const product = await daal();
    await tick(owner.accessToken, [product._id]).expect(200);
    fake.state.connection = 'paused';

    const result = await pushCatalog();

    expect(result).toEqual({ ok: false, code: 'POS_CONNECTION_PAUSED', sent: 0 });
  });

  it('sends ticked products when asked to send now', async () => {
    const owner = await connectedOwner();
    const product = await daal();
    await tick(owner.accessToken, [product._id]).expect(200);

    const response = await call('post', '/push', owner.accessToken).expect(200);

    expect(response.body.data.catalog).toEqual({ ok: true, code: null, sent: 1 });
    expect(response.body.data.result.ok).toBe(true);
  });
});
