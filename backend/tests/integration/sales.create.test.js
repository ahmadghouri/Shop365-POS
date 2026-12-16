const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { Counter } = require('../../src/models/Counter');
const { Product } = require('../../src/models/Product');
const { Sale } = require('../../src/models/Sale');
const { Settings } = require('../../src/models/Settings');
const { Stock } = require('../../src/models/Stock');
const { StockMovement } = require('../../src/models/StockMovement');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

/** Posts a sale; the caller states the total it expects, and pays it exactly by default. */
const sell = (token, { expectedTotal, ...body }) =>
  authed('post', '/api/sales', token).send({
    clientRequestId: crypto.randomUUID(),
    cashReceived: expectedTotal,
    expectedTotal,
    ...body,
  });

const shopQuantity = async (product) =>
  (await Stock.findOne({ product: product._id, location: 'shop' }).lean()).quantity;

const unitOf = (product, label) => product.units.find((unit) => unit.label === label);

/** Daal: Rs 500 per kg; 500 g at the automatic price, 1 kg with an override. */
const createDaal = (shop = 10_000) =>
  createProduct({
    name: 'Daal Chana',
    unitType: 'weight',
    salePrice: 50_000,
    avgCost: 40_000,
    units: [
      { label: '500 g', quantity: 500 },
      { label: '1 kg', quantity: 1000, priceOverride: 48_000 },
    ],
    stock: { warehouse: 0, shop },
  });

/** Surf: Rs 300 a pack, with a promo barcode at Rs 275. */
const createSurf = (shop = 20) =>
  createProduct({
    name: 'Excel Surf',
    unitType: 'piece',
    salePrice: 30_000,
    avgCost: 25_000,
    units: [
      { label: 'Regular', quantity: 1, barcode: 'SURF-REGULAR' },
      { label: 'Promo', quantity: 1, barcode: 'SURF-PROMO', priceOverride: 27_500 },
    ],
    stock: { warehouse: 0, shop },
  });

/** Biscuits: Rs 50 a packet, sold loose or as a box of 8. */
const createBiscuits = (shop = 20) =>
  createProduct({
    name: 'Biscuits',
    unitType: 'piece',
    salePrice: 5000,
    avgCost: 4000,
    units: [{ label: 'Box of 8', quantity: 8, barcode: 'BISCUIT-BOX8' }],
    stock: { warehouse: 0, shop },
  });

describe('POST /api/sales access', () => {
  it('rejects requests without a token', async () => {
    const response = await request(app).post('/api/sales').send({}).expect(401);
    expect(response.body.error.code).toBe('AUTH_REQUIRED');
  });

  it.each(['super_admin', 'manager', 'cashier'])('lets the %s role sell', async (role) => {
    const { accessToken } = await loginAs(role);
    const surf = await createSurf();

    await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 1 }],
      expectedTotal: 30_000,
    }).expect(201);
  });
});

