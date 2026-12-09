const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { recordAudit } = require('../../src/lib/audit');
const { PurchaseOrder } = require('../../src/models/PurchaseOrder');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct, createSupplier } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();
const OTHER_ID = '0123456789abcdef01234567';
const NO_SALES = { quantity: 0, revenue: 0, cost: 0, grossProfit: 0, margin: null };

const authed = (path, token) =>
  request(app).get(path).set('Authorization', `Bearer ${token}`);

const loginAs = (role) =>
  createUserAndLogin(app, { role, email: `${role}@example.com`, name: `Test ${role}` });

const post = (path, token, body) =>
  request(app).post(path).set('Authorization', `Bearer ${token}`).send(body);

const sell = (token, items, { discount = 0, expectedTotal }) =>
  post('/api/sales', token, {
    clientRequestId: crypto.randomUUID(),
    items,
    discount,
    cashReceived: expectedTotal,
    allowShortStock: true,
    expectedTotal,
  })
    .expect(201)
    .then((response) => response.body.data.sale);

/** Rice by weight (Rs 200/kg, cost Rs 150/kg) and surf by piece (Rs 300, cost Rs 250). */
async function createStock() {
  const rice = await createProduct({
    name: 'Rice',
    salePrice: 20_000,
    avgCost: 15_000,
    lastCost: 16_000,
    stock: { warehouse: 10_000, shop: 2_500 },
  });
  const surf = await createProduct({
    name: 'Excel Surf',
    unitType: 'piece',
    salePrice: 30_000,
    avgCost: 25_000,
    lastCost: 26_000,
    stock: { warehouse: 20, shop: -3 },
  });
  // Inactive but still on the shelf, so it counts; the next one has nothing and is left out.
  const oil = await createProduct({
    name: 'Cooking Oil',
    unitType: 'volume',
    salePrice: 50_000,
    avgCost: 45_000,
    isActive: false,
    stock: { shop: 1_500 },
  });
  await createProduct({ name: 'Old Tea', unitType: 'piece', avgCost: 100, isActive: false });
  return { rice, surf, oil };
}

describe('stock overview access', () => {
  const paths = [
    '/api/reports/stock-overview',
    `/api/reports/products/${OTHER_ID}`,
    `/api/reports/products/${OTHER_ID}/sales`,
    `/api/reports/products/${OTHER_ID}/price-changes`,
  ];

  it.each(paths)('rejects %s without a token, for a cashier and without the reports permission', async (path) => {
    await request(app).get(path).expect(401);
    const cashier = await loginAs('cashier');
    const manager = await loginAs('manager');
    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['reports'] });

    const forCashier = await authed(path, cashier.accessToken).expect(403);
    const forManager = await authed(path, manager.accessToken).expect(403);

    expect(forCashier.body.error.code).toBe('PERMISSION_DENIED');
    expect(forManager.body.error.code).toBe('PERMISSION_DENIED');
  });

  it('validates the query and the product id', async () => {
    const { accessToken } = await loginAs('super_admin');

    await authed('/api/reports/stock-overview?location=office', accessToken).expect(400);
    await authed('/api/reports/stock-overview?limit=5001', accessToken).expect(400);
    await authed('/api/reports/stock-overview?sort=price', accessToken).expect(400);
    await authed('/api/reports/stock-overview?extra=1', accessToken).expect(400);
    await authed(
      '/api/reports/stock-overview?dateFrom=2026-03-02&dateTo=2026-03-01',
      accessToken,
    ).expect(400);
    await authed('/api/reports/products/not-an-id', accessToken).expect(400);
    const missing = await authed(`/api/reports/products/${OTHER_ID}`, accessToken).expect(404);
    expect(missing.body.error.code).toBe('PRODUCT_NOT_FOUND');
  });
});

