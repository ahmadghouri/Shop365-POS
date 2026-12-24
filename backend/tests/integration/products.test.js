const request = require('supertest');
const { createApp } = require('../../src/app');
const { Types } = require('mongoose');
const { AuditLog } = require('../../src/models/AuditLog');
const { Product } = require('../../src/models/Product');
const { Stock } = require('../../src/models/Stock');
const { StockMovement } = require('../../src/models/StockMovement');
const settingsService = require('../../src/services/settings.service');
const stockService = require('../../src/services/stock.service');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createCategory, createProduct, createSupplier } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const UNKNOWN_ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role) => createUserAndLogin(app, { role, email: `${role}@example.com` });

/** Daal Mash at Rs 500 per kg with 250 g, 500 g and a barcoded 1 kg bag. */
const daalBody = (categoryId, overrides = {}) => ({
  name: 'Daal Mash',
  categoryId,
  unitType: 'weight',
  salePrice: 50_000,
  units: [
    { label: '250 g', quantity: 250 },
    { label: '500 g', quantity: 500 },
    { label: '1 kg', quantity: 1000, barcode: '1000-0001' },
  ],
  ...overrides,
});

const create = (token, body) => authed('post', '/api/products', token).send(body);
const update = (token, id, body) => authed('patch', `/api/products/${id}`, token).send(body);

afterEach(() => {
  jest.restoreAllMocks();
});

describe('product access control', () => {
  it.each([
    ['get', '/api/products'],
    ['post', '/api/products'],
    ['get', `/api/products/${UNKNOWN_ID}`],
    ['patch', `/api/products/${UNKNOWN_ID}`],
    ['delete', `/api/products/${UNKNOWN_ID}`],
    ['get', '/api/products/catalog'],
    ['post', '/api/products/barcodes'],
  ])('%s %s returns 401 without a token', async (method, path) => {
    await request(app)[method](path).expect(401);
  });

  it('keeps cashiers out of product management', async () => {
    const cashier = await loginAs('cashier');
    const category = await createCategory();
    const product = await createProduct({ category });

    await authed('get', '/api/products', cashier.accessToken).expect(403);
    await authed('get', `/api/products/${product.id}`, cashier.accessToken).expect(403);
    await create(cashier.accessToken, daalBody(category.id)).expect(403);
    await update(cashier.accessToken, product.id, { salePrice: 1 }).expect(403);
    await authed('delete', `/api/products/${product.id}`, cashier.accessToken).expect(403);

    expect(await Product.countDocuments()).toBe(1);
    expect((await Product.findById(product.id)).salePrice).toBe(50_000);
  });

  it.each(['manager', 'super_admin'])('lets the %s role manage products', async (role) => {
    const { accessToken } = await loginAs(role);
    const category = await createCategory();

    const created = await create(accessToken, daalBody(category.id)).expect(201);
    const { id } = created.body.data.product;

    await authed('get', '/api/products', accessToken).expect(200);
    await authed('get', `/api/products/${id}`, accessToken).expect(200);
    await update(accessToken, id, { salePrice: 52_000 }).expect(200);
  });
});

