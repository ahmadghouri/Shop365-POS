const crypto = require('node:crypto');
const { Types } = require('mongoose');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { recordAudit } = require('../../src/lib/audit');
const { PurchaseOrder } = require('../../src/models/PurchaseOrder');
const { Sale } = require('../../src/models/Sale');
const { Stock } = require('../../src/models/Stock');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct, createSupplier } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();
const OTHER_ID = '0123456789abcdef01234567';
const NO_SALES = {
  quantity: 0,
  revenue: 0,
  cost: 0,
  costPending: 0,
  costPendingLines: 0,
  discount: 0,
  grossProfit: 0,
  margin: null,
};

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
      noCostProducts: 0,
      discount: 0,
      stockLoss: { value: 0, count: 0, noCostItems: 0 },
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
      noCost: false,
      sold: NO_SALES,
      writtenOff: { quantity: 0, value: 0, noCost: false },
      profitAfterLoss: 0,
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
      sold: { revenue: 0, cost: 0, costPendingLines: 0, discount: 0, grossProfit: 0, margin: null },
      writtenOff: { value: 0 },
      profitAfterLoss: 0,
    });
    expect(pagination).toEqual({ page: 1, limit: 50, total: 3, totalPages: 1 });
  });

  it('leaves products without a cost out of the expected profit and margin', async () => {
    await createStock();
    // 10 pieces at Rs 100 that were never bought, so they have no cost yet.
    const gift = await createProduct({
      name: 'Gift Pack',
      unitType: 'piece',
      salePrice: 10_000,
      avgCost: 0,
      stock: { shop: 10 },
    });
    const { accessToken } = await loginAs('manager');

    const response = await authed('/api/reports/stock-overview', accessToken).expect(200);
    const report = await authed(`/api/reports/products/${gift._id}`, accessToken).expect(200);

    const { summary, totals, products } = response.body.data;
    expect(summary).toMatchObject({
      stockValue: 755_000,
      retailValue: 1_025_000,
      expectedProfit: 170_000,
      margin: 18.4,
      noCostProducts: 1,
    });
    expect(products.find((row) => row.productId === String(gift._id))).toMatchObject({
      stockValue: 0,
      retailValue: 100_000,
      expectedProfit: null,
      margin: null,
      noCost: true,
    });
    expect(totals).toMatchObject({
      stockValue: 755_000,
      retailValue: 1_025_000,
      expectedProfit: 170_000,
      margin: 18.4,
    });
    expect(report.body.data.product).toMatchObject({ expectedProfit: null, noCost: true });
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

  it('sorts by each value, with products without a margin last', async () => {
    const { rice } = await createStock();
    await createProduct({ name: 'Gift', unitType: 'piece', salePrice: 1_000, stock: { shop: 100 } });
    const { accessToken } = await loginAs('manager');
    // Only rice is sold: Rs 100 revenue, Rs 25 profit.
    await sell(accessToken, [{ productId: String(rice._id), quantity: 500 }], {
      expectedTotal: 10_000,
    });
    const names = (sort) =>
      authed(`/api/reports/stock-overview?sort=${sort}`, accessToken)
        .expect(200)
        .then((response) => response.body.data.products.map((row) => row.name));

    expect(await names('retail')).toEqual(['Excel Surf', 'Rice', 'Gift', 'Cooking Oil']);
    expect(await names('expectedProfit')).toEqual(['Excel Surf', 'Rice', 'Cooking Oil', 'Gift']);
    expect(await names('marginHigh')).toEqual(['Rice', 'Excel Surf', 'Cooking Oil', 'Gift']);
    expect(await names('marginLow')).toEqual(['Cooking Oil', 'Excel Surf', 'Rice', 'Gift']);
    expect((await names('earned'))[0]).toBe('Rice');
    await authed('/api/reports/stock-overview?sort=other', accessToken).expect(400);
  });

  it('keeps one kind of stock, at the chosen location only', async () => {
    const { rice } = await createStock();
    await createProduct({ name: 'Gift', unitType: 'piece', salePrice: 1_000, stock: { shop: 5 } });
    await createProduct({ name: 'Loss Leader', unitType: 'piece', salePrice: 900, avgCost: 1_000 });
    await Stock.updateOne(
      { product: rice._id, location: 'shop' },
      { $set: { lowStockThreshold: 2_500 } },
    );
    const { accessToken } = await loginAs('manager');
    await sell(accessToken, [{ productId: String(rice._id), quantity: 500 }], {
      expectedTotal: 10_000,
    });
    const overview = (query) =>
      authed(`/api/reports/stock-overview?sort=name&${query}`, accessToken)
        .expect(200)
        .then((response) => response.body.data);
    const names = async (query) => (await overview(query)).products.map((row) => row.name);

    expect(await names('stock=in')).toEqual(['Cooking Oil', 'Excel Surf', 'Gift', 'Rice']);
    expect(await names('stock=in&location=shop')).toEqual(['Cooking Oil', 'Gift', 'Rice']);
    expect(await names('stock=low')).toEqual(['Rice']);
    expect(await names('stock=low&location=warehouse')).toEqual([]);
    expect(await names('stock=out')).toEqual(['Loss Leader']);
    expect(await names('stock=out&location=shop')).toEqual(['Excel Surf', 'Loss Leader']);
    expect(await names('stock=minus')).toEqual(['Excel Surf']);
    expect(await names('stock=minus&location=warehouse')).toEqual([]);
    expect(await names('stock=unsold')).toEqual(['Cooking Oil', 'Excel Surf', 'Gift']);
    expect(await names('stock=noCost')).toEqual(['Gift']);
    expect(await names('stock=belowCost')).toEqual(['Loss Leader']);

    // The totals and pages follow the filter; the summary does not.
    const all = await overview('');
    const minus = await overview('stock=minus');
    expect(minus.totals.stockValue).toBe(500_000);
    expect(minus.pagination.total).toBe(1);
    expect(minus.summary).toEqual(all.summary);
    await authed('/api/reports/stock-overview?stock=other', accessToken).expect(400);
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
      const { quantity, revenue, cost, costPending, costPendingLines, grossProfit, margin } = row;
      const listed = products.find((product) => product.productId === row.productId);
      expect(listed.sold).toEqual({
        quantity,
        revenue,
        cost,
        costPending,
        costPendingLines,
        discount: expect.any(Number),
        grossProfit,
        margin,
      });
    }
    expect(products.map((row) => row.name)).toEqual(['Excel Surf', 'Rice', 'Cooking Oil']);
    expect(products[1].sold).toEqual({
      quantity: 1_500,
      revenue: 27_000,
      cost: 22_500,
      costPending: 0,
      costPendingLines: 0,
      discount: 3_000,
      grossProfit: 4_500,
      margin: 16.7,
    });
    expect(totals.sold).toEqual({ ...profit.body.data.totals, discount: 9_000 });
  });

  it('counts item discounts and each line share of the bill discount, but not voided bills', async () => {
    const { rice, surf } = await createStock();
    const { accessToken } = await loginAs('manager');

    // Rice Rs 300 less Rs 20 on the item, surf Rs 600, then Rs 88 off the Rs 880 bill.
    await sell(
      accessToken,
      [
        { productId: String(rice._id), quantity: 1_500, discount: 2_000 },
        { productId: String(surf._id), quantity: 2 },
      ],
      { discount: 8_800, expectedTotal: 79_200 },
    );
    const voided = await sell(
      accessToken,
      [{ productId: String(surf._id), quantity: 1, discount: 1_000 }],
      { expectedTotal: 29_000 },
    );
    await post(`/api/sales/${voided.id}/void`, accessToken, { reason: 'Mistake' }).expect(200);

    const overview = await authed('/api/reports/stock-overview', accessToken).expect(200);

    const { products, totals, summary } = overview.body.data;
    const discountOf = (product) =>
      products.find((row) => row.productId === String(product._id)).sold.discount;
    // Rs 20 item discount plus 280/880 of Rs 88; surf gets the rest of the bill discount.
    expect(discountOf(rice)).toBe(2_000 + 2_800);
    expect(discountOf(surf)).toBe(6_000);
    expect(totals.sold.discount).toBe(10_800);
    expect(summary.discount).toBe(10_800);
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
    const { quantity, revenue, cost, costPending, costPendingLines, grossProfit, margin } =
      profit.body.data.products.find((row) => row.productId === String(rice._id));
    expect(period).toEqual({
      quantity,
      revenue,
      cost,
      costPending,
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
      costPending,
      costPendingLines,
      grossProfit,
      margin,
      purchasedQuantity: 5_000,
    });
    expect(months.slice(0, -1).every((row) => row.quantity === 0 && row.purchasedQuantity === 0)).toBe(
      true,
    );
  });
});