describe('GET /api/reports/stock-overview', () => {
  it('values stock at average cost and sale price, minus stock as 0, like the stock value report', async () => {
    const { rice, surf, oil } = await createStock();
    const { accessToken } = await loginAs('manager');

    const response = await authed('/api/reports/stock-overview', accessToken).expect(200);
    const stockValue = await authed('/api/reports/stock-value', accessToken).expect(200);

    const { summary, totals, products, pagination } = response.body.data;
    expect(summary).toEqual({
      warehouseValue: 650_000,
      shopValue: 105_000,
      stockValue: 755_000,
      retailValue: 925_000,
      expectedProfit: 170_000,
      margin: 18.4,
    });
    expect(summary.warehouseValue).toBe(stockValue.body.data.warehouse);
    expect(summary.shopValue).toBe(stockValue.body.data.shop);
    expect(summary.stockValue).toBe(stockValue.body.data.total);
    expect(products.map((row) => row.name)).toEqual(['Excel Surf', 'Rice', 'Cooking Oil']);
    expect(products[0]).toEqual({
      productId: String(surf._id),
      name: 'Excel Surf',
      category: { id: String(surf.category), name: expect.any(String) },
      unitType: 'piece',
      units: [],
      shopOnly: false,
      isActive: true,
      quantity: { warehouse: 20, shop: -3, total: 17 },
      lowStockThreshold: { warehouse: 0, shop: 0 },
      avgCost: 25_000,
      lastCost: 26_000,
      salePrice: 30_000,
      stockValue: 500_000,
      retailValue: 600_000,
      expectedProfit: 100_000,
      margin: 16.7,
      sold: NO_SALES,
    });
    expect(products[1]).toMatchObject({
      productId: String(rice._id),
      quantity: { warehouse: 10_000, shop: 2_500, total: 12_500 },
      stockValue: 187_500,
      retailValue: 250_000,
      expectedProfit: 62_500,
      margin: 25,
    });
    expect(products[2]).toMatchObject({ productId: String(oil._id), isActive: false, stockValue: 67_500 });
    expect(totals).toEqual({
      stockValue: 755_000,
      retailValue: 925_000,
      expectedProfit: 170_000,
      margin: 18.4,
      sold: { revenue: 0, cost: 0, grossProfit: 0, margin: null },
    });
    expect(pagination).toEqual({ page: 1, limit: 50, total: 3, totalPages: 1 });
  });

  it('counts one location, filters, sorts and pages without changing the summary', async () => {
    const { rice, surf } = await createStock();
    const { accessToken } = await loginAs('manager');
    const overview = (query) =>
      authed(`/api/reports/stock-overview?${query}`, accessToken)
        .expect(200)
        .then((response) => response.body.data);

    const shop = await overview('location=shop');
    expect(shop.products.map((row) => [row.name, row.stockValue])).toEqual([
      ['Cooking Oil', 67_500],
      ['Rice', 37_500],
      ['Excel Surf', 0],
    ]);
    expect(shop.products[2].quantity).toEqual({ warehouse: 20, shop: -3, total: 17 });
    expect(shop.totals).toMatchObject({
      stockValue: 105_000,
      retailValue: 125_000,
      expectedProfit: 20_000,
      margin: 16,
    });
    expect(shop.summary.stockValue).toBe(755_000);

    const warehouse = await overview('location=warehouse');
    expect(warehouse.totals.stockValue).toBe(650_000);

    const searched = await overview('search=ric');
    expect(searched.products.map((row) => row.productId)).toEqual([String(rice._id)]);
    expect(searched.totals.stockValue).toBe(187_500);
    expect(searched.summary.stockValue).toBe(755_000);

    const inCategory = await overview(`categoryId=${surf.category}`);
    expect(inCategory.products.map((row) => row.productId)).toEqual([String(surf._id)]);

    const byName = await overview('sort=name&limit=2&page=2');
    expect(byName.products.map((row) => row.name)).toEqual(['Rice']);
    expect(byName.pagination).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
  });

  it('matches the profit report: revenue after discounts and returns, cost less restocked returns', async () => {
    const { rice, surf } = await createStock();
    const { accessToken } = await loginAs('manager');
    const riceLine = (quantity) => ({ productId: String(rice._id), quantity });
    const surfLine = (quantity) => ({ productId: String(surf._id), quantity });

    // Rs 300 of rice and Rs 600 of surf less Rs 90, then one surf back on the shelf.
    const sale = await sell(accessToken, [riceLine(1_500), surfLine(2)], {
      discount: 9_000,
      expectedTotal: 81_000,
    });
    await sell(accessToken, [surfLine(1)], { expectedTotal: 30_000 });
    const voided = await sell(accessToken, [riceLine(500)], { expectedTotal: 10_000 });
    await post(`/api/sales/${sale.id}/returns`, accessToken, {
      items: [{ lineId: sale.items[1].id, quantity: 1, restock: true }],
      reason: 'Return',
    }).expect(201);
    await post(`/api/sales/${voided.id}/void`, accessToken, { reason: 'Mistake' }).expect(200);

    const overview = await authed('/api/reports/stock-overview?sort=revenue', accessToken).expect(200);
    const profit = await authed('/api/reports/profit', accessToken).expect(200);

    const { products, totals } = overview.body.data;
    for (const row of profit.body.data.products) {
      const { quantity, revenue, cost, grossProfit, margin } = row;
      const listed = products.find((product) => product.productId === row.productId);
      expect(listed.sold).toEqual({ quantity, revenue, cost, grossProfit, margin });
    }
    expect(products.map((row) => row.name)).toEqual(['Excel Surf', 'Rice', 'Cooking Oil']);
    expect(products[1].sold).toEqual({
      quantity: 1_500,
      revenue: 27_000,
      cost: 22_500,
      grossProfit: 4_500,
      margin: 16.7,
    });
    const { revenue, cost, grossProfit, margin } = profit.body.data.totals;
    expect(totals.sold).toEqual({ revenue, cost, grossProfit, margin });
  });
});