describe('POST /api/products', () => {
  it('creates a weight product with unit prices and both stock rows', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory({ name: 'Daal' });

    const response = await create(
      manager.accessToken,
      daalBody(category.id, {
        sku: 'DM-1',
        avgCost: 42_000,
        lowStockThreshold: { warehouse: 10_000, shop: 2000 },
        units: [
          { label: '250 g', quantity: 250 },
          { label: '500 g', quantity: 500 },
          { label: '1 kg', quantity: 1000, barcode: '1000-0001', priceOverride: 48_000 },
        ],
      }),
    ).expect(201);

    expect(response.body.data.product).toEqual({
      id: expect.any(String),
      name: 'Daal Mash',
      sku: 'DM-1',
      category: { id: category.id, name: 'Daal' },
      unitType: 'weight',
      shopOnly: false,
      salePrice: 50_000,
      units: [
        {
          id: expect.any(String),
          label: '250 g',
          quantity: 250,
          barcode: null,
          extraBarcodes: [],
          priceOverride: null,
          price: 12_500,
        },
        {
          id: expect.any(String),
          label: '500 g',
          quantity: 500,
          barcode: null,
          extraBarcodes: [],
          priceOverride: null,
          price: 25_000,
        },
        {
          id: expect.any(String),
          label: '1 kg',
          quantity: 1000,
          barcode: '1000-0001',
          extraBarcodes: [],
          priceOverride: 48_000,
          price: 48_000,
        },
      ],
      scaleCode: null,
      avgCost: 42_000,
      lastCost: 0,
      conversion: null,
      processingRecipe: [],
      isActive: true,
      stock: {
        warehouse: { quantity: 0, lowStockThreshold: 10_000 },
        shop: { quantity: 0, lowStockThreshold: 2000 },
      },
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });

    const rows = await Stock.find({ product: response.body.data.product.id }).lean();
    expect(rows.map((row) => [row.location, row.quantity]).sort()).toEqual([
      ['shop', 0],
      ['warehouse', 0],
    ]);
  });

  it('creates piece products with promo barcodes and boxes, and defaults the optional fields', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();

    const surf = await create(manager.accessToken, {
      name: 'Excel Surf 1 kg',
      categoryId: category.id,
      unitType: 'piece',
      salePrice: 45_000,
      units: [
        { label: 'Regular', quantity: 1, barcode: '8964000000001' },
        { label: 'Promo', quantity: 1, barcode: '8964000000002', priceOverride: 42_000 },
      ],
    }).expect(201);

    expect(surf.body.data.product).toMatchObject({
      sku: null,
      shopOnly: false,
      avgCost: 0,
      stock: {
        warehouse: { quantity: 0, lowStockThreshold: 0 },
        shop: { quantity: 0, lowStockThreshold: 0 },
      },
    });
    expect(surf.body.data.product.units.map((unit) => unit.price)).toEqual([45_000, 42_000]);

    const biscuits = await create(manager.accessToken, {
      name: 'Rio Biscuits',
      categoryId: category.id,
      unitType: 'piece',
      salePrice: 5000,
      units: [{ label: 'Box of 8', quantity: 8, barcode: 'BOX-RIO-8' }],
    }).expect(201);

    expect(biscuits.body.data.product.units[0]).toMatchObject({ quantity: 8, price: 40_000 });

    const plain = await create(manager.accessToken, {
      name: 'Ketchup',
      categoryId: category.id,
      unitType: 'piece',
      salePrice: 25_000,
    }).expect(201);
    // Saved without a barcode: it gets a "1 pc" unit with an in-store barcode.
    expect(plain.body.data.product.units).toEqual([
      expect.objectContaining({ label: '1 pc', quantity: 1, barcode: expect.stringMatching(/^2\d{12}$/) }),
    ]);
  });

  describe('automatic barcode', () => {
    it('adds a 1 kg unit with a barcode to a weighed product saved without one', async () => {
      const manager = await loginAs('manager');
      const category = await createCategory();

      const response = await create(manager.accessToken, {
        name: 'Besan',
        categoryId: category.id,
        unitType: 'weight',
        salePrice: 38_000,
        units: [{ label: '500 g', quantity: 500, barcode: null }],
      }).expect(201);

      const units = response.body.data.product.units;
      expect(units).toHaveLength(2);
      expect(units[0]).toMatchObject({ label: '500 g', barcode: null });
      expect(units[1]).toMatchObject({ label: '1 kg', quantity: 1000 });
      expect(units[1].barcode).toMatch(/^2\d{12}$/);
    });

    it('puts the barcode on an existing 1 L unit instead of adding one', async () => {
      const manager = await loginAs('manager');
      const category = await createCategory();

      const response = await create(manager.accessToken, {
        name: 'Milk',
        categoryId: category.id,
        unitType: 'volume',
        salePrice: 22_000,
        units: [{ label: 'Litre', quantity: 1000 }],
      }).expect(201);

      const units = response.body.data.product.units;
      expect(units).toHaveLength(1);
      expect(units[0]).toMatchObject({ label: 'Litre', quantity: 1000 });
      expect(units[0].barcode).toMatch(/^2\d{12}$/);
    });

    it('leaves the units alone when one already has a barcode', async () => {
      const manager = await loginAs('manager');
      const category = await createCategory();

      const response = await create(manager.accessToken, {
        name: 'Rice',
        categoryId: category.id,
        unitType: 'weight',
        salePrice: 30_000,
        units: [
          { label: '1 kg', quantity: 1000 },
          { label: '5 kg', quantity: 5000, barcode: 'RICE-5' },
        ],
      }).expect(201);

      expect(response.body.data.product.units.map((unit) => unit.barcode)).toEqual([
        null,
        'RICE-5',
      ]);
    });

    it('gives an edited product without any barcode one when it is saved', async () => {
      const manager = await loginAs('manager');
      const product = await createProduct({ unitType: 'piece', units: [] });

      const response = await update(manager.accessToken, product._id, { units: [] }).expect(200);

      expect(response.body.data.product.units).toEqual([
        expect.objectContaining({ label: '1 pc', quantity: 1, barcode: expect.stringMatching(/^2\d{12}$/) }),
      ]);
    });
  });

  it.each([
    ['a missing name', { name: undefined }, 'name'],
    ['a name over 120 characters', { name: 'a'.repeat(121) }, 'name'],
    ['an unknown unit type', { unitType: 'box' }, 'unitType'],
    ['a negative sale price', { salePrice: -1 }, 'salePrice'],
    ['a fractional sale price', { salePrice: 10.5 }, 'salePrice'],
    ['a sale price over the limit', { salePrice: 10_000_001 }, 'salePrice'],
    ['a sale price sent as text', { salePrice: '500' }, 'salePrice'],
    ['an invalid category id', { categoryId: 'abc' }, 'categoryId'],
    ['an SKU over 40 characters', { sku: 'S'.repeat(41) }, 'sku'],
    ['a negative low stock threshold', { lowStockThreshold: { shop: -1 } }, 'lowStockThreshold.shop'],
    ['an unknown location threshold', { lowStockThreshold: { van: 1 } }, 'lowStockThreshold'],
    ['an unknown field', { lastCost: 100 }, ''],
    ['units that are not a list', { units: 'none' }, 'units'],
    [
      'more than 20 units',
      { units: Array.from({ length: 21 }, (_, i) => ({ label: `U${i}`, quantity: i + 1 })) },
      'units',
    ],
    [
      'a repeated unit label (any letter case)',
      { units: [{ label: 'Bag', quantity: 1 }, { label: 'BAG', quantity: 2 }] },
      'units.1.label',
    ],
    ['an empty unit label', { units: [{ label: ' ', quantity: 1 }] }, 'units.0.label'],
    ['a unit quantity of 0', { units: [{ label: 'Bag', quantity: 0 }] }, 'units.0.quantity'],
    [
      'a unit quantity over the limit',
      { units: [{ label: 'Bag', quantity: 1_000_001 }] },
      'units.0.quantity',
    ],
    [
      'a barcode with spaces',
      { units: [{ label: 'Bag', quantity: 1, barcode: '1234 5678' }] },
      'units.0.barcode',
    ],
    [
      'a barcode that looks like a receipt number',
      { units: [{ label: 'Bag', quantity: 1, barcode: 'inv-000123' }] },
      'units.0.barcode',
    ],
    [
      'a barcode that looks like an offline slip number',
      { units: [{ label: 'Bag', quantity: 1, barcode: 'off-k7q2-000001' }] },
      'units.0.barcode',
    ],
    [
      'a barcode shorter than 4 characters',
      { units: [{ label: 'Bag', quantity: 1, barcode: '123' }] },
      'units.0.barcode',
    ],
    [
      'a negative price override',
      { units: [{ label: 'Bag', quantity: 1, priceOverride: -5 }] },
      'units.0.priceOverride',
    ],
    ['a unit id on create', { units: [{ id: UNKNOWN_ID, label: 'Bag', quantity: 1 }] }, 'units.0'],
    [
      'an extra barcode with spaces',
      { units: [{ label: 'Bag', quantity: 1, barcode: 'BAG-1', extraBarcodes: ['12 34'] }] },
      'units.0.extraBarcodes.0',
    ],
    [
      'an extra barcode that looks like a receipt number',
      { units: [{ label: 'Bag', quantity: 1, barcode: 'BAG-1', extraBarcodes: ['INV-000123'] }] },
      'units.0.extraBarcodes.0',
    ],
    [
      'more than 10 extra barcodes on a unit',
      {
        units: [
          {
            label: 'Bag',
            quantity: 1,
            barcode: 'BAG-1',
            extraBarcodes: Array.from({ length: 11 }, (_, i) => `EXTRA-${i}`),
          },
        ],
      },
      'units.0.extraBarcodes',
    ],
    [
      'extra barcodes on a unit without a main barcode',
      { units: [{ label: 'Bag', quantity: 1, extraBarcodes: ['EXTRA-1'] }] },
      'units.0.barcode',
    ],
  ])('rejects %s', async (_label, change, field) => {
    const manager = await loginAs('manager');
    const category = await createCategory();

    const response = await create(manager.accessToken, daalBody(category.id, change)).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
    expect(await Product.countDocuments()).toBe(0);
    expect(await Stock.countDocuments()).toBe(0);
  });

  it('rejects a missing or inactive category', async () => {
    const manager = await loginAs('manager');
    const inactive = await createCategory({ isActive: false });

    for (const categoryId of [UNKNOWN_ID, inactive.id]) {
      const response = await create(manager.accessToken, daalBody(categoryId)).expect(400);
      expect(response.body.error.code).toBe('CATEGORY_NOT_FOUND');
    }
    expect(await Product.countDocuments()).toBe(0);
  });

  it('rejects an SKU that another product uses, in any letter case', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();
    await createProduct({ category, sku: 'DM-1' });

    const response = await create(manager.accessToken, daalBody(category.id, { sku: 'dm-1' }));

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('SKU_TAKEN');
    expect(await Product.countDocuments()).toBe(1);
    expect(await Stock.countDocuments()).toBe(2);
  });

  it('rejects barcodes used by another product, listing each one', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();
    await createProduct({
      category,
      units: [
        { label: 'Bag', quantity: 1000, barcode: 'AB-100' },
        { label: 'Sack', quantity: 5000, barcode: '5000-01' },
      ],
    });

    const response = await create(
      manager.accessToken,
      daalBody(category.id, {
        units: [
          { label: '1 kg', quantity: 1000, barcode: 'ab-100' },
          { label: '5 kg', quantity: 5000, barcode: '5000-01' },
          { label: '10 kg', quantity: 10_000, barcode: 'NEW-10' },
        ],
      }),
    ).expect(409);

    expect(response.body.error).toMatchObject({
      code: 'BARCODE_TAKEN',
      details: [{ barcode: 'ab-100' }, { barcode: '5000-01' }],
    });
    expect(await Product.countDocuments()).toBe(1);
  });

  it('rejects the same barcode on two units of one product', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();

    const response = await create(
      manager.accessToken,
      daalBody(category.id, {
        units: [
          { label: 'Regular', quantity: 1000, barcode: 'SURF-1' },
          { label: 'Promo', quantity: 1000, barcode: 'surf-1' },
        ],
      }),
    ).expect(409);

    expect(response.body.error).toMatchObject({
      code: 'BARCODE_TAKEN',
      details: [{ barcode: 'surf-1' }],
    });
    expect(await Product.countDocuments()).toBe(0);
  });

  it('saves extra barcodes on a unit and keeps every barcode unique', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();
    await createProduct({ category, units: [{ label: 'Bag', quantity: 1000, barcode: 'OTHER-1' }] });

    const created = await create(
      manager.accessToken,
      daalBody(category.id, {
        units: [{ label: '1 kg', quantity: 1000, barcode: 'NEW-1', extraBarcodes: [' OLD-1 ', 'OLD-2'] }],
      }),
    ).expect(201);

    expect(created.body.data.product.units[0]).toMatchObject({
      barcode: 'NEW-1',
      extraBarcodes: ['OLD-1', 'OLD-2'],
    });
    const saved = await Product.findById(created.body.data.product.id).lean();
    expect(saved.barcodes).toEqual(['NEW-1', 'OLD-1', 'OLD-2']);

    const taken = await create(
      manager.accessToken,
      daalBody(category.id, {
        name: 'Daal Chana',
        units: [{ label: '1 kg', quantity: 1000, barcode: 'CHANA-1', extraBarcodes: ['old-2', 'other-1'] }],
      }),
    ).expect(409);
    expect(taken.body.error).toMatchObject({
      code: 'BARCODE_TAKEN',
      details: [{ barcode: 'old-2' }, { barcode: 'other-1' }],
    });

    const repeated = await create(
      manager.accessToken,
      daalBody(category.id, {
        name: 'Daal Moong',
        units: [{ label: '1 kg', quantity: 1000, barcode: 'MOONG-1', extraBarcodes: ['moong-1'] }],
      }),
    ).expect(409);
    expect(repeated.body.error).toMatchObject({
      code: 'BARCODE_TAKEN',
      details: [{ barcode: 'moong-1' }],
    });
    expect(await Product.countDocuments()).toBe(2);
  });

  it('finds a product by an extra barcode and lists it on the till catalog', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();
    await create(
      manager.accessToken,
      daalBody(category.id, {
        units: [{ label: '1 kg', quantity: 1000, barcode: 'NEW-1', extraBarcodes: ['OLD-1'] }],
      }),
    ).expect(201);

    const list = await authed('get', '/api/products?search=old-1', manager.accessToken).expect(200);
    expect(list.body.data.products.map((product) => product.name)).toEqual(['Daal Mash']);

    const catalog = await authed('get', '/api/products/catalog', manager.accessToken).expect(200);
    expect(catalog.body.data.products[0].units[0]).toMatchObject({
      barcode: 'NEW-1',
      extraBarcodes: ['OLD-1'],
    });
  });

  it('lets only one of several concurrent creates claim a barcode', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();
    const body = daalBody(category.id, { units: [{ label: '1 kg', quantity: 1000, barcode: 'RACE-1' }] });

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => create(manager.accessToken, body)),
    );

    const statuses = responses.map((response) => response.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409]);
    for (const response of responses.filter((r) => r.status === 409)) {
      expect(response.body.error).toMatchObject({
        code: 'BARCODE_TAKEN',
        details: [{ barcode: 'RACE-1' }],
      });
    }
    expect(await Product.countDocuments()).toBe(1);
    expect(await Stock.countDocuments()).toBe(2);
  });

  it('creates nothing when the stock rows cannot be written', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();
    jest.spyOn(stockService, 'createStockRows').mockRejectedValueOnce(new Error('Simulated failure'));

    await create(manager.accessToken, daalBody(category.id)).expect(500);

    expect(await Product.countDocuments()).toBe(0);
    expect(await Stock.countDocuments()).toBe(0);
  });
});