describe('cost settled after selling below zero', () => {
  /** Writes fields of one sale line straight to the database, whether or not the schema has them. */
  const setLine = (sale, index, fields) =>
    Sale.collection.updateOne(
      { _id: new Types.ObjectId(sale.id) },
      {
        $set: Object.fromEntries(
          Object.entries(fields).map(([field, value]) => [`items.${index}.${field}`, value]),
        ),
      },
    );

  const reports = (token, paths) =>
    Promise.all(
      paths.map((path) =>
        authed(`/api/reports/${path}`, token)
          .expect(200)
          .then((response) => response.body.data),
      ),
    );

  it("counts the settled cost on the sale's date in every profit figure", async () => {
    // 6 sold at Rs 50 with no stock, then 10 received at Rs 45: 4 left, the 6 settled at Rs 270.
    const biscuits = await createProduct({
      name: 'Biscuits',
      unitType: 'piece',
      salePrice: 5_000,
      avgCost: 4_500,
      lastCost: 4_500,
      stock: { shop: 10 },
    });
    const { accessToken } = await loginAs('manager');
    const sale = await sell(accessToken, [{ productId: String(biscuits._id), quantity: 6 }], {
      expectedTotal: 30_000,
    });
    await setLine(sale, 0, { lineCost: 0, costAdjustment: 27_000, costPending: 0 });

    const [profit, overview, report, stockValue, summary, byDay] = await reports(accessToken, [
      'profit',
      'stock-overview',
      `products/${biscuits._id}`,
      'stock-value',
      'sales-summary',
      'sales-by-day',
    ]);

    const sold = { quantity: 6, revenue: 30_000, cost: 27_000, grossProfit: 3_000, margin: 10 };
    const settled = { costPending: 0, costPendingLines: 0 };
    expect(profit.totals).toEqual({
      revenue: 30_000,
      cost: 27_000,
      costPendingLines: 0,
      grossProfit: 3_000,
      margin: 10,
    });
    expect(profit.products).toEqual([expect.objectContaining({ ...sold, ...settled })]);
    expect(overview.products[0]).toMatchObject({
      productId: String(biscuits._id),
      quantity: { warehouse: 0, shop: 4, total: 4 },
      avgCost: 4_500,
      stockValue: 18_000,
    });
    expect(overview.products[0].sold).toEqual({ ...sold, ...settled, discount: 0 });
    expect(overview.totals.sold).toEqual({ ...profit.totals, discount: 0 });
    expect(overview.summary.stockValue).toBe(18_000);
    expect(report.product).toMatchObject({ avgCost: 4_500, stockValue: 18_000 });
    expect(report.period).toEqual({
      ...sold,
      costPending: 0,
      refunds: 0,
      returnedQuantity: 0,
      purchased: { quantity: 0, amount: 0 },
    });
    expect(stockValue.total).toBe(18_000);
    expect(summary.summary.grossProfit).toBe(3_000);
    expect(summary.costPendingLines).toBe(0);
    expect(byDay.totals.grossProfit).toBe(3_000);
  });

  it('counts pieces still waiting for a cost, without voided sales, and reads old sales', async () => {
    const { rice, surf, oil } = await createStock();
    const { accessToken } = await loginAs('manager');
    const riceLine = (quantity) => ({ productId: String(rice._id), quantity });
    const surfLine = (quantity) => ({ productId: String(surf._id), quantity });
    const first = await sell(accessToken, [riceLine(1_000), surfLine(2)], { expectedTotal: 80_000 });
    const second = await sell(accessToken, [surfLine(1)], { expectedTotal: 30_000 });
    const voided = await sell(accessToken, [surfLine(1)], { expectedTotal: 30_000 });
    const old = await sell(accessToken, [riceLine(500)], { expectedTotal: 10_000 });
    await post(`/api/sales/${voided.id}/void`, accessToken, { reason: 'Mistake' }).expect(200);

    // 400 g of the rice wait for a cost and its stale cost was settled Rs 30 lower; no surf has one yet.
    await setLine(first, 0, { lineCost: 12_000, costAdjustment: -3_000, costPending: 400 });
    await setLine(first, 1, { lineCost: 0, costAdjustment: 0, costPending: 2 });
    await setLine(second, 0, { lineCost: 0, costAdjustment: 0, costPending: 1 });
    await setLine(voided, 0, { lineCost: 0, costAdjustment: 0, costPending: 1 });
    // Saved before the settlement fields existed.
    await Sale.collection.updateOne(
      { _id: new Types.ObjectId(old.id) },
      {
        $set: { 'items.0.lineCost': 7_500 },
        $unset: { 'items.0.costAdjustment': '', 'items.0.costPending': '' },
      },
    );

    const [profit, summary, byDay, overview, riceReport, surfReport] = await reports(accessToken, [
      'profit',
      'sales-summary',
      'sales-by-day',
      'stock-overview',
      `products/${rice._id}`,
      `products/${surf._id}`,
    ]);

    // Rice: 9000 + 7500 cost on Rs 300 of sales. Surf: Rs 900 of sales with no cost yet.
    const riceSold = {
      quantity: 1_500,
      revenue: 30_000,
      cost: 16_500,
      costPending: 400,
      costPendingLines: 1,
      grossProfit: 13_500,
      margin: 45,
    };
    const surfSold = {
      quantity: 3,
      revenue: 90_000,
      cost: 0,
      costPending: 3,
      costPendingLines: 2,
      grossProfit: 90_000,
      margin: 100,
    };
    const totals = {
      revenue: 120_000,
      cost: 16_500,
      costPendingLines: 3,
      grossProfit: 103_500,
      margin: 86.3,
    };
    expect(profit.totals).toEqual(totals);
    expect(profit.products).toEqual([
      expect.objectContaining({ productId: String(surf._id), ...surfSold }),
      expect.objectContaining({ productId: String(rice._id), ...riceSold }),
    ]);
    expect(profit.categories.map((row) => [row.id, row.costPendingLines])).toEqual([
      [String(surf.category), 2],
      [String(rice.category), 1],
    ]);
    expect(summary.costPendingLines).toBe(3);
    expect(summary.summary.grossProfit).toBe(103_500);
    expect(byDay.totals.grossProfit).toBe(103_500);

    const soldOf = (product) =>
      overview.products.find((row) => row.productId === String(product._id)).sold;
    expect(soldOf(rice)).toEqual({ ...riceSold, discount: 0 });
    expect(soldOf(surf)).toEqual({ ...surfSold, discount: 0 });
    expect(soldOf(oil)).toEqual(NO_SALES);
    expect(overview.totals.sold).toEqual({ ...totals, discount: 0 });
    expect(riceReport.period).toMatchObject({ cost: 16_500, costPending: 400 });
    expect(surfReport.period).toMatchObject({ cost: 0, costPending: 3 });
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