describe('GET /api/reports/products/:productId', () => {
  it('reports stock now, sales, refunds and purchases in the range, and the last 12 months', async () => {
    const { rice, surf } = await createStock();
    const { user, accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const sale = await sell(
      accessToken,
      [
        { productId: String(rice._id), quantity: 1_500 },
        { productId: String(surf._id), quantity: 2 },
      ],
      { discount: 9_000, expectedTotal: 81_000 },
    );
    const returned = await post(`/api/sales/${sale.id}/returns`, accessToken, {
      items: [{ lineId: sale.items[0].id, quantity: 500, restock: false }],
      reason: 'Spilled',
    }).expect(201);
    const purchase = (receivedAt, quantity) =>
      PurchaseOrder.create({
        poNumber: `PO-${quantity}`,
        supplier: supplier._id,
        supplierName: supplier.name,
        status: 'received',
        items: [
          {
            product: rice._id,
            productName: 'Rice',
            unitType: 'weight',
            quantity,
            unitCost: 15_000,
            location: 'warehouse',
            receivedQuantity: quantity,
            receivedUnitCost: 15_000,
            taxAmount: 500,
          },
        ],
        orderTotal: 0,
        receivedTotal: 0,
        createdBy: user.id,
        receivedAt,
      });
    await purchase(new Date(), 5_000);
    await purchase(new Date(Date.now() - 400 * 24 * 60 * 60 * 1000), 7_000);

    const response = await authed(`/api/reports/products/${rice._id}`, accessToken).expect(200);
    const profit = await authed('/api/reports/profit', accessToken).expect(200);

    const { product, period, months } = response.body.data;
    expect(product).toMatchObject({
      productId: String(rice._id),
      name: 'Rice',
      unitType: 'weight',
      isActive: true,
      quantity: { warehouse: 10_000, shop: 1_000, total: 11_000 },
      avgCost: 15_000,
      lastCost: 16_000,
      salePrice: 20_000,
      stockValue: 165_000,
      retailValue: 220_000,
      expectedProfit: 55_000,
      margin: 25,
    });
    const { quantity, revenue, cost, grossProfit, margin } = profit.body.data.products.find(
      (row) => row.productId === String(rice._id),
    );
    expect(period).toEqual({
      quantity,
      revenue,
      cost,
      grossProfit,
      margin,
      refunds: returned.body.data.return.refundTotal,
      returnedQuantity: 500,
      purchased: { quantity: 5_000, amount: 75_500 },
    });
    expect(quantity).toBe(1_000);

    const thisMonth = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date());
    expect(months).toHaveLength(12);
    expect(months.at(-1)).toEqual({
      month: thisMonth,
      quantity,
      revenue,
      cost,
      grossProfit,
      margin,
      purchasedQuantity: 5_000,
    });
    expect(months.slice(0, -1).every((row) => row.quantity === 0 && row.purchasedQuantity === 0)).toBe(
      true,
    );
  });
});

