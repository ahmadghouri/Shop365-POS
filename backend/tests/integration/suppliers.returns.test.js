const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { AuditLog } = require('../../src/models/AuditLog');
const { PurchaseOrder } = require('../../src/models/PurchaseOrder');
const { Stock } = require('../../src/models/Stock');
const { StockMovement } = require('../../src/models/StockMovement');
const { Supplier } = require('../../src/models/Supplier');
const { SupplierReturn } = require('../../src/models/SupplierReturn');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct, createSupplier } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

const returnItems = (token, supplier, body) =>
  authed('post', `/api/suppliers/${supplier._id}/returns`, token).send({
    clientRequestId: crypto.randomUUID(),
    location: 'warehouse',
    ...body,
  });

const line = (product, quantity, unitCost) => ({
  productId: String(product._id),
  quantity,
  ...(unitCost === undefined ? {} : { unitCost }),
});

const stockAt = async (product, location) =>
  (await Stock.findOne({ product: product._id, location }).lean()).quantity;

const balanceOf = async (supplier) => (await Supplier.findById(supplier._id).lean()).balance;

/** A received order of `product` from `supplier` at `receivedUnitCost`. */
function receivedOrder({
  supplier,
  product,
  receivedUnitCost,
  taxAmount = 0,
  receivedAt = new Date(),
  userId,
}) {
  return PurchaseOrder.create({
    poNumber: `PO-${crypto.randomUUID()}`,
    supplier: supplier._id,
    supplierName: supplier.name,
    status: 'received',
    items: [
      {
        product: product._id,
        productName: product.name,
        unitType: product.unitType,
        quantity: 1000,
        unitCost: receivedUnitCost,
        location: 'warehouse',
        receivedQuantity: 1000,
        receivedUnitCost,
        taxAmount,
      },
    ],
    orderTotal: 0,
    receivedTotal: 0,
    receivedAt,
    createdBy: userId,
  });
}

