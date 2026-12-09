const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { AuditLog } = require('../../src/models/AuditLog');
const { MoneyAccount } = require('../../src/models/MoneyAccount');
const { useTestDatabase } = require('../helpers/db');
const { MANAGER_PERMISSIONS, createUserAndLogin } = require('../helpers/auth');
const { createCategory, createProduct, createSupplier } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role) =>
  createUserAndLogin(app, { role, email: `${role}@example.com`, name: `Test ${role}` });

const listLogs = (token, query = '') =>
  authed('get', `/api/audit-logs${query}`, token)
    .expect(200)
    .then((response) => response.body.data);

const entryFor = async (action) => AuditLog.findOne({ action }).sort({ _id: -1 }).lean();

describe('audit log access control', () => {
  it('rejects requests without a token', async () => {
    await request(app).get('/api/audit-logs').expect(401);
  });

  it.each(['cashier', 'manager'])('rejects a %s with 403', async (role) => {
    const { accessToken } = await loginAs(role);

    const response = await authed('get', '/api/audit-logs', accessToken).expect(403);

    expect(response.body.error.code).toBe('FORBIDDEN');
  });
});

describe('audited actions', () => {
  it('logs catalog, stock, purchasing and sales changes with only the changed fields', async () => {
    const { accessToken, user } = await loginAs('super_admin');
    const category = await createCategory({ name: 'Pulses' });

    const created = await authed('post', '/api/products', accessToken)
      .send({ name: 'Daal Mash', categoryId: String(category._id), unitType: 'weight', salePrice: 48_000 })
      .expect(201);
    const product = created.body.data.product;
    await authed('patch', `/api/products/${product.id}`, accessToken)
      .send({ name: 'Daal Mash', salePrice: 50_000 })
      .expect(200);
    await authed('patch', `/api/categories/${category._id}`, accessToken)
      .send({ name: 'Daals' })
      .expect(200);
    await authed('post', '/api/inventory/adjustments', accessToken)
      .send({
        clientRequestId: crypto.randomUUID(),
        productId: product.id,
        location: 'shop',
        mode: 'delta',
        quantity: 5000,
        reason: 'stock_in',
      })
      .expect(201);
    await authed('post', '/api/inventory/transfers', accessToken)
      .send({
        clientRequestId: crypto.randomUUID(),
        from: 'shop',
        to: 'warehouse',
        items: [{ productId: product.id, quantity: 1000 }],
      })
      .expect(201);

    expect(await entryFor('product.create')).toMatchObject({
      actor: expect.anything(),
      actorName: 'Test super_admin',
      entityType: 'product',
      entityLabel: 'Daal Mash',
      changes: [],
    });
    expect((await entryFor('product.update')).changes).toEqual([
      { field: 'salePrice', from: 48_000, to: 50_000 },
    ]);
    expect(await entryFor('category.update')).toMatchObject({
      entityLabel: 'Daals',
      changes: [{ field: 'name', from: 'Pulses', to: 'Daals' }],
    });
    expect((await entryFor('stock.adjust')).changes).toEqual([
      { field: 'stock.shop', from: 0, to: 5000, unitType: 'weight' },
      { field: 'reason', from: null, to: 'stock_in' },
    ]);
    expect(await entryFor('stock.transfer')).toMatchObject({
      entityType: 'transfer',
      changes: [{ field: 'location', from: 'shop', to: 'warehouse' }],
    });
    expect(String((await entryFor('product.create')).actor)).toBe(user.id);
  });

  it('logs a received order and a supplier payment and its void', async () => {
    const { accessToken } = await loginAs('super_admin');
    const supplier = await createSupplier({ name: 'Ahmed Traders' });
    const oil = await createProduct({ name: 'Oil', unitType: 'piece', salePrice: 60_000 });
    const cash = await MoneyAccount.create({ name: 'Cash in shop', type: 'cash' });

    const draft = await authed('post', '/api/purchase-orders', accessToken)
      .send({
        supplierId: String(supplier._id),
        items: [{ productId: String(oil._id), quantity: 10, unitCost: 50_000 }],
      })
      .expect(201);
    const order = draft.body.data.purchaseOrder;
    await authed('post', `/api/purchase-orders/${order.id}/receive`, accessToken)
      .send({})
      .expect(200);
    const paid = await authed('post', `/api/suppliers/${supplier._id}/payments`, accessToken)
      .send({ clientRequestId: crypto.randomUUID(), accountId: String(cash._id), amount: 100_000 })
      .expect(201);
    const { payment } = paid.body.data;
    await authed('post', `/api/suppliers/${supplier._id}/payments/${payment.id}/void`, accessToken)
      .send({ reason: 'Wrong amount' })
      .expect(200);

    expect(await entryFor('purchase_order.receive')).toMatchObject({
      entityLabel: `${order.poNumber} (Ahmed Traders)`,
      changes: [{ field: 'receivedTotal', from: null, to: 500_000 }],
    });
    expect(await entryFor('supplier_payment.create')).toMatchObject({
      entityLabel: `${payment.paymentNumber} (Ahmed Traders)`,
      changes: [{ field: 'amount', from: null, to: 100_000 }],
    });
    expect((await entryFor('supplier_payment.void')).changes).toEqual([
      { field: 'status', from: 'completed', to: 'voided' },
    ]);
  });

  it('logs sale voids and returns', async () => {
    const { accessToken } = await loginAs('super_admin');
    const surf = await createProduct({
      name: 'Excel Surf',
      unitType: 'piece',
      salePrice: 30_000,
      stock: { shop: 10 },
    });
    const sell = () =>
      authed('post', '/api/sales', accessToken)
        .send({
          clientRequestId: crypto.randomUUID(),
          items: [{ productId: String(surf._id), quantity: 2 }],
          cashReceived: 60_000,
          expectedTotal: 60_000,
        })
        .expect(201)
        .then((response) => response.body.data.sale);

    const voided = await sell();
    const returned = await sell();
    await authed('post', `/api/sales/${voided.id}/void`, accessToken)
      .send({ reason: 'Mistake' })
      .expect(200);
    await authed('post', `/api/sales/${returned.id}/returns`, accessToken)
      .send({ items: [{ lineId: returned.items[0].id, quantity: 1, restock: true }], reason: 'Torn' })
      .expect(201);

    expect(await entryFor('sale.void')).toMatchObject({
      entityLabel: voided.invoiceNo,
      changes: [
        { field: 'status', from: 'completed', to: 'voided' },
        { field: 'paymentMethod', from: null, to: 'cash' },
      ],
    });
    expect(await entryFor('sale.return')).toMatchObject({
      entityLabel: returned.invoiceNo,
      changes: [
        { field: 'refund', from: null, to: 30_000 },
        { field: 'paymentMethod', from: null, to: 'cash' },
      ],
    });
  });

  it('logs staff and settings changes without passwords', async () => {
    const { accessToken } = await loginAs('super_admin');

    const created = await authed('post', '/api/admin/users', accessToken)
      .send({ name: 'Bilal', email: 'bilal@example.com', password: 'Password123', role: 'cashier' })
      .expect(201);
    const userPath = `/api/admin/users/${created.body.data.user.id}`;
    await authed('patch', `${userPath}/role`, accessToken).send({ role: 'manager' }).expect(200);
    await authed('put', `${userPath}/permissions`, accessToken)
      .send({ permissions: { ...MANAGER_PERMISSIONS, reports: false } })
      .expect(200);
    await authed('put', `${userPath}/password`, accessToken)
      .send({ password: 'NewPassword456' })
      .expect(204);
    await authed('patch', userPath, accessToken).send({ isActive: false }).expect(200);
    await authed('patch', '/api/settings', accessToken)
      .send({ shopName: 'Ahmad Store' })
      .expect(200);

    expect((await entryFor('user.create')).changes).toEqual([
      { field: 'role', from: null, to: 'cashier' },
    ]);
    expect((await entryFor('user.role')).changes).toEqual([
      { field: 'role', from: 'cashier', to: 'manager' },
    ]);
    expect((await entryFor('user.permissions')).changes).toEqual([
      { field: 'permissions.reports', from: true, to: false },
    ]);
    expect(await entryFor('user.password')).toMatchObject({ entityLabel: 'Bilal', changes: [] });
    expect((await entryFor('user.update')).changes).toEqual([
      { field: 'isActive', from: true, to: false },
    ]);
    expect((await entryFor('settings.update')).changes).toEqual([
      { field: 'shopName', from: 'My Grocery', to: 'Ahmad Store' },
    ]);
    const stored = JSON.stringify(await AuditLog.find().lean());
    expect(stored).not.toContain('Password123');
    expect(stored).not.toContain('NewPassword456');
  });
});