describe('DELETE /api/products/:productId', () => {
  const remove = (token, id) => authed('delete', `/api/products/${id}`, token);

  it('deletes a product nothing refers to, with its stock rows, and logs it', async () => {
    const { accessToken, user } = await loginAs('manager');
    const product = await createProduct({ name: 'Wrong Daal' });

    await remove(accessToken, product.id).expect(204);

    expect(await Product.exists({ _id: product._id })).toBeNull();
    expect(await Stock.countDocuments({ product: product._id })).toBe(0);
    expect(await AuditLog.findOne({ action: 'product.delete' }).lean()).toMatchObject({
      actor: new Types.ObjectId(user.id),
      entityId: product._id,
      entityLabel: 'Wrong Daal',
    });
    await remove(accessToken, product.id).expect(404);
  });

  it.each([
    ['stock on hand', () => createProduct({ stock: { shop: 500 } })],
    [
      'stock history',
      async () => {
        const product = await createProduct();
        await StockMovement.create({
          product: product._id,
          productName: product.name,
          location: 'shop',
          type: 'opening',
          quantity: 500,
          balanceAfter: 500,
          createdBy: new Types.ObjectId(),
        });
        return product;
      },
    ],
    [
      'a draft purchase order',
      async (accessToken) => {
        const product = await createProduct();
        const supplier = await createSupplier();
        await authed('post', '/api/purchase-orders', accessToken)
          .send({
            supplierId: String(supplier._id),
            items: [{ productId: product.id, quantity: 1000, unitCost: 40_000 }],
          })
          .expect(201);
        return product;
      },
    ],
    [
      'a conversion recipe into it',
      async () => {
        const atta = await createProduct({ name: 'Atta' });
        await createProduct({
          name: 'Atta 50 kg bag',
          unitType: 'piece',
          conversion: { toProduct: atta._id, quantity: 50_000 },
        });
        return atta;
      },
    ],
  ])('refuses a product with %s', async (label, setup) => {
    const { accessToken } = await loginAs('manager');
    const product = await setup(accessToken);

    const response = await remove(accessToken, product.id).expect(409);

    expect(response.body.error.code).toBe('PRODUCT_IN_USE');
    expect(await Product.exists({ _id: product._id })).not.toBeNull();
    expect(await Stock.countDocuments({ product: product._id })).toBe(2);
  });
});