describe('POST /api/suppliers/:supplierId/returns', () => {
  it('takes stock out, lowers the balance and shows on the statement', async () => {
    const manager = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 100_000 });
    const daal = await createProduct({ avgCost: 40_000, stock: { warehouse: 5000 } });
    const oil = await createProduct({
      name: 'Oil',
      unitType: 'piece',
      salePrice: 60_000,
      avgCost: 50_000,
      stock: { warehouse: 10 },
    });
    // The latest received cost from this supplier wins over older ones.
    await receivedOrder({
      supplier,
      product: daal,
      receivedUnitCost: 38_000,
      receivedAt: new Date('2026-01-01'),
      userId: manager.user.id,
    });
    await receivedOrder({
      supplier,
      product: daal,
      receivedUnitCost: 42_000,
      receivedAt: new Date('2026-02-01'),
      userId: manager.user.id,
    });
    await receivedOrder({
      supplier,
      product: oil,
      receivedUnitCost: 50_000,
      receivedAt: new Date('2026-02-01'),
      userId: manager.user.id,
    });

    const response = await returnItems(manager.accessToken, supplier, {
      items: [line(daal, 2000), line(oil, 2, 45_000)],
      reason: ' Torn bags ',
    }).expect(201);

    // 2 kg x Rs 420 + 2 x Rs 450 = Rs 1,740.
    const { supplierReturn } = response.body.data;
    expect(supplierReturn).toEqual({
      id: expect.any(String),
      returnNumber: 'RET-000001',
      supplier: { id: String(supplier._id), name: supplier.name },
      location: 'warehouse',
      items: [
        { productId: daal.id, productName: 'Daal Mash', unitType: 'weight', quantity: 2000, unitCost: 42_000 },
        { productId: oil.id, productName: 'Oil', unitType: 'piece', quantity: 2, unitCost: 45_000 },
      ],
      total: 174_000,
      reason: 'Torn bags',
      createdBy: { id: manager.user.id, name: 'Test manager' },
      createdAt: expect.any(String),
    });
    expect(response.body.data.supplier.balance).toBe(-74_000);
    expect(await balanceOf(supplier)).toBe(-74_000);
    expect(await stockAt(daal, 'warehouse')).toBe(3000);
    expect(await stockAt(oil, 'warehouse')).toBe(8);

    const movements = await StockMovement.find().sort({ productName: 1 }).lean();
    expect(movements).toMatchObject([
      { type: 'supplier_return', quantity: -2000, balanceAfter: 3000, unitCost: 42_000 },
      { type: 'supplier_return', quantity: -2, balanceAfter: 8, unitCost: 45_000 },
    ]);
    expect(String(movements[0].ref.id)).toBe(supplierReturn.id);
    expect(await AuditLog.countDocuments({ action: 'supplier_return.create' })).toBe(1);

    const statement = await authed(
      'get',
      `/api/suppliers/${supplier._id}/statement`,
      manager.accessToken,
    ).expect(200);
    expect(statement.body.data.entries).toEqual([
      expect.objectContaining({
        kind: 'return',
        reference: 'RET-000001',
        debit: 174_000,
        credit: 0,
        balance: -74_000,
      }),
    ]);
    expect(statement.body.data.closingBalance).toBe(-74_000);
  });

  it('rejects products never received from this supplier and costs above the last one', async () => {
    const manager = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 50_000 });
    const other = await createSupplier({ name: 'Other Traders' });
    const daal = await createProduct({ avgCost: 40_000, stock: { shop: 1000 } });
    const oil = await createProduct({ name: 'Oil', unitType: 'piece', stock: { shop: 10 } });
    await receivedOrder({ supplier, product: daal, receivedUnitCost: 42_000, userId: manager.user.id });
    await receivedOrder({ supplier: other, product: oil, receivedUnitCost: 50_000, userId: manager.user.id });

    const stranger = await returnItems(manager.accessToken, supplier, {
      location: 'shop',
      items: [line(daal, 500), line(oil, 1)],
    }).expect(400);
    expect(stranger.body.error).toMatchObject({
      code: 'PRODUCT_NOT_FROM_SUPPLIER',
      details: [{ field: 'items.1.productId', productId: oil.id, productName: 'Oil' }],
    });

    const tooHigh = await returnItems(manager.accessToken, supplier, {
      location: 'shop',
      items: [line(daal, 500, 42_001)],
    }).expect(400);
    expect(tooHigh.body.error).toMatchObject({
      code: 'COST_ABOVE_LAST_RECEIVED',
      details: [{ field: 'items.0.unitCost', productId: daal.id, maxUnitCost: 42_000 }],
    });
    expect(await stockAt(daal, 'shop')).toBe(1000);
    expect(await balanceOf(supplier)).toBe(50_000);
    expect(await SupplierReturn.countDocuments()).toBe(0);
  });

  it('caps and defaults the cost at the last received cost including its taxes', async () => {
    const manager = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 100_000 });
    const daal = await createProduct({ avgCost: 48_000, stock: { warehouse: 1000 } });
    // 1 kg at Rs 400 plus Rs 80 of taxes: Rs 480 per kg.
    await receivedOrder({
      supplier,
      product: daal,
      receivedUnitCost: 40_000,
      taxAmount: 8000,
      userId: manager.user.id,
    });

    const tooHigh = await returnItems(manager.accessToken, supplier, {
      items: [line(daal, 500, 48_001)],
    }).expect(400);
    expect(tooHigh.body.error.details).toEqual([expect.objectContaining({ maxUnitCost: 48_000 })]);

    const response = await returnItems(manager.accessToken, supplier, {
      items: [line(daal, 500)],
    }).expect(201);
    expect(response.body.data.supplierReturn.total).toBe(24_000);
    expect(await balanceOf(supplier)).toBe(76_000);
  });

  it('accepts an uppercase supplier id in the path', async () => {
    const manager = await loginAs('manager');
    const supplier = await createSupplier();
    const daal = await createProduct({ stock: { warehouse: 5000 } });
    await receivedOrder({ supplier, product: daal, receivedUnitCost: 40_000, userId: manager.user.id });

    await returnItems(manager.accessToken, { _id: String(supplier._id).toUpperCase() }, {
      items: [line(daal, 1000)],
    }).expect(201);
    expect(await balanceOf(supplier)).toBe(-40_000);
  });

  it('rejects a short line with INSUFFICIENT_STOCK and changes nothing', async () => {
    const manager = await loginAs('manager');
    const { accessToken } = manager;
    const supplier = await createSupplier({ openingBalance: 50_000 });
    const daal = await createProduct({ avgCost: 40_000, stock: { warehouse: 1000 } });
    await receivedOrder({ supplier, product: daal, receivedUnitCost: 40_000, userId: manager.user.id });

    const response = await returnItems(accessToken, supplier, {
      items: [line(daal, 1500)],
    }).expect(409);

    expect(response.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(await stockAt(daal, 'warehouse')).toBe(1000);
    expect(await balanceOf(supplier)).toBe(50_000);
    expect(await SupplierReturn.countDocuments()).toBe(0);
  });

  it('applies a replayed request only once', async () => {
    const manager = await loginAs('manager');
    const { accessToken } = manager;
    const supplier = await createSupplier();
    const daal = await createProduct({ avgCost: 40_000, stock: { warehouse: 5000 } });
    await receivedOrder({ supplier, product: daal, receivedUnitCost: 40_000, userId: manager.user.id });
    const body = { clientRequestId: crypto.randomUUID(), items: [line(daal, 1000)] };

    const first = await returnItems(accessToken, supplier, body).expect(201);
    const replay = await returnItems(accessToken, supplier, body).expect(200);

    expect(replay.body.data.supplierReturn.id).toBe(first.body.data.supplierReturn.id);
    expect(await stockAt(daal, 'warehouse')).toBe(4000);
    expect(await balanceOf(supplier)).toBe(-40_000);
  });

  it('rejects repeated products, shop-only products in the warehouse and unknown suppliers', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const daal = await createProduct({ stock: { warehouse: 5000 } });
    const meat = await createProduct({ name: 'Chicken', shopOnly: true, stock: { shop: 1000 } });

    const repeated = await returnItems(accessToken, supplier, {
      items: [line(daal, 1), line(daal, 2)],
    }).expect(400);
    expect(repeated.body.error.code).toBe('DUPLICATE_ITEMS');
    const shopOnly = await returnItems(accessToken, supplier, { items: [line(meat, 1)] }).expect(400);
    expect(shopOnly.body.error.code).toBe('SHOP_ONLY_PRODUCT');
    const missing = await returnItems(accessToken, { _id: 'a'.repeat(24) }, {
      items: [line(daal, 1)],
    }).expect(404);
    expect(missing.body.error.code).toBe('SUPPLIER_NOT_FOUND');
  });

  it('rejects invalid bodies with VALIDATION_ERROR', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const daal = await createProduct({ stock: { warehouse: 5000 } });

    for (const body of [
      { items: [] },
      { items: [line(daal, 0)] },
      { items: [line(daal, 1.5)] },
      { items: [line(daal, 1, -1)] },
      { location: 'roof', items: [line(daal, 1)] },
      { items: [line(daal, 1)], balance: 0 },
    ]) {
      const response = await returnItems(accessToken, supplier, body).expect(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await SupplierReturn.countDocuments()).toBe(0);
  });

  it('needs both purchaseOrders and supplierPayments; lists returns newest first', async () => {
    const manager = await loginAs('manager');
    const cashier = await loginAs('cashier');
    const supplier = await createSupplier();
    const daal = await createProduct({ avgCost: 40_000, stock: { warehouse: 5000 } });
    await receivedOrder({ supplier, product: daal, receivedUnitCost: 40_000, userId: manager.user.id });
    await returnItems(manager.accessToken, supplier, { items: [line(daal, 100)] }).expect(201);
    await returnItems(manager.accessToken, supplier, { items: [line(daal, 200)] }).expect(201);

    await returnItems(cashier.accessToken, supplier, { items: [line(daal, 1)] }).expect(403);
    for (const key of ['purchaseOrders', 'supplierPayments']) {
      await User.updateOne({ _id: manager.user.id }, { deniedPermissions: [key] });
      const denied = await returnItems(manager.accessToken, supplier, {
        items: [line(daal, 1)],
      }).expect(403);
      expect(denied.body.error.code).toBe('PERMISSION_DENIED');
    }

    const list = await authed(
      'get',
      `/api/suppliers/${supplier._id}/returns`,
      manager.accessToken,
    ).expect(200);
    expect(list.body.data.returns.map((item) => item.returnNumber)).toEqual([
      'RET-000002',
      'RET-000001',
    ]);
    expect(list.body.data.pagination).toMatchObject({ total: 2 });
  });
});

describe('GET /api/suppliers/:supplierId/returns/:returnId', () => {
  it("returns one of the supplier's returns, 404 under another supplier", async () => {
    const manager = await loginAs('manager');
    const { accessToken } = manager;
    const supplier = await createSupplier();
    const other = await createSupplier({ name: 'Other Traders' });
    const daal = await createProduct({ avgCost: 40_000, stock: { warehouse: 5000 } });
    await receivedOrder({ supplier, product: daal, receivedUnitCost: 40_000, userId: manager.user.id });
    const created = await returnItems(accessToken, supplier, { items: [line(daal, 1000)] }).expect(201);
    const { id } = created.body.data.supplierReturn;

    const found = await authed('get', `/api/suppliers/${supplier._id}/returns/${id}`, accessToken).expect(200);
    expect(found.body.data.supplierReturn).toEqual(created.body.data.supplierReturn);

    const elsewhere = await authed('get', `/api/suppliers/${other._id}/returns/${id}`, accessToken).expect(404);
    expect(elsewhere.body.error.code).toBe('RETURN_NOT_FOUND');
    await authed('get', `/api/suppliers/${supplier._id}/returns/nope`, accessToken).expect(400);
  });
});