describe('POST /api/sales pricing', () => {
  it('prices unit lines and quantity lines from the database', async () => {
    const { accessToken, user } = await loginAs('cashier');
    const daal = await createDaal();

    const response = await sell(accessToken, {
      items: [
        { productId: String(daal._id), unitId: String(unitOf(daal, '500 g')._id), count: 2 },
        { productId: String(daal._id), unitId: String(unitOf(daal, '1 kg')._id), count: 1 },
        { productId: String(daal._id), quantity: 1500 },
      ],
      expectedTotal: 173_000,
      cashReceived: 200_000,
    }).expect(201);

    const { sale, stock } = response.body.data;
    expect(sale).toMatchObject({
      invoiceNo: 'INV-000001',
      cashier: { id: user.id, name: 'Test cashier' },
      subtotal: 173_000,
      discount: 0,
      roundOff: 0,
      total: 173_000,
      cashReceived: 200_000,
      change: 27_000,
      status: 'completed',
      void: null,
      returns: [],
    });
    expect(sale.items).toEqual([
      expect.objectContaining({
        productId: String(daal._id),
        name: 'Daal Chana',
        unitType: 'weight',
        unitLabel: '500 g',
        count: 2,
        quantity: 1000,
        unitPrice: 25_000,
        lineTotal: 50_000,
        returnedQuantity: 0,
      }),
      expect.objectContaining({ unitLabel: '1 kg', quantity: 1000, unitPrice: 48_000 }),
      expect.objectContaining({
        unitId: null,
        unitLabel: null,
        barcode: null,
        count: null,
        quantity: 1500,
        unitPrice: 50_000,
        lineTotal: 75_000,
      }),
    ]);
    expect(sale.items[0]).not.toHaveProperty('lineCost');
    expect(stock).toEqual([{ productId: String(daal._id), shopQuantity: 6500 }]);
    expect(await shopQuantity(daal)).toBe(6500);

    const movements = await StockMovement.find({ product: daal._id, type: 'sale' }).lean();
    expect(movements).toEqual([
      expect.objectContaining({ location: 'shop', quantity: -3500, balanceAfter: 6500 }),
    ]);
  });

  it('uses the promo unit price and records its barcode', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, {
      items: [{ productId: String(surf._id), unitId: String(unitOf(surf, 'Promo')._id), count: 2 }],
      expectedTotal: 55_000,
    }).expect(201);

    expect(response.body.data.sale.items[0]).toMatchObject({
      unitLabel: 'Promo',
      barcode: 'SURF-PROMO',
      unitPrice: 27_500,
      regularPrice: 30_000,
      lineTotal: 55_000,
      quantity: 2,
    });
    expect(await shopQuantity(surf)).toBe(18);
  });

  it('stores the regular price on offer unit lines only, and reprints it after a price change', async () => {
    const { accessToken } = await loginAs('cashier');
    const daal = await createDaal();

    // 1 kg on offer at Rs 480 (regular Rs 500) + 500 g at its regular Rs 250 + 750 g at Rs 500/kg.
    const response = await sell(accessToken, {
      items: [
        { productId: String(daal._id), unitId: String(unitOf(daal, '1 kg')._id), count: 1 },
        { productId: String(daal._id), unitId: String(unitOf(daal, '500 g')._id), count: 1 },
        { productId: String(daal._id), quantity: 750 },
      ],
      expectedTotal: 110_500,
    }).expect(201);

    const { sale } = response.body.data;
    expect(sale.items.map((item) => item.regularPrice)).toEqual([50_000, null, null]);
    const stored = await Sale.findById(sale.id).lean();
    expect(stored.items.map((item) => Object.hasOwn(item, 'regularPrice'))).toEqual([
      true,
      false,
      false,
    ]);

    await Product.updateOne({ _id: daal._id }, { $set: { salePrice: 60_000 } });
    const reprint = await authed('get', `/api/sales/${sale.id}`, accessToken).expect(200);
    expect(reprint.body.data.sale.items[0]).toMatchObject({ unitPrice: 48_000, regularPrice: 50_000 });
  });

  it('deducts the unit quantity for a box', async () => {
    const { accessToken } = await loginAs('cashier');
    const biscuits = await createBiscuits();

    const response = await sell(accessToken, {
      items: [
        { productId: String(biscuits._id), unitId: String(biscuits.units[0]._id), count: 1 },
      ],
      expectedTotal: 40_000,
    }).expect(201);

    expect(response.body.data.sale.items[0]).toMatchObject({ count: 1, quantity: 8 });
    expect(response.body.data.stock).toEqual([
      { productId: String(biscuits._id), shopQuantity: 12 },
    ]);
  });

  it('rounds each line half up and the bill to the nearest rupee', async () => {
    const { accessToken } = await loginAs('cashier');
    const rice = await createProduct({
      name: 'Rice',
      unitType: 'weight',
      salePrice: 33_300,
      stock: { warehouse: 0, shop: 5000 },
    });

    // 333 g at Rs 333/kg = 11088.9 paisa -> 11089; the bill rounds to 11100.
    const response = await sell(accessToken, {
      items: [{ productId: String(rice._id), quantity: 333 }],
      expectedTotal: 11_100,
    }).expect(201);

    expect(response.body.data.sale).toMatchObject({
      subtotal: 11_089,
      roundOff: 11,
      total: 11_100,
      change: 0,
    });
  });

  it('shows the line cost to management only', async () => {
    const { accessToken } = await loginAs('manager');
    const surf = await createSurf();

    const response = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 2 }],
      expectedTotal: 60_000,
    }).expect(201);

    expect(response.body.data.sale.items[0].lineCost).toBe(50_000);
  });

  it('accepts 200 lines, beyond the global 10kb body limit', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf(1000);
    const items = Array.from({ length: 200 }, () => ({
      productId: String(surf._id),
      unitId: String(unitOf(surf, 'Regular')._id),
      count: 1,
    }));

    const response = await sell(accessToken, { items, expectedTotal: 6_000_000 }).expect(201);

    expect(response.body.data.sale.items).toHaveLength(200);
    expect(await shopQuantity(surf)).toBe(800);
  });
});