describe('GET /api/products/:productId', () => {
  it('returns the product with its stock levels', async () => {
    const manager = await loginAs('manager');
    const product = await createProduct({
      stock: { warehouse: 20_000, shop: 3500 },
      lowStockThreshold: { shop: 5000 },
    });

    const response = await authed('get', `/api/products/${product.id}`, manager.accessToken);

    expect(response.status).toBe(200);
    expect(response.body.data.product).toMatchObject({
      id: product.id,
      name: 'Daal Mash',
      stock: {
        warehouse: { quantity: 20_000, lowStockThreshold: 0 },
        shop: { quantity: 3500, lowStockThreshold: 5000 },
      },
    });
  });

  it('returns 404 for unknown products and 400 for invalid ids', async () => {
    const manager = await loginAs('manager');

    const missing = await authed('get', `/api/products/${UNKNOWN_ID}`, manager.accessToken);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('PRODUCT_NOT_FOUND');

    await authed('get', '/api/products/not-an-id', manager.accessToken).expect(400);
  });
});

describe('PATCH /api/products/:productId', () => {
  it('reprices automatic units when the sale price changes and keeps overrides', async () => {
    const manager = await loginAs('manager');
    const product = await createProduct({
      units: [
        { label: '500 g', quantity: 500 },
        { label: '1 kg', quantity: 1000, priceOverride: 48_000 },
      ],
    });

    const response = await update(manager.accessToken, product.id, { salePrice: 60_000 });

    expect(response.status).toBe(200);
    expect(response.body.data.product.units.map(({ label, priceOverride, price }) => ({
      label,
      priceOverride,
      price,
    }))).toEqual([
      { label: '500 g', priceOverride: null, price: 30_000 },
      { label: '1 kg', priceOverride: 48_000, price: 48_000 },
    ]);
  });

  it('replaces the units, keeping the ids of units sent with an id', async () => {
    const manager = await loginAs('manager');
    const product = await createProduct();
    const [quarter, half, kilo] = product.units.map((unit) => String(unit._id));

    const response = await update(manager.accessToken, product.id, {
      units: [
        { id: kilo, label: '1 kg bag', quantity: 1000, priceOverride: null },
        { id: quarter, label: '250 g', quantity: 250, barcode: 'Q-250' },
        { label: '2 kg', quantity: 2000, priceOverride: 95_000 },
      ],
    }).expect(200);

    const { units } = response.body.data.product;
    expect(units.map((unit) => unit.label)).toEqual(['1 kg bag', '250 g', '2 kg']);
    expect(units[0].id).toBe(kilo);
    expect(units[1]).toMatchObject({ id: quarter, barcode: 'Q-250', price: 12_500 });
    expect([quarter, half, kilo]).not.toContain(units[2].id);
    expect(units[2]).toMatchObject({ priceOverride: 95_000, price: 95_000 });

    expect((await Product.findById(product.id)).barcodes).toEqual(['Q-250']);
  });

  it('rejects a unit id that is not on the product', async () => {
    const manager = await loginAs('manager');
    const product = await createProduct();

    const response = await update(manager.accessToken, product.id, {
      units: [{ id: UNKNOWN_ID, label: '1 kg', quantity: 1000 }],
    }).expect(400);

    expect(response.body.error.code).toBe('UNIT_NOT_FOUND');
    expect((await Product.findById(product.id)).units).toHaveLength(3);
  });

  it('rejects changing the unit type and other unknown fields', async () => {
    const manager = await loginAs('manager');
    const product = await createProduct();

    for (const body of [{ unitType: 'piece' }, { lastCost: 1 }, {}]) {
      const response = await update(manager.accessToken, product.id, body).expect(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
    await update(manager.accessToken, product.id, {
      units: [
        { id: String(product.units[0]._id), label: 'A', quantity: 1 },
        { id: String(product.units[0]._id), label: 'B', quantity: 2 },
      ],
    }).expect(400);

    expect((await Product.findById(product.id)).unitType).toBe('weight');
  });

  it("keeps its own barcodes but rejects another product's", async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();
    await createProduct({ category, units: [{ label: 'Bag', quantity: 1, barcode: 'OTHER-1' }] });
    const product = await createProduct({
      category,
      units: [{ label: 'Bag', quantity: 1, barcode: 'MINE-1' }],
    });
    const unitId = String(product.units[0]._id);

    await update(manager.accessToken, product.id, {
      units: [{ id: unitId, label: 'Bag', quantity: 1, barcode: 'MINE-1' }],
    }).expect(200);

    const response = await update(manager.accessToken, product.id, {
      units: [
        { id: unitId, label: 'Bag', quantity: 1, barcode: 'MINE-1' },
        { label: 'Promo', quantity: 1, barcode: 'other-1' },
      ],
    }).expect(409);

    expect(response.body.error).toMatchObject({
      code: 'BARCODE_TAKEN',
      details: [{ barcode: 'other-1' }],
    });
    expect((await Product.findById(product.id)).units).toHaveLength(1);
  });

  it('adds, changes and removes the extra barcodes of a unit', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();
    const product = await createProduct({
      category,
      units: [{ label: 'Bag', quantity: 1, barcode: 'MINE-1' }],
    });
    const unitId = String(product.units[0]._id);
    const bag = (extraBarcodes) => ({
      units: [{ id: unitId, label: 'Bag', quantity: 1, barcode: 'MINE-1', extraBarcodes }],
    });

    const added = await update(manager.accessToken, product.id, bag(['OLD-1', 'OLD-2'])).expect(200);
    expect(added.body.data.product.units[0]).toMatchObject({ id: unitId, extraBarcodes: ['OLD-1', 'OLD-2'] });

    await update(manager.accessToken, product.id, bag(['OLD-2'])).expect(200);
    expect((await Product.findById(product.id).lean()).barcodes).toEqual(['MINE-1', 'OLD-2']);

    const audit = await AuditLog.findOne({ action: 'product.update' }).sort({ _id: -1 }).lean();
    const unitsChange = audit.changes.find((change) => change.field === 'units');
    expect(unitsChange.from[0].extraBarcodes).toEqual(['OLD-1', 'OLD-2']);
    expect(unitsChange.to[0].extraBarcodes).toEqual(['OLD-2']);

    // A unit sent without the list keeps none, like the other unit fields.
    await update(manager.accessToken, product.id, {
      units: [{ id: unitId, label: 'Bag', quantity: 1, barcode: 'MINE-1' }],
    }).expect(200);
    expect((await Product.findById(product.id).lean()).barcodes).toEqual(['MINE-1']);
  });

  it('changes and clears the SKU, and rejects one in use', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();
    await createProduct({ category, sku: 'TAKEN' });
    const product = await createProduct({ category });

    const changed = await update(manager.accessToken, product.id, { sku: 'NEW-1' }).expect(200);
    expect(changed.body.data.product.sku).toBe('NEW-1');

    const taken = await update(manager.accessToken, product.id, { sku: 'taken' }).expect(409);
    expect(taken.body.error.code).toBe('SKU_TAKEN');

    const cleared = await update(manager.accessToken, product.id, { sku: null }).expect(200);
    expect(cleared.body.data.product.sku).toBeNull();
  });

  it('sets, clears and keeps scale codes unique, for weight products only', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();
    await createProduct({ category, name: 'Mutton', scaleCode: 1234 });
    const product = await createProduct({ category });
    const piece = await createProduct({ category, unitType: 'piece' });

    const set = await update(manager.accessToken, product.id, { scaleCode: 42 }).expect(200);
    expect(set.body.data.product.scaleCode).toBe(42);

    const taken = await update(manager.accessToken, product.id, { scaleCode: 1234 }).expect(409);
    expect(taken.body.error).toMatchObject({
      code: 'SCALE_CODE_TAKEN',
      details: [{ field: 'scaleCode', message: 'Another product already uses this scale code' }],
    });

    const notWeight = await update(manager.accessToken, piece.id, { scaleCode: 7 }).expect(400);
    expect(notWeight.body.error).toMatchObject({
      code: 'SCALE_CODE_NOT_WEIGHT',
      details: [{ field: 'scaleCode' }],
    });
    await update(manager.accessToken, product.id, { scaleCode: 100_000 }).expect(400);

    const cleared = await update(manager.accessToken, product.id, { scaleCode: null }).expect(200);
    expect(cleared.body.data.product.scaleCode).toBeNull();
    // Many products without a scale code do not collide.
    await update(manager.accessToken, piece.id, { scaleCode: null }).expect(200);
  });

  it('rejects a scale code with more digits than the scale labels carry', async () => {
    const manager = await loginAs('manager');
    const product = await createProduct();
    await settingsService.updateSettings(
      { scaleBarcode: { enabled: true, prefix: '27', codeDigits: 4, valueType: 'weight' } },
      manager.user.id,
    );

    const tooLong = await update(manager.accessToken, product.id, { scaleCode: 12_345 }).expect(400);
    expect(tooLong.body.error).toMatchObject({
      code: 'SCALE_CODE_TOO_LONG',
      details: [{ field: 'scaleCode', message: 'Scale code must have at most 4 digits' }],
    });

    const fits = await update(manager.accessToken, product.id, { scaleCode: 9999 }).expect(200);
    expect(fits.body.data.product.scaleCode).toBe(9999);
  });

  it('creates a weight product with a scale code, and rejects one that is taken', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();

    const created = await create(manager.accessToken, daalBody(category.id, { scaleCode: 12 }));
    expect(created.status).toBe(201);
    expect(created.body.data.product.scaleCode).toBe(12);

    const taken = await create(
      manager.accessToken,
      daalBody(category.id, { name: 'Daal Chana', units: [], scaleCode: 12 }),
    ).expect(409);
    expect(taken.body.error.code).toBe('SCALE_CODE_TAKEN');

    await create(manager.accessToken, {
      ...daalBody(category.id, { name: 'Soap', units: [], scaleCode: 13 }),
      unitType: 'piece',
    }).expect(400);
    expect(await Product.countDocuments()).toBe(1);
  });

  it('moves the product to another active category only', async () => {
    const manager = await loginAs('manager');
    const product = await createProduct();
    const other = await createCategory({ name: 'Pulses' });
    const inactive = await createCategory({ isActive: false });

    const moved = await update(manager.accessToken, product.id, { categoryId: other.id });
    expect(moved.status).toBe(200);
    expect(moved.body.data.product.category).toEqual({ id: other.id, name: 'Pulses' });

    const rejected = await update(manager.accessToken, product.id, { categoryId: inactive.id });
    expect(rejected.status).toBe(400);
    expect(rejected.body.error.code).toBe('CATEGORY_NOT_FOUND');
  });

  it('still saves a product whose current category was deactivated', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();
    const product = await createProduct({ category });
    await category.updateOne({ isActive: false });

    await update(manager.accessToken, product.id, {
      categoryId: category.id,
      salePrice: 55_000,
    }).expect(200);
  });

  it('switches shopOnly on only when the warehouse is empty', async () => {
    const manager = await loginAs('manager');
    const stocked = await createProduct({ stock: { warehouse: 1, shop: 5000 } });
    const empty = await createProduct({ stock: { shop: 5000 } });

    const rejected = await update(manager.accessToken, stocked.id, { shopOnly: true }).expect(409);
    expect(rejected.body.error.code).toBe('WAREHOUSE_STOCK_NOT_EMPTY');
    expect((await Product.findById(stocked.id)).shopOnly).toBe(false);

    const accepted = await update(manager.accessToken, empty.id, { shopOnly: true }).expect(200);
    expect(accepted.body.data.product.shopOnly).toBe(true);

    await update(manager.accessToken, empty.id, { shopOnly: false }).expect(200);
  });

  it('updates the given low stock thresholds, cost and status', async () => {
    const manager = await loginAs('manager');
    const product = await createProduct({ lowStockThreshold: { warehouse: 100, shop: 200 } });

    const response = await update(manager.accessToken, product.id, {
      lowStockThreshold: { shop: 750 },
      avgCost: 41_000,
      isActive: false,
      name: '  Mash Daal ',
    }).expect(200);

    expect(response.body.data.product).toMatchObject({
      name: 'Mash Daal',
      avgCost: 41_000,
      isActive: false,
      stock: {
        warehouse: { quantity: 0, lowStockThreshold: 100 },
        shop: { quantity: 0, lowStockThreshold: 750 },
      },
    });
  });

  it('returns 404 for unknown products and 400 for invalid ids', async () => {
    const manager = await loginAs('manager');

    const missing = await update(manager.accessToken, UNKNOWN_ID, { salePrice: 1 }).expect(404);
    expect(missing.body.error.code).toBe('PRODUCT_NOT_FOUND');

    await update(manager.accessToken, 'not-an-id', { salePrice: 1 }).expect(400);
  });
});