describe('GET /api/audit-logs', () => {
  it('lists entries newest first and filters by actor, entity type, action, label and date', async () => {
    const owner = await loginAs('super_admin');
    const manager = await loginAs('manager');
    const category = await createCategory({ name: 'Rice' });
    await authed('patch', `/api/categories/${category._id}`, owner.accessToken)
      .send({ isActive: false })
      .expect(200);
    await authed('post', '/api/categories', manager.accessToken).send({ name: 'Spices' }).expect(201);
    await authed('patch', '/api/settings', owner.accessToken).send({ phone: '0300' }).expect(200);

    const all = await listLogs(owner.accessToken);
    expect(all.pagination).toEqual({ page: 1, limit: 20, total: 3, totalPages: 1 });
    expect(all.entries.map((entry) => entry.action)).toEqual([
      'settings.update',
      'category.create',
      'category.update',
    ]);
    expect(all.entries[2]).toEqual({
      id: expect.any(String),
      actor: { id: owner.user.id, name: 'Test super_admin' },
      action: 'category.update',
      entityType: 'category',
      entityId: String(category._id),
      entityLabel: 'Rice',
      changes: [{ field: 'isActive', from: true, to: false }],
      createdAt: expect.any(String),
    });

    const byActor = await listLogs(owner.accessToken, `?actorId=${manager.user.id}`);
    expect(byActor.entries.map((entry) => entry.entityLabel)).toEqual(['Spices']);
    const byType = await listLogs(owner.accessToken, '?entityType=settings');
    expect(byType.entries.map((entry) => entry.action)).toEqual(['settings.update']);
    const byAction = await listLogs(owner.accessToken, '?action=category.update');
    expect(byAction.entries.map((entry) => entry.entityLabel)).toEqual(['Rice']);
    const bySearch = await listLogs(owner.accessToken, '?search=spi');
    expect(bySearch.entries.map((entry) => entry.entityLabel)).toEqual(['Spices']);
    const past = await listLogs(owner.accessToken, '?dateFrom=2020-01-01&dateTo=2020-01-02');
    expect(past.entries).toEqual([]);
  });

  it('rejects unknown filters and actions', async () => {
    const { accessToken } = await loginAs('super_admin');

    await authed('get', '/api/audit-logs?action=user.delete', accessToken).expect(400);
    await authed('get', '/api/audit-logs?role=manager', accessToken).expect(400);
  });
});
