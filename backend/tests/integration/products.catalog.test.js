const request = require('supertest');
const { createApp } = require('../../src/app');
const { Stock } = require('../../src/models/Stock');
const { StockBatch } = require('../../src/models/StockBatch');
const { useTestDatabase } = require('../helpers/db');
const { MANAGER_PERMISSIONS, createUserAndLogin } = require('../helpers/auth');
const { createCategory, createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const DAY_MS = 24 * 60 * 60 * 1000;

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role) => createUserAndLogin(app, { role, email: `${role}@example.com` });

const getCatalog = async (token) => {
  const response = await authed('get', '/api/products/catalog', token).expect(200);
  return response.body.data.products;
};

/** EAN-13 check digit computed independently of the server code. */
function isValidEan13(code) {
  const digits = [...code].map(Number);
  const sum = digits.slice(0, 12).reduce((total, digit, i) => total + digit * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === digits[12];
}

describe('GET /api/products/catalog', () => {
  it.each(['cashier', 'manager', 'super_admin'])('is available to the %s role', async (role) => {
    const { accessToken } = await loginAs(role);

    expect(await getCatalog(accessToken)).toEqual([]);
  });

  it('lists active products of active categories by name, with till prices and no costs', async () => {
    const cashier = await loginAs('cashier');
    const category = await createCategory();
    const hidden = await createCategory({ isActive: false });
    const daal = await createProduct({
      category,
      name: 'daal Mash',
      sku: 'DM-1',
      scaleCode: 101,
      avgCost: 40_000,
      lastCost: 41_000,
      stock: { warehouse: 50_000, shop: 7250 },
      units: [
        { label: '500 g', quantity: 500 },
        { label: '1 kg', quantity: 1000, barcode: '1000-0001', priceOverride: 48_000 },
      ],
    });
    await createProduct({
      category,
      name: 'Atta',
      unitType: 'piece',
      salePrice: 12_000,
      shopOnly: true,
    });
    await createProduct({ category, name: 'Inactive product', isActive: false });
    await createProduct({ category: hidden, name: 'Product of inactive category' });

    const products = await getCatalog(cashier.accessToken);

    expect(products.map((product) => product.name)).toEqual(['Atta', 'daal Mash']);
    expect(products[0].shopOnly).toBe(true);
    expect(products[1]).toEqual({
      id: daal.id,
      name: 'daal Mash',
      sku: 'DM-1',
      categoryId: category.id,
      unitType: 'weight',
      shopOnly: false,
      salePrice: 50_000,
      units: [
        {
          id: String(daal.units[0]._id),
          label: '500 g',
          quantity: 500,
          barcode: null,
          extraBarcodes: [],
          priceOverride: null,
          price: 25_000,
        },
        {
          id: String(daal.units[1]._id),
          label: '1 kg',
          quantity: 1000,
          barcode: '1000-0001',
          extraBarcodes: [],
          priceOverride: 48_000,
          price: 48_000,
        },
      ],
      scaleCode: 101,
      processingRecipe: [],
      shopQuantity: 7250,
      heldOnline: 0,
      hasExpiredStock: false,
    });
    expect(JSON.stringify(products)).not.toMatch(/avgCost|lastCost/);
  });

  it('adds the average cost only for users given the tillCost permission', async () => {
    const admin = await loginAs('super_admin');
    const manager = await loginAs('manager');
    const category = await createCategory();
    await createProduct({ category, name: 'Daal', avgCost: 40_000, lastCost: 41_000 });

    const [hidden] = await getCatalog(manager.accessToken);
    expect(hidden).not.toHaveProperty('avgCost');
    const [owner] = await getCatalog(admin.accessToken);
    expect(owner.avgCost).toBe(40_000);
    expect(owner).not.toHaveProperty('lastCost');

    await authed('put', `/api/admin/users/${manager.user.id}/permissions`, admin.accessToken)
      .send({ permissions: { ...MANAGER_PERMISSIONS, tillCost: true } })
      .expect(200);
    const [granted] = await getCatalog(manager.accessToken);
    expect(granted.avgCost).toBe(40_000);
  });

  it('flags products with expired stock still in the shop', async () => {
    const cashier = await loginAs('cashier');
    const category = await createCategory();
    const expired = await createProduct({ category, name: 'Expired in shop' });
    const consumed = await createProduct({ category, name: 'Expired but sold out' });
    const warehouse = await createProduct({ category, name: 'Expired in warehouse' });
    const fresh = await createProduct({ category, name: 'Fresh' });
    const past = new Date(Date.now() - DAY_MS);
    const future = new Date(Date.now() + 30 * DAY_MS);
    await StockBatch.create([
      { product: expired._id, location: 'shop', expiryDate: past, quantity: 100 },
      { product: consumed._id, location: 'shop', expiryDate: past, quantity: 0 },
      { product: warehouse._id, location: 'warehouse', expiryDate: past, quantity: 100 },
      { product: fresh._id, location: 'shop', expiryDate: future, quantity: 100 },
    ]);

    const products = await getCatalog(cashier.accessToken);

    expect(Object.fromEntries(products.map((p) => [p.name, p.hasExpiredStock]))).toEqual({
      'Expired in shop': true,
      'Expired but sold out': false,
      'Expired in warehouse': false,
      Fresh: false,
    });
  });
});

describe('GET /api/products/catalog/details and /stock', () => {
  it('splits the catalog into details without stock and a small stock list', async () => {
    const cashier = await loginAs('cashier');
    const category = await createCategory();
    const hidden = await createCategory({ isActive: false });
    const daal = await createProduct({
      category,
      name: 'Daal Mash',
      avgCost: 40_000,
      stock: { warehouse: 50_000, shop: 7250 },
    });
    const atta = await createProduct({ category, name: 'Atta', stock: { shop: 0 } });
    await createProduct({ category, name: 'Inactive product', isActive: false });
    await createProduct({ category: hidden, name: 'Product of inactive category' });
    await StockBatch.create({
      product: atta._id,
      location: 'shop',
      expiryDate: new Date(Date.now() - DAY_MS),
      quantity: 10,
    });

    const full = await getCatalog(cashier.accessToken);
    const details = await authed('get', '/api/products/catalog/details', cashier.accessToken).expect(200);
    const stock = await authed('get', '/api/products/catalog/stock', cashier.accessToken).expect(200);

    const withoutStock = full.map((product) => {
      const details = { ...product };
      delete details.shopQuantity;
      delete details.heldOnline;
      delete details.hasExpiredStock;
      return details;
    });
    expect(details.body.data.products).toEqual(withoutStock);
    expect(details.body.data.products[0]).not.toHaveProperty('avgCost');
    expect(stock.body.data.stock).toEqual([
      { productId: atta.id, shopQuantity: 0, heldOnline: 0, hasExpiredStock: true },
      { productId: daal.id, shopQuantity: 7250, heldOnline: 0, hasExpiredStock: false },
    ]);
  });

  it('keeps the details unchanged (304) when only the stock moves', async () => {
    const cashier = await loginAs('cashier');
    const category = await createCategory();
    const daal = await createProduct({ category, name: 'Daal Mash', stock: { shop: 7250 } });

    const first = await authed('get', '/api/products/catalog/details', cashier.accessToken).expect(200);
    const firstStock = await authed('get', '/api/products/catalog/stock', cashier.accessToken).expect(200);
    await Stock.updateOne({ product: daal._id, location: 'shop' }, { $set: { quantity: 5000 } });

    await authed('get', '/api/products/catalog/details', cashier.accessToken)
      .set('If-None-Match', first.headers.etag)
      .expect(304);
    await authed('get', '/api/products/catalog/stock', cashier.accessToken)
      .set('If-None-Match', firstStock.headers.etag)
      .expect(200);
  });

  it('adds the average cost to the details only with the tillCost permission', async () => {
    const admin = await loginAs('super_admin');
    const manager = await loginAs('manager');
    const category = await createCategory();
    await createProduct({ category, name: 'Daal Mash', avgCost: 40_000 });
    const details = async (token) =>
      (await authed('get', '/api/products/catalog/details', token).expect(200)).body.data.products;

    expect((await details(manager.accessToken))[0]).not.toHaveProperty('avgCost');
    expect((await details(admin.accessToken))[0].avgCost).toBe(40_000);
  });

  it.each(['/api/products/catalog/details', '/api/products/catalog/stock'])(
    '%s needs a signed-in user',
    async (path) => {
      await request(app).get(path).expect(401);
    },
  );
});

describe('response compression', () => {
  it('gzips a large catalog for a browser that accepts it', async () => {
    const cashier = await loginAs('cashier');
    const category = await createCategory();
    for (let i = 0; i < 30; i += 1) {
      await createProduct({ category, name: `Product ${String(i).padStart(2, '0')}` });
    }

    const zipped = await authed('get', '/api/products/catalog', cashier.accessToken)
      .set('Accept-Encoding', 'gzip')
      .expect(200);
    expect(zipped.headers['content-encoding']).toBe('gzip');
    expect(zipped.body.data.products).toHaveLength(30);

    const plain = await authed('get', '/api/products/catalog', cashier.accessToken)
      .set('Accept-Encoding', 'identity')
      .expect(200);
    expect(plain.headers['content-encoding']).toBeUndefined();
  });
});

describe('POST /api/products/barcodes', () => {
  it('rejects cashiers', async () => {
    const cashier = await loginAs('cashier');

    await authed('post', '/api/products/barcodes', cashier.accessToken).expect(403);
  });

  it('generates unique in-store EAN-13 barcodes', async () => {
    const manager = await loginAs('manager');

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => authed('post', '/api/products/barcodes', manager.accessToken)),
    );

    const barcodes = responses.map((response) => {
      expect(response.status).toBe(201);
      return response.body.data.barcode;
    });
    expect(new Set(barcodes).size).toBe(5);
    for (const barcode of barcodes) {
      expect(barcode).toMatch(/^2\d{12}$/);
      expect(isValidEan13(barcode)).toBe(true);
    }
  });

  it('skips a number that a product already uses', async () => {
    const manager = await loginAs('manager');
    // The second number of a fresh sequence, typed in by hand.
    await createProduct({ units: [{ label: 'Bag', quantity: 1000, barcode: '2000000000022' }] });

    const generate = () => authed('post', '/api/products/barcodes', manager.accessToken).expect(201);
    const first = await generate();
    const second = await generate();

    expect(first.body.data.barcode).toBe('2000000000015');
    expect(second.body.data.barcode).toBe('2000000000039');
  });
});