describe('GET /api/products', () => {
  const listNames = async (token, query = '') => {
    const response = await authed('get', `/api/products${query}`, token).expect(200);
    return response.body.data.products.map((product) => product.name);
  };

  it('lists active products sorted by name regardless of letter case, with pagination', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();
    await createProduct({ category, name: 'chawal', stock: { shop: 900 } });
    await createProduct({ category, name: 'Atta' });
    await createProduct({ category, name: 'Basmati' });
    await createProduct({ category, name: 'Old', isActive: false });

    const response = await authed('get', '/api/products?limit=2', manager.accessToken).expect(200);
    expect(response.body.data.products.map((p) => p.name)).toEqual(['Atta', 'Basmati']);
    expect(response.body.data.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });

    const page2 = await authed('get', '/api/products?limit=2&page=2', manager.accessToken);
    expect(page2.body.data.products).toEqual([
      expect.objectContaining({
        name: 'chawal',
        category: { id: category.id, name: category.name },
        stock: expect.objectContaining({ shop: { quantity: 900, lowStockThreshold: 0 } }),
      }),
    ]);
  });

  it('filters by status, category and unit type', async () => {
    const manager = await loginAs('manager');
    const pulses = await createCategory();
    const soaps = await createCategory();
    await createProduct({ category: pulses, name: 'Daal' });
    await createProduct({ category: soaps, name: 'Surf', unitType: 'piece' });
    await createProduct({ category: soaps, name: 'Old soap', unitType: 'piece', isActive: false });

    expect(await listNames(manager.accessToken, '?status=inactive')).toEqual(['Old soap']);
    expect(await listNames(manager.accessToken, '?status=all')).toEqual([
      'Daal',
      'Old soap',
      'Surf',
    ]);
    expect(await listNames(manager.accessToken, `?categoryId=${soaps.id}`)).toEqual(['Surf']);
    expect(await listNames(manager.accessToken, '?unitType=weight')).toEqual(['Daal']);
  });

  it('searches by name part, exact SKU or exact unit barcode, as plain text', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();
    await createProduct({ category, name: 'Daal Mash', sku: 'DM-1' });
    await createProduct({
      category,
      name: 'Excel Surf',
      unitType: 'piece',
      units: [{ label: 'Promo', quantity: 1, barcode: '8964000000002' }],
    });
    await createProduct({ category, name: 'Masoor (red)' });

    expect(await listNames(manager.accessToken, '?search=mash')).toEqual(['Daal Mash']);
    expect(await listNames(manager.accessToken, '?search=dm-1')).toEqual(['Daal Mash']);
    expect(await listNames(manager.accessToken, '?search=DM')).toEqual([]);
    expect(await listNames(manager.accessToken, '?search=8964000000002')).toEqual(['Excel Surf']);
    expect(await listNames(manager.accessToken, '?search=896400')).toEqual([]);
    expect(await listNames(manager.accessToken, '?search=(red)')).toEqual(['Masoor (red)']);
    expect(await listNames(manager.accessToken, '?search=.*')).toEqual([]);
  });

  it('lists products at or below their low stock threshold at a location', async () => {
    const manager = await loginAs('manager');
    const category = await createCategory();
    await createProduct({ category, name: 'Low shop', stock: { shop: 500 }, lowStockThreshold: { shop: 1000 } });
    await createProduct({ category, name: 'At threshold', stock: { shop: 1000 }, lowStockThreshold: { shop: 1000 } });
    await createProduct({ category, name: 'Enough', stock: { shop: 1500 }, lowStockThreshold: { shop: 1000 } });
    await createProduct({ category, name: 'No threshold', stock: { shop: 0 } });
    await createProduct({
      category,
      name: 'Low warehouse',
      stock: { warehouse: 10, shop: 5000 },
      lowStockThreshold: { warehouse: 100, shop: 1000 },
    });

    expect(await listNames(manager.accessToken, '?lowStock=shop')).toEqual([
      'At threshold',
      'Low shop',
    ]);
    expect(await listNames(manager.accessToken, '?lowStock=warehouse')).toEqual([
      'Low warehouse',
    ]);
  });

  it('validates the query', async () => {
    const manager = await loginAs('manager');

    for (const query of [
      'limit=0',
      'limit=101',
      'page=abc',
      'status=deleted',
      'unitType=box',
      'lowStock=van',
      'categoryId=abc',
      `search=${'a'.repeat(101)}`,
      'unknown=1',
    ]) {
      const response = await authed('get', `/api/products?${query}`, manager.accessToken);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });
});