describe('POST /api/sales discount', () => {
  const setCashierCap = (percent) =>
    Settings.create({ key: 'app', maxCashierDiscountPercent: percent });

  it('lets a cashier discount up to the configured cap', async () => {
    await setCashierCap(5);
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 2 }],
      discount: 3000,
      expectedTotal: 57_000,
    }).expect(201);

    expect(response.body.data.sale).toMatchObject({ subtotal: 60_000, discount: 3000 });
  });

  it('rejects a cashier discount above the cap', async () => {
    await setCashierCap(5);
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 2 }],
      discount: 3001,
      expectedTotal: 57_000,
    }).expect(400);

    expect(response.body.error.code).toBe('DISCOUNT_NOT_ALLOWED');
    expect(await Sale.countDocuments()).toBe(0);
  });

  it('rejects any cashier discount with the default cap of 0', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 1 }],
      discount: 100,
      expectedTotal: 29_900,
    }).expect(400);

    expect(response.body.error.code).toBe('DISCOUNT_NOT_ALLOWED');
  });

  it.each(['manager', 'super_admin'])('lets the %s discount up to the subtotal', async (role) => {
    const { accessToken } = await loginAs(role);
    // No cost yet, so only the subtotal limits the discount.
    const surf = await createSurf();
    await Product.updateOne({ _id: surf._id }, { avgCost: 0 });

    const full = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 1 }],
      discount: 30_000,
      expectedTotal: 0,
    }).expect(201);
    expect(full.body.data.sale.total).toBe(0);

    const over = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 1 }],
      discount: 30_001,
      expectedTotal: 0,
    }).expect(400);
    expect(over.body.error.code).toBe('DISCOUNT_NOT_ALLOWED');
  });
});