describe('GET /api/reports/products/:productId/sales', () => {
  it('lists the product lines of every bill, newest first, a page at a time', async () => {
    const { rice, surf } = await createStock();
    const { accessToken } = await loginAs('manager');
    const first = await sell(accessToken, [{ productId: String(surf._id), quantity: 2 }], {
      expectedTotal: 60_000,
    });
    await sell(accessToken, [{ productId: String(rice._id), quantity: 500 }], {
      expectedTotal: 10_000,
    });
    const second = await sell(
      accessToken,
      [
        { productId: String(rice._id), quantity: 250 },
        { productId: String(surf._id), quantity: 1 },
      ],
      { expectedTotal: 35_000 },
    );
    await post(`/api/sales/${second.id}/void`, accessToken, { reason: 'Mistake' }).expect(200);

    const response = await authed(
      `/api/reports/products/${surf._id}/sales?limit=1`,
      accessToken,
    ).expect(200);
    const next = await authed(
      `/api/reports/products/${surf._id}/sales?limit=1&page=2`,
      accessToken,
    ).expect(200);

    expect(response.body.data).toEqual({
      sales: [
        {
          saleId: second.id,
          invoiceNo: second.invoiceNo,
          status: 'voided',
          createdAt: second.createdAt,
          lineId: second.items[1].id,
          unitType: 'piece',
          unitId: null,
          unitLabel: null,
          count: null,
          quantity: 1,
          unitPrice: 30_000,
          lineTotal: 30_000,
          returnedQuantity: 0,
        },
      ],
      pagination: { page: 1, limit: 1, total: 2, totalPages: 2 },
    });
    expect(next.body.data.sales.map((line) => [line.invoiceNo, line.status, line.quantity])).toEqual([
      [first.invoiceNo, 'completed', 2],
    ]);
  });
});

describe('GET /api/reports/products/:productId/price-changes', () => {
  it('lists sale price, fixed unit price and cost edits, newest first, one row per value', async () => {
    const { rice, surf } = await createStock();
    const { user, accessToken } = await loginAs('manager');
    const unit = (label, priceOverride, barcode = null) => ({
      label,
      quantity: 1000,
      barcode,
      priceOverride,
    });
    const audit = (entityId, changes, action = 'product.update') =>
      recordAudit({ actorId: user.id, action, entityType: 'product', entityId, changes });

    await audit(rice._id, [
      { field: 'name', from: 'Chawal', to: 'Rice' },
      { field: 'salePrice', from: 18_000, to: 20_000 },
    ]);
    await audit(rice._id, [
      {
        field: 'units',
        from: [unit('1 kg', null), unit('Bag', 95_000)],
        to: [unit('1 kg', 19_500), unit('Bag', 95_000)],
      },
      { field: 'avgCost', from: 14_000, to: 15_000 },
    ]);
    await audit(rice._id, [
      { field: 'units', from: [unit('1 kg', 19_500)], to: [unit('1 kg', 19_500, '200')] },
    ]);
    await audit(rice._id, [{ field: 'stock.shop', from: 0, to: 2_500 }], 'stock.adjust');
    await audit(surf._id, [{ field: 'salePrice', from: 28_000, to: 30_000 }]);

    const response = await authed(
      `/api/reports/products/${rice._id}/price-changes`,
      accessToken,
    ).expect(200);

    const actor = { id: user.id, name: 'Test manager' };
    const { changes, pagination } = response.body.data;
    expect(changes.map(({ field, unit: label, from, to }) => [field, label, from, to])).toEqual([
      ['unitPrice', '1 kg', null, 19_500],
      ['avgCost', null, 14_000, 15_000],
      ['salePrice', null, 18_000, 20_000],
    ]);
    expect(changes[0]).toEqual({
      id: expect.any(String),
      createdAt: expect.any(String),
      actor,
      field: 'unitPrice',
      unit: '1 kg',
      from: null,
      to: 19_500,
    });
    expect(pagination).toEqual({ page: 1, limit: 20, total: 3, totalPages: 1 });
  });
});