describe('POST /api/sales item discount', () => {
  const setCashierCap = (percent) =>
    Settings.create({ key: 'app', maxCashierDiscountPercent: percent });

  it('takes the Rs off the line, so the subtotal is after it', async () => {
    await setCashierCap(5);
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 2, discount: 3000 }],
      expectedTotal: 57_000,
    }).expect(201);

    const { sale } = response.body.data;
    expect(sale).toMatchObject({ subtotal: 57_000, discount: 0, total: 57_000 });
    expect(sale.items[0]).toMatchObject({ unitPrice: 30_000, discount: 3000, lineTotal: 57_000 });
  });

  it('limits a cashier on each item, not on the bill', async () => {
    await setCashierCap(5);
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();
    const biscuits = await createBiscuits();

    // 5% of Rs 600 is Rs 30 and 5% of Rs 100 is Rs 5: each line is within its own limit.
    await sell(accessToken, {
      items: [
        { productId: String(surf._id), quantity: 2, discount: 3000 },
        { productId: String(biscuits._id), quantity: 2, discount: 500 },
      ],
      expectedTotal: 66_500,
    }).expect(201);

    // Rs 5.01 off Rs 100 of biscuits is over 5%, even though the whole bill is not.
    const over = await sell(accessToken, {
      items: [
        { productId: String(surf._id), quantity: 2 },
        { productId: String(biscuits._id), quantity: 2, discount: 501 },
      ],
      expectedTotal: 69_499,
    }).expect(400);

    expect(over.body.error).toMatchObject({
      code: 'DISCOUNT_NOT_ALLOWED',
      message: 'Cashiers can give at most 5% off an item (Biscuits)',
    });
    expect(await Sale.countDocuments()).toBe(1);
  });

  it('refuses any item discount from a cashier with the default limit of 0', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 1, discount: 100 }],
      expectedTotal: 29_900,
    }).expect(400);

    expect(response.body.error.code).toBe('DISCOUNT_NOT_ALLOWED');
  });

  it.each(['manager', 'super_admin'])('lets the %s take an item down to 0, not below', async (role) => {
    const { accessToken } = await loginAs(role);
    // No cost yet, so only the price limits the discount.
    const surf = await createSurf();
    await Product.updateOne({ _id: surf._id }, { avgCost: 0 });

    const free = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 1, discount: 30_000 }],
      expectedTotal: 0,
    }).expect(201);
    expect(free.body.data.sale.items[0].lineTotal).toBe(0);

    const over = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 1, discount: 30_001 }],
      expectedTotal: 0,
    }).expect(400);
    expect(over.body.error).toMatchObject({
      code: 'DISCOUNT_NOT_ALLOWED',
      message: 'The discount on Excel Surf is more than its price',
    });
  });

  it('works on an offer unit and with a bill discount on top', async () => {
    await setCashierCap(5);
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    // Promo Rs 275 x2 = 550, Rs 20 off it = 530; then Rs 26 off the bill (under 5% of 530).
    const response = await sell(accessToken, {
      items: [
        { productId: String(surf._id), unitId: String(unitOf(surf, 'Promo')._id), count: 2, discount: 2000 },
      ],
      discount: 2600,
      expectedTotal: 50_400,
    }).expect(201);

    const { sale } = response.body.data;
    expect(sale).toMatchObject({ subtotal: 53_000, discount: 2600, total: 50_400 });
    expect(sale.items[0]).toMatchObject({ regularPrice: 30_000, discount: 2000, lineTotal: 53_000 });
  });

  it('refunds a return from what the discounted line was paid', async () => {
    const manager = await loginAs('manager');
    const surf = await createSurf();
    const sold = await sell(manager.accessToken, {
      items: [{ productId: String(surf._id), quantity: 2, discount: 6000 }],
      expectedTotal: 54_000,
    }).expect(201);
    const [line] = sold.body.data.sale.items;

    const response = await authed('post', `/api/sales/${sold.body.data.sale.id}/returns`, manager.accessToken)
      .send({ items: [{ lineId: line.id, quantity: 1, restock: true }], reason: 'Damaged pack' })
      .expect(201);

    expect(response.body.data.return.refundTotal).toBe(27_000);
  });

  it('counts item discounts in the sales summary, with gross before them', async () => {
    const manager = await loginAs('manager');
    const surf = await createSurf();
    await sell(manager.accessToken, {
      items: [{ productId: String(surf._id), quantity: 2, discount: 6000 }],
      discount: 4000,
      expectedTotal: 50_000,
    }).expect(201);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());

    const response = await authed(
      'get',
      `/api/reports/sales-summary?dateFrom=${today}&dateTo=${today}`,
      manager.accessToken,
    ).expect(200);

    expect(response.body.data.summary).toMatchObject({
      grossSales: 60_000,
      discounts: 10_000,
      netSales: 50_000,
    });
  });
});

describe('POST /api/sales discount below cost', () => {
  // Surf: Rs 300 a pack, average cost Rs 250.
  it.each(['cashier', 'manager', 'super_admin'])(
    'stops the %s from taking an item below its cost, without showing the cost',
    async (role) => {
      await Settings.create({ key: 'app', maxCashierDiscountPercent: 100 });
      const { accessToken } = await loginAs(role);
      const surf = await createSurf();

      await sell(accessToken, {
        items: [{ productId: String(surf._id), quantity: 2, discount: 10_000 }],
        expectedTotal: 50_000,
      }).expect(201);
      const below = await sell(accessToken, {
        items: [{ productId: String(surf._id), quantity: 2, discount: 10_001 }],
        expectedTotal: 49_999,
      }).expect(400);

      expect(below.body.error).toEqual({
        code: 'DISCOUNT_BELOW_COST',
        message: 'The discount on Excel Surf takes it below its cost. Give less.',
        details: [{ productId: String(surf._id) }],
      });
    },
  );

  it.each(['cashier', 'manager', 'super_admin'])(
    'stops the %s from taking the bill below its cost',
    async (role) => {
      await Settings.create({ key: 'app', maxCashierDiscountPercent: 100 });
      const { accessToken } = await loginAs(role);
      const surf = await createSurf();
      const biscuits = await createBiscuits();
      // Rs 600 + Rs 100 = Rs 700; cost Rs 500 + Rs 80 = Rs 580.
      const items = [
        { productId: String(surf._id), quantity: 2 },
        { productId: String(biscuits._id), quantity: 2 },
      ];

      await sell(accessToken, { items, discount: 12_000, expectedTotal: 58_000 }).expect(201);
      const below = await sell(accessToken, { items, discount: 12_100, expectedTotal: 57_900 }).expect(
        400,
      );

      expect(below.body.error).toMatchObject({
        code: 'DISCOUNT_BELOW_COST',
        message: 'The bill discount takes the bill below its cost. Give less.',
      });
    },
  );

  it('still sells an item priced below its cost when it has no discount', async () => {
    const { accessToken } = await loginAs('manager');
    const surf = await createSurf();
    await Product.updateOne({ _id: surf._id }, { avgCost: 35_000 });

    await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 1 }],
      expectedTotal: 30_000,
    }).expect(201);
    const discounted = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 1, discount: 100 }],
      expectedTotal: 29_900,
    }).expect(400);

    expect(discounted.body.error.code).toBe('DISCOUNT_BELOW_COST');
  });
});

describe('POST /api/sales checks', () => {
  it('returns PRICE_CHANGED with the server total and writes nothing', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 1 }],
      expectedTotal: 25_000,
    }).expect(409);

    expect(response.body.error).toMatchObject({
      code: 'PRICE_CHANGED',
      details: { total: 30_000 },
    });
    expect(await Sale.countDocuments()).toBe(0);
    expect(await shopQuantity(surf)).toBe(20);
  });

  it('rejects cash below the total', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, {
      items: [{ productId: String(surf._id), quantity: 1 }],
      expectedTotal: 30_000,
      cashReceived: 29_999,
    }).expect(400);

    expect(response.body.error.code).toBe('CASH_INSUFFICIENT');
    expect(await Sale.countDocuments()).toBe(0);
  });

  it('rejects missing and inactive products with their ids', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();
    const inactive = await createProduct({ name: 'Old Stock', isActive: false });
    const missingId = '64b000000000000000000000';

    const response = await sell(accessToken, {
      items: [
        { productId: String(surf._id), quantity: 1 },
        { productId: String(inactive._id), quantity: 1 },
        { productId: missingId, quantity: 1 },
      ],
      expectedTotal: 30_000,
    }).expect(400);

    expect(response.body.error.code).toBe('PRODUCT_UNAVAILABLE');
    expect(response.body.error.details).toEqual([
      { productId: String(inactive._id) },
      { productId: missingId },
    ]);
  });

  it('accepts product and unit ids in upper case', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();

    const response = await sell(accessToken, {
      items: [
        {
          productId: String(surf._id).toUpperCase(),
          unitId: String(unitOf(surf, 'Promo')._id).toUpperCase(),
          count: 1,
        },
      ],
      expectedTotal: 27_500,
    }).expect(201);

    expect(response.body.data.sale.items[0].productId).toBe(String(surf._id));
  });

  it('rejects a unit that does not belong to the product', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();
    const biscuits = await createBiscuits();

    const response = await sell(accessToken, {
      items: [{ productId: String(surf._id), unitId: String(biscuits.units[0]._id), count: 1 }],
      expectedTotal: 40_000,
    }).expect(400);

    expect(response.body.error.code).toBe('UNIT_NOT_FOUND');
  });

  it('rejects a unit line above the quantity limit', async () => {
    const { accessToken } = await loginAs('cashier');
    const biscuits = await createBiscuits();

    const response = await sell(accessToken, {
      items: [
        { productId: String(biscuits._id), unitId: String(biscuits.units[0]._id), count: 125_001 },
      ],
      expectedTotal: 0,
    }).expect(400);

    expect(response.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'items.0.count', message: 'Quantity is too large' }],
    });
  });

  it.each([
    ['no items', { items: [] }],
    ['more than 200 items', { items: Array(201).fill({ productId: 'a'.repeat(24), quantity: 1 }) }],
    ['a line with both a unit and a quantity', {
      items: [{ productId: 'a'.repeat(24), unitId: 'b'.repeat(24), count: 1, quantity: 5 }],
    }],
    ['a fractional quantity', { items: [{ productId: 'a'.repeat(24), quantity: 1.5 }] }],
    ['an invalid request id', {
      clientRequestId: 'not-a-uuid',
      items: [{ productId: 'a'.repeat(24), quantity: 1 }],
    }],
    ['an unknown field', { items: [{ productId: 'a'.repeat(24), quantity: 1 }], cashier: 'x' }],
  ])('rejects %s', async (label, body) => {
    const { accessToken } = await loginAs('cashier');

    const response = await sell(accessToken, { expectedTotal: 0, ...body }).expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/sales past the shop stock', () => {
  const warehouseQuantity = async (product) =>
    (await Stock.findOne({ product: product._id, location: 'warehouse' }).lean()).quantity;

  /** Surf with 2 packs in the shop and `warehouse` packs in the warehouse. */
  const createShortSurf = (warehouse) =>
    createProduct({
      name: 'Excel Surf',
      unitType: 'piece',
      salePrice: 30_000,
      avgCost: 25_000,
      stock: { shop: 2, warehouse },
    });

  const cartOf = (product, quantities) => ({
    items: quantities.map((quantity) => ({ productId: String(product._id), quantity })),
    expectedTotal: 30_000 * quantities.reduce((sum, quantity) => sum + quantity, 0),
  });

  it('asks first, listing the shop and warehouse stock', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createShortSurf(10);

    const response = await sell(accessToken, cartOf(surf, [5])).expect(409);

    expect(response.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(response.body.error.details).toEqual([
      {
        productId: String(surf._id),
        productName: 'Excel Surf',
        location: 'shop',
        requested: 5,
        available: 2,
        warehouseAvailable: 10,
        shopOnly: false,
      },
    ]);
    expect(await shopQuantity(surf)).toBe(2);
    expect(await Sale.countDocuments()).toBe(0);
  });

  it('takes the rest from the warehouse once the cashier allows it', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createShortSurf(10);

    const response = await sell(accessToken, {
      ...cartOf(surf, [1, 4]),
      allowShortStock: true,
    }).expect(201);

    expect(response.body.data.stock).toEqual([{ productId: String(surf._id), shopQuantity: 0 }]);
    expect(await shopQuantity(surf)).toBe(0);
    expect(await warehouseQuantity(surf)).toBe(7);
    const movements = await StockMovement.find({ type: 'sale' }).sort({ location: 1 }).lean();
    expect(movements.map((row) => [row.location, row.quantity, row.balanceAfter])).toEqual([
      ['shop', -2, 0],
      ['warehouse', -3, 7],
    ]);
    const sale = await Sale.findById(response.body.data.sale.id).lean();
    expect(sale.items.map((item) => item.warehouseQuantity)).toEqual([0, 3]);
  });

  it('goes below zero in the warehouse when both are short, and a void puts it back', async () => {
    const { accessToken } = await loginAs('manager');
    const surf = await createShortSurf(1);

    const response = await sell(accessToken, {
      ...cartOf(surf, [5]),
      allowShortStock: true,
    }).expect(201);
    expect(await shopQuantity(surf)).toBe(0);
    expect(await warehouseQuantity(surf)).toBe(-2);

    await authed('post', `/api/sales/${response.body.data.sale.id}/void`, accessToken)
      .send({ reason: 'Mistake' })
      .expect(200);

    expect(await shopQuantity(surf)).toBe(2);
    expect(await warehouseQuantity(surf)).toBe(1);
  });

  it('takes a shop-only product below zero in the shop', async () => {
    const { accessToken } = await loginAs('cashier');
    const chicken = await createProduct({
      name: 'Chicken',
      shopOnly: true,
      salePrice: 60_000,
      stock: { shop: 1000 },
    });
    const cart = {
      items: [{ productId: String(chicken._id), quantity: 1500 }],
      expectedTotal: 90_000,
    };

    const asked = await sell(accessToken, cart).expect(409);
    expect(asked.body.error.details).toEqual([
      expect.objectContaining({ available: 1000, warehouseAvailable: 0, shopOnly: true }),
    ]);

    await sell(accessToken, { ...cart, allowShortStock: true }).expect(201);
    expect(await shopQuantity(chicken)).toBe(-500);
    expect(await warehouseQuantity(chicken)).toBe(0);
  });
});

describe('POST /api/sales stock', () => {
  it('blocks a short sale without any partial write', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf(5);
    const daal = await createDaal(400);

    const response = await sell(accessToken, {
      items: [
        { productId: String(surf._id), quantity: 2 },
        { productId: String(daal._id), unitId: String(unitOf(daal, '500 g')._id), count: 1 },
      ],
      expectedTotal: 85_000,
    }).expect(409);

    expect(response.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(response.body.error.details).toEqual([
      expect.objectContaining({
        productId: String(daal._id),
        location: 'shop',
        requested: 500,
        available: 400,
      }),
    ]);
    expect(await shopQuantity(surf)).toBe(5);
    expect(await shopQuantity(daal)).toBe(400);
    expect(await Sale.countDocuments()).toBe(0);
    expect(await StockMovement.countDocuments({ type: 'sale' })).toBe(0);
    expect(await Counter.findById('sale')).toBeNull();
  });

  it('sells the last stock only once when two tills race for it', async () => {
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    const surf = await createSurf(3);
    const cart = { items: [{ productId: String(surf._id), quantity: 3 }], expectedTotal: 90_000 };

    const responses = await Promise.all([
      sell(cashier.accessToken, cart),
      sell(manager.accessToken, cart),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await shopQuantity(surf)).toBe(0);
    expect(await Sale.countDocuments()).toBe(1);
  });

  it('numbers invoices in sequence', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();
    const cart = { items: [{ productId: String(surf._id), quantity: 1 }], expectedTotal: 30_000 };

    const first = await sell(accessToken, cart).expect(201);
    const second = await sell(accessToken, cart).expect(201);

    expect(first.body.data.sale.invoiceNo).toBe('INV-000001');
    expect(second.body.data.sale.invoiceNo).toBe('INV-000002');
  });
});

describe('POST /api/sales idempotency', () => {
  it('replays the recorded sale for the same request id with 200', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();
    const body = {
      clientRequestId: crypto.randomUUID(),
      items: [{ productId: String(surf._id), quantity: 2 }],
      expectedTotal: 60_000,
    };

    const first = await sell(accessToken, body).expect(201);
    const replay = await sell(accessToken, body).expect(200);

    expect(replay.body.data.sale).toEqual(first.body.data.sale);
    expect(replay.body.data.stock).toEqual([{ productId: String(surf._id), shopQuantity: 18 }]);
    expect(await shopQuantity(surf)).toBe(18);
    expect(await Sale.countDocuments()).toBe(1);
  });

  it('records a concurrent duplicate only once', async () => {
    const { accessToken } = await loginAs('cashier');
    const surf = await createSurf();
    const body = {
      clientRequestId: crypto.randomUUID(),
      items: [{ productId: String(surf._id), quantity: 2 }],
      expectedTotal: 60_000,
    };

    const responses = await Promise.all([sell(accessToken, body), sell(accessToken, body)]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    expect(responses[0].body.data.sale.id).toBe(responses[1].body.data.sale.id);
    expect(await shopQuantity(surf)).toBe(18);
    expect(await Sale.countDocuments()).toBe(1);
    expect(await StockMovement.countDocuments({ type: 'sale' })).toBe(1);
  });

  it('rejects the same request id from another user', async () => {
    const cashier = await loginAs('cashier');
    const other = await loginAs('cashier', 'other.cashier@example.com');
    const surf = await createSurf();
    const body = {
      clientRequestId: crypto.randomUUID(),
      items: [{ productId: String(surf._id), quantity: 1 }],
      expectedTotal: 30_000,
    };

    await sell(cashier.accessToken, body).expect(201);
    const response = await sell(other.accessToken, body).expect(409);

    expect(response.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await shopQuantity(surf)).toBe(19);
  });
});
