const crypto = require('node:crypto');
const { Types } = require('mongoose');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { AccountEntry } = require('../../src/models/AccountEntry');
const { Attachment } = require('../../src/models/Attachment');
const { AuditLog } = require('../../src/models/AuditLog');
const { MoneyAccount } = require('../../src/models/MoneyAccount');
const { Product } = require('../../src/models/Product');
const { PurchaseOrder } = require('../../src/models/PurchaseOrder');
const { Stock } = require('../../src/models/Stock');
const { StockBatch } = require('../../src/models/StockBatch');
const { StockMovement } = require('../../src/models/StockMovement');
const { Supplier } = require('../../src/models/Supplier');
const { SupplierPayment } = require('../../src/models/SupplierPayment');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct, createSupplier } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const FAKE_ID = '0123456789abcdef01234567';

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

const createDaal = () =>
  createProduct({ name: 'Daal Mash', avgCost: 40_000, stock: { warehouse: 5000, shop: 1000 } });

const createMeat = () =>
  createProduct({ name: 'Beef', shopOnly: true, salePrice: 150_000, units: [] });

const createOil = () =>
  createProduct({ name: 'Cooking Oil', unitType: 'piece', salePrice: 60_000, avgCost: 25_000 });

const line = (product, quantity, unitCost) => ({ productId: String(product._id), quantity, unitCost });

const createDraft = (token, supplier, items, extra = {}) =>
  authed('post', '/api/purchase-orders', token).send({
    supplierId: String(supplier._id),
    items,
    ...extra,
  });

const action = (token, order, name) =>
  authed('post', `/api/purchase-orders/${order.id}/${name}`, token);

const stockOf = async (product) => {
  const rows = await Stock.find({ product: product._id }).lean();
  return Object.fromEntries(rows.map((row) => [row.location, row.quantity]));
};

const costsOf = async (product) =>
  Product.findById(product._id, 'avgCost lastCost -_id').lean();

const balanceOf = async (supplier) => (await Supplier.findById(supplier._id).lean()).balance;

// Payments made on receiving come out of this cash account.
let cash;
beforeEach(async () => {
  cash = await MoneyAccount.create({ name: 'Cash in shop', type: 'cash', balance: 1_000_000 });
});

/** The receive body part that pays `paidAmount` from the cash account. */
const paying = (paidAmount) => ({ paidAmount, accountId: String(cash._id) });

const lineFor = (order, product) =>
  order.items.find((item) => item.productId === String(product._id));

/** A manager, a supplier owed `openingBalance`, and an ordered PO for daal, meat and oil. */
async function setupOrderedPo({ openingBalance = 50_000 } = {}) {
  const { accessToken, user } = await loginAs('manager');
  const supplier = await createSupplier({ name: 'Ahmed Traders', openingBalance });
  const [daal, meat, oil] = [await createDaal(), await createMeat(), await createOil()];
  const created = await createDraft(accessToken, supplier, [
    line(daal, 10_000, 46_000),
    line(meat, 2000, 120_000),
    line(oil, 12, 30_000),
  ]).expect(201);
  const ordered = await action(accessToken, created.body.data.purchaseOrder, 'order').expect(200);
  return { accessToken, user, supplier, daal, meat, oil, order: ordered.body.data.purchaseOrder };
}

describe('purchase order access control', () => {
  it('rejects requests without a token', async () => {
    await request(app).get('/api/purchase-orders').expect(401);
  });

  it('rejects cashiers on every purchase order route', async () => {
    const { accessToken } = await loginAs('cashier');
    const base = `/api/purchase-orders/${FAKE_ID}`;

    for (const [method, path] of [
      ['get', '/api/purchase-orders'],
      ['post', '/api/purchase-orders'],
      ['get', base],
      ['patch', base],
      ['post', `${base}/order`],
      ['post', `${base}/cancel`],
      ['post', `${base}/receive`],
    ]) {
      const response = await authed(method, path, accessToken).send({});
      expect(response.status).toBe(403);
    }
  });

  it('lets a super_admin create and receive a purchase order', async () => {
    const { accessToken } = await loginAs('super_admin');
    const supplier = await createSupplier();
    const oil = await createOil();
    const created = await createDraft(accessToken, supplier, [line(oil, 12, 30_000)]).expect(201);

    await action(accessToken, created.body.data.purchaseOrder, 'receive').expect(200);

    expect(await stockOf(oil)).toEqual({ warehouse: 12, shop: 0 });
  });
});

describe('POST /api/purchase-orders', () => {
  it('creates a draft with product snapshots, destinations and totals', async () => {
    const { accessToken, user } = await loginAs('manager');
    const supplier = await createSupplier({ name: 'Ahmed Traders' });
    const daal = await createDaal();
    const meat = await createMeat();
    const oil = await createOil();

    const response = await createDraft(
      accessToken,
      supplier,
      [line(daal, 2500, 40_000), line(meat, 1500, 120_000), line(oil, 10, 25_000)],
      { expectedDate: '2026-12-20', notes: ' Deliver before noon ' },
    ).expect(201);

    const { purchaseOrder } = response.body.data;
    expect(purchaseOrder).toEqual({
      id: expect.any(String),
      poNumber: 'PO-000001',
      supplier: { id: String(supplier._id), name: 'Ahmed Traders' },
      status: 'draft',
      source: 'manual',
      items: [
        {
          id: expect.any(String),
          productId: String(daal._id),
          productName: 'Daal Mash',
          unitId: null,
          unitLabel: null,
          unitType: 'weight',
          quantity: 2500,
          unitCost: 40_000,
          receivedQuantity: null,
          receivedUnitCost: null,
          kaatQuantity: 0,
          taxAmount: 0,
          discountAmount: 0,
          location: 'warehouse',
          expiryDate: null,
        },
        expect.objectContaining({ productName: 'Beef', location: 'shop', unitType: 'weight' }),
        expect.objectContaining({ productName: 'Cooking Oil', location: 'warehouse', unitType: 'piece' }),
      ],
      taxes: [],
      discount: null,
      // 2.5 kg x Rs 400 + 1.5 kg x Rs 1200 + 10 x Rs 250
      orderTotal: 100_000 + 180_000 + 250_000,
      receivedTotal: null,
      supplierInvoiceNo: '',
      expectedDate: '2026-12-20T00:00:00.000Z',
      notes: 'Deliver before noon',
      createdBy: { id: user.id, name: 'Test manager' },
      orderedAt: null,
      receivedAt: null,
      receivedBy: null,
      cancelledAt: null,
      createdAt: expect.any(String),
    });
  });

  it('numbers orders in sequence', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const oil = await createOil();

    const first = await createDraft(accessToken, supplier, [line(oil, 1, 100)]).expect(201);
    const second = await createDraft(accessToken, supplier, [line(oil, 1, 100)]).expect(201);

    expect(first.body.data.purchaseOrder.poNumber).toBe('PO-000001');
    expect(second.body.data.purchaseOrder.poNumber).toBe('PO-000002');
  });

  it('validates the body', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const oil = await createOil();
    const ok = line(oil, 1, 100);

    for (const body of [
      { items: [ok] },
      { supplierId: 'bad', items: [ok] },
      { supplierId: String(supplier._id), items: [] },
      { supplierId: String(supplier._id), items: [{ ...ok, quantity: 0 }] },
      { supplierId: String(supplier._id), items: [{ ...ok, quantity: 1.5 }] },
      { supplierId: String(supplier._id), items: [{ ...ok, unitCost: -1 }] },
      { supplierId: String(supplier._id), items: [{ ...ok, unitCost: 10_000_001 }] },
      { supplierId: String(supplier._id), items: [ok, ok] },
      { supplierId: String(supplier._id), items: [{ ...ok, unitId: 'bad' }] },
      { supplierId: String(supplier._id), items: [ok], expectedDate: '20-12-2026' },
      { supplierId: String(supplier._id), items: [ok], status: 'received' },
    ]) {
      const response = await authed('post', '/api/purchase-orders', accessToken).send(body);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await PurchaseOrder.countDocuments()).toBe(0);
  });

  it('accepts bodies above the global size limit and caps lines at 200', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const items = Array.from({ length: 201 }, () => ({
      productId: crypto.randomBytes(12).toString('hex'),
      quantity: 1_000_000,
      unitCost: 10_000_000,
    }));

    const response = await createDraft(accessToken, supplier, items).expect(400);

    expect(response.body.error.details).toEqual([
      { field: 'items', message: 'At most 200 items per purchase order' },
    ]);
  });

  it('rejects missing or inactive suppliers', async () => {
    const { accessToken } = await loginAs('manager');
    const oil = await createOil();
    const inactive = await createSupplier({ isActive: false });

    const missing = await createDraft(accessToken, { _id: FAKE_ID }, [line(oil, 1, 1)]).expect(400);
    expect(missing.body.error.code).toBe('SUPPLIER_NOT_FOUND');
    const closed = await createDraft(accessToken, inactive, [line(oil, 1, 1)]).expect(400);
    expect(closed.body.error.code).toBe('SUPPLIER_INACTIVE');
  });

  it('rejects missing or inactive products', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const oil = await createOil();
    const retired = await createProduct({ name: 'Old Ghee', isActive: false });

    const response = await createDraft(accessToken, supplier, [
      line(oil, 1, 1),
      line(retired, 1, 1),
      { productId: FAKE_ID, quantity: 1, unitCost: 1 },
    ]).expect(400);

    expect(response.body.error).toMatchObject({
      code: 'PRODUCT_UNAVAILABLE',
      details: [{ productId: String(retired._id) }, { productId: FAKE_ID }],
    });
  });
});

describe('GET /api/purchase-orders', () => {
  it('lists newest first and filters by status, supplier, PO number and supplier name', async () => {
    const { accessToken } = await loginAs('manager');
    const [first, second] = [await createSupplier(), await createSupplier()];
    const oil = await createOil();
    for (const supplier of [first, second, first]) {
      await createDraft(accessToken, supplier, [line(oil, 1, 100)]).expect(201);
    }
    await action(accessToken, { id: (await PurchaseOrder.findOne({ poNumber: 'PO-000002' }))._id }, 'order')
      .expect(200);

    const numbers = async (query) => {
      const response = await authed('get', `/api/purchase-orders?${query}`, accessToken).expect(200);
      return response.body.data.purchaseOrders.map((order) => order.poNumber);
    };

    expect(await numbers('')).toEqual(['PO-000003', 'PO-000002', 'PO-000001']);
    expect(await numbers('status=ordered')).toEqual(['PO-000002']);
    expect(await numbers(`supplierId=${first._id}`)).toEqual(['PO-000003', 'PO-000001']);
    expect(await numbers('search=000001')).toEqual(['PO-000001']);
    expect(await numbers('search=.*')).toEqual([]);

    const page = await authed('get', '/api/purchase-orders?limit=2&page=2', accessToken).expect(200);
    expect(page.body.data.pagination).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });

    // The search also matches the supplier name, case-insensitively.
    const karachi = await createSupplier({ name: 'Karachi Wholesale Traders' });
    await createDraft(accessToken, karachi, [line(oil, 1, 100)]).expect(201);
    expect(await numbers('search=wholesale')).toEqual(['PO-000004']);
  });

  it('validates the query', async () => {
    const { accessToken } = await loginAs('manager');

    for (const query of ['status=open', 'supplierId=1', 'limit=0', 'sort=1']) {
      await authed('get', `/api/purchase-orders?${query}`, accessToken).expect(400);
    }
  });
});

describe('GET /api/purchase-orders/:purchaseOrderId', () => {
  it('returns one order, 404 when missing and 400 for an invalid id', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const oil = await createOil();
    const created = await createDraft(accessToken, supplier, [line(oil, 1, 100)]).expect(201);
    const { id } = created.body.data.purchaseOrder;

    const found = await authed('get', `/api/purchase-orders/${id}`, accessToken).expect(200);
    expect(found.body.data.purchaseOrder.id).toBe(id);
    const missing = await authed('get', `/api/purchase-orders/${FAKE_ID}`, accessToken).expect(404);
    expect(missing.body.error.code).toBe('PO_NOT_FOUND');
    await authed('get', '/api/purchase-orders/nope', accessToken).expect(400);
  });
});

describe('PATCH /api/purchase-orders/:purchaseOrderId', () => {
  it('edits a draft and replaces its lines', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const other = await createSupplier({ name: 'Bilal Dairy' });
    const [oil, daal] = [await createOil(), await createDaal()];
    const created = await createDraft(accessToken, supplier, [line(oil, 1, 100)], {
      expectedDate: '2026-12-20',
    }).expect(201);
    const path = `/api/purchase-orders/${created.body.data.purchaseOrder.id}`;

    const response = await authed('patch', path, accessToken)
      .send({
        supplierId: String(other._id),
        items: [line(daal, 750, 40_000)],
        expectedDate: null,
        notes: 'Changed',
      })
      .expect(200);

    expect(response.body.data.purchaseOrder).toMatchObject({
      supplier: { id: String(other._id), name: 'Bilal Dairy' },
      items: [expect.objectContaining({ productId: String(daal._id), quantity: 750 })],
      orderTotal: 30_000,
      expectedDate: null,
      notes: 'Changed',
      status: 'draft',
    });
  });

  it('validates the body and the new supplier', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const inactive = await createSupplier({ isActive: false });
    const oil = await createOil();
    const created = await createDraft(accessToken, supplier, [line(oil, 1, 100)]).expect(201);
    const path = `/api/purchase-orders/${created.body.data.purchaseOrder.id}`;

    await authed('patch', path, accessToken).send({}).expect(400);
    await authed('patch', path, accessToken).send({ items: [] }).expect(400);
    await authed('patch', path, accessToken).send({ orderTotal: 1 }).expect(400);
    const response = await authed('patch', path, accessToken)
      .send({ supplierId: String(inactive._id) })
      .expect(400);
    expect(response.body.error.code).toBe('SUPPLIER_INACTIVE');
    await authed('patch', `/api/purchase-orders/${FAKE_ID}`, accessToken)
      .send({ notes: 'x' })
      .expect(404);
  });

  it('refuses to edit an order that is no longer a draft', async () => {
    const { accessToken, order } = await setupOrderedPo();

    const response = await authed('patch', `/api/purchase-orders/${order.id}`, accessToken)
      .send({ notes: 'Too late' })
      .expect(409);

    expect(response.body.error.code).toBe('PO_NOT_EDITABLE');
  });
});

describe('purchase order status changes', () => {
  it('orders a draft once', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const oil = await createOil();
    const created = await createDraft(accessToken, supplier, [line(oil, 1, 100)]).expect(201);
    const order = created.body.data.purchaseOrder;

    const ordered = await action(accessToken, order, 'order').expect(200);
    expect(ordered.body.data.purchaseOrder).toMatchObject({
      status: 'ordered',
      orderedAt: expect.any(String),
    });

    const again = await action(accessToken, order, 'order').expect(409);
    expect(again.body.error).toMatchObject({
      code: 'PO_INVALID_STATUS',
      message: 'This purchase order is already ordered',
    });
  });

  it('cancels drafts and ordered orders, then blocks every other change', async () => {
    const { accessToken, order } = await setupOrderedPo();

    const cancelled = await action(accessToken, order, 'cancel').expect(200);
    expect(cancelled.body.data.purchaseOrder).toMatchObject({
      status: 'cancelled',
      cancelledAt: expect.any(String),
    });

    expect((await action(accessToken, order, 'cancel').expect(409)).body.error.code).toBe(
      'PO_INVALID_STATUS',
    );
    expect((await action(accessToken, order, 'order').expect(409)).body.error.code).toBe(
      'PO_INVALID_STATUS',
    );
    expect((await action(accessToken, order, 'receive').expect(409)).body.error.code).toBe(
      'PO_NOT_RECEIVABLE',
    );
  });

  it('cancels a draft', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const oil = await createOil();
    const created = await createDraft(accessToken, supplier, [line(oil, 1, 100)]).expect(201);

    const response = await action(accessToken, created.body.data.purchaseOrder, 'cancel').expect(200);

    expect(response.body.data.purchaseOrder.status).toBe('cancelled');
  });

  it('returns 404 for a missing order', async () => {
    const { accessToken } = await loginAs('manager');

    for (const name of ['order', 'cancel', 'receive']) {
      const response = await action(accessToken, { id: FAKE_ID }, name).expect(404);
      expect(response.body.error.code).toBe('PO_NOT_FOUND');
    }
  });
});

describe('POST /api/purchase-orders/:purchaseOrderId/receive', () => {
  it('receives stock, batches, costs, the payable and a payment in one step', async () => {
    const { accessToken, user, supplier, daal, meat, oil, order } = await setupOrderedPo();
    const photo = await Attachment.create({
      fileName: 'bill.webp',
      contentType: 'image/webp',
      size: 100,
      uploadedBy: user.id,
    });

    const response = await action(accessToken, order, 'receive')
      .send({
        items: [
          { lineId: lineFor(order, meat).id, quantity: 1500, unitCost: 118_000, expiryDate: '2026-12-20' },
          { lineId: lineFor(order, oil).id, quantity: 0, unitCost: 30_000 },
        ],
        supplierInvoiceNo: ' INV-77 ',
        ...paying(100_000),
        paidTo: 'Handed to the driver',
        reference: 'Slip 12',
        attachmentIds: [String(photo._id)],
      })
      .expect(200);

    const { purchaseOrder, supplier: updatedSupplier } = response.body.data;
    // 10 kg x Rs 460 (as ordered) + 1.5 kg x Rs 1180 + nothing for the oil
    const receivedTotal = 460_000 + 177_000;
    expect(purchaseOrder).toMatchObject({
      status: 'received',
      receivedAt: expect.any(String),
      receivedBy: { id: user.id, name: 'Test manager' },
      supplierInvoiceNo: 'INV-77',
      receivedTotal,
    });
    expect(lineFor(purchaseOrder, daal)).toMatchObject({
      receivedQuantity: 10_000,
      receivedUnitCost: 46_000,
      location: 'warehouse',
      expiryDate: null,
    });
    expect(lineFor(purchaseOrder, meat)).toMatchObject({
      receivedQuantity: 1500,
      receivedUnitCost: 118_000,
      location: 'shop',
      expiryDate: '2026-12-20T00:00:00.000Z',
    });
    expect(lineFor(purchaseOrder, oil)).toMatchObject({ receivedQuantity: 0, expiryDate: null });

    expect(await stockOf(daal)).toEqual({ warehouse: 15_000, shop: 1000 });
    expect(await stockOf(meat)).toEqual({ warehouse: 0, shop: 1500 });
    expect(await stockOf(oil)).toEqual({ warehouse: 0, shop: 0 });

    // (6 kg x 400 + 10 kg x 460) / 16 kg = Rs 437.50 per kg
    expect(await costsOf(daal)).toEqual({ avgCost: 43_750, lastCost: 46_000 });
    expect(await costsOf(meat)).toEqual({ avgCost: 118_000, lastCost: 118_000 });
    expect(await costsOf(oil)).toEqual({ avgCost: 25_000, lastCost: 0 });

    const movements = await StockMovement.find().sort({ productName: 1 }).lean();
    expect(movements).toEqual([
      expect.objectContaining({
        productName: 'Beef',
        location: 'shop',
        type: 'purchase_receive',
        quantity: 1500,
        balanceAfter: 1500,
        unitCost: 118_000,
      }),
      expect.objectContaining({
        productName: 'Daal Mash',
        location: 'warehouse',
        type: 'purchase_receive',
        quantity: 10_000,
        balanceAfter: 15_000,
        unitCost: 46_000,
      }),
    ]);
    expect(movements.map((movement) => movement.ref)).toEqual([
      { kind: 'purchase_order', id: expect.anything() },
      { kind: 'purchase_order', id: expect.anything() },
    ]);
    expect(String(movements[0].ref.id)).toBe(order.id);

    const batches = await StockBatch.find().lean();
    expect(batches).toEqual([
      expect.objectContaining({
        product: meat._id,
        location: 'shop',
        quantity: 1500,
        expiryDate: new Date('2026-12-20T00:00:00.000Z'),
      }),
    ]);

    const expectedBalance = 50_000 + receivedTotal - 100_000;
    expect(updatedSupplier.balance).toBe(expectedBalance);
    expect(await balanceOf(supplier)).toBe(expectedBalance);
    const payments = await SupplierPayment.find().lean();
    expect(payments).toEqual([
      expect.objectContaining({
        paymentNumber: 'PAY-000001',
        amount: 100_000,
        account: cash._id,
        method: 'cash',
        paidTo: 'Handed to the driver',
        reference: 'Slip 12',
        attachments: [photo._id],
        note: `Paid on receiving ${order.poNumber}`,
        status: 'completed',
      }),
    ]);
    expect(String(payments[0].purchaseOrder)).toBe(order.id);
    expect(payments[0].paidAt).toEqual(new Date(purchaseOrder.receivedAt));
    expect((await MoneyAccount.findById(cash._id).lean()).balance).toBe(900_000);
    expect(await AccountEntry.find().lean()).toEqual([
      expect.objectContaining({
        account: cash._id,
        type: 'supplier_payment',
        amount: -100_000,
        balanceAfter: 900_000,
        note: `Paid on receiving ${order.poNumber}`,
        ref: { kind: 'supplier_payment', id: supplier._id, label: 'PAY-000001 (Ahmed Traders)' },
      }),
    ]);

    const statement = await authed(
      'get',
      `/api/suppliers/${supplier._id}/statement?dateFrom=2000-01-01&dateTo=2099-12-31`,
      accessToken,
    ).expect(200);
    expect(statement.body.data.entries.map((entry) => [entry.kind, entry.balance])).toEqual([
      ['purchase', 50_000 + receivedTotal],
      ['payment', expectedBalance],
    ]);
    expect(statement.body.data.closingBalance).toBe(expectedBalance);
  });

  it('receives a draft exactly as ordered when no lines are sent', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const oil = await createOil();
    const created = await createDraft(accessToken, supplier, [line(oil, 12, 30_000)]).expect(201);

    const response = await action(accessToken, created.body.data.purchaseOrder, 'receive').expect(200);

    expect(response.body.data.purchaseOrder.receivedTotal).toBe(360_000);
    expect(response.body.data.supplier.balance).toBe(360_000);
    expect(await stockOf(oil)).toEqual({ warehouse: 12, shop: 0 });
    expect(await SupplierPayment.countDocuments()).toBe(0);
  });

  it('needs supplierPayments to pay at receive, but not to receive unpaid', async () => {
    const { accessToken, user, supplier, order } = await setupOrderedPo();
    await User.updateOne({ _id: user.id }, { deniedPermissions: ['supplierPayments'] });

    const denied = await action(accessToken, order, 'receive').send(paying(100)).expect(403);
    expect(denied.body.error.code).toBe('PERMISSION_DENIED');
    expect(await SupplierPayment.countDocuments()).toBe(0);
    expect(await balanceOf(supplier)).toBe(50_000);

    await action(accessToken, order, 'receive').send({ paidAmount: 0 }).expect(200);
    expect(await SupplierPayment.countDocuments()).toBe(0);
  });

  it('stocks only the net of kaat but bills the full quantity', async () => {
    const { accessToken, supplier, daal, order } = await setupOrderedPo();
    const daalLine = lineFor(order, daal);

    const response = await action(accessToken, order, 'receive')
      .send({
        items: [{ lineId: daalLine.id, quantity: 10_000, unitCost: 46_000, kaatQuantity: 400 }],
      })
      .expect(200);

    // 10 kg x Rs 460 + 2 kg x Rs 1200 + 12 x Rs 300, kaat included
    const receivedTotal = 460_000 + 240_000 + 360_000;
    const { purchaseOrder } = response.body.data;
    expect(purchaseOrder.receivedTotal).toBe(receivedTotal);
    expect(purchaseOrder.items.map((item) => item.kaatQuantity)).toEqual([400, 0, 0]);
    expect(await balanceOf(supplier)).toBe(50_000 + receivedTotal);
    expect(await stockOf(daal)).toEqual({ warehouse: 14_600, shop: 1000 });

    // Rs 4600 over 9.6 kg = Rs 479.17 per kg; (6 kg x 400 + 9.6 kg x 479.17) / 15.6 kg = Rs 448.72
    expect(await costsOf(daal)).toEqual({ avgCost: 44_871.8, lastCost: 47_916.67 });
    const movement = await StockMovement.findOne({ product: daal._id }).lean();
    expect(movement).toMatchObject({ quantity: 9600, unitCost: 47_916.67 });
  });

  it('matches a line id however the client typed its letter case', async () => {
    const { accessToken, daal, order } = await setupOrderedPo();
    const lineId = lineFor(order, daal).id.toUpperCase();

    const response = await action(accessToken, order, 'receive')
      .send({ items: [{ lineId, quantity: 9000, unitCost: 45_000, kaatQuantity: 200 }] })
      .expect(200);

    expect(lineFor(response.body.data.purchaseOrder, daal)).toMatchObject({
      receivedQuantity: 9000,
      receivedUnitCost: 45_000,
      kaatQuantity: 200,
    });
    expect(await stockOf(daal)).toEqual({ warehouse: 13_800, shop: 1000 });
  });

  it('bills a line that was all kaat without stocking it or changing costs', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const oil = await createOil();
    const created = await createDraft(accessToken, supplier, [line(oil, 12, 30_000)]).expect(201);
    const order = created.body.data.purchaseOrder;

    const response = await action(accessToken, order, 'receive')
      .send({
        items: [{ lineId: order.items[0].id, quantity: 12, unitCost: 30_000, kaatQuantity: 12 }],
      })
      .expect(200);

    expect(response.body.data.purchaseOrder.receivedTotal).toBe(360_000);
    expect(await balanceOf(supplier)).toBe(360_000);
    expect(await stockOf(oil)).toEqual({ warehouse: 0, shop: 0 });
    expect(await costsOf(oil)).toEqual({ avgCost: 25_000, lastCost: 0 });
    expect(await StockMovement.countDocuments()).toBe(0);
  });

  it('sends a line to the shop when the product became shopOnly after ordering', async () => {
    const { accessToken, daal, order } = await setupOrderedPo();
    await Stock.updateOne({ product: daal._id, location: 'warehouse' }, { quantity: 0 });
    await Product.updateOne({ _id: daal._id }, { shopOnly: true });

    const response = await action(accessToken, order, 'receive').expect(200);

    expect(lineFor(response.body.data.purchaseOrder, daal).location).toBe('shop');
    expect(await stockOf(daal)).toEqual({ warehouse: 0, shop: 11_000 });
  });

  it('receives only once, even when two clicks arrive together', async () => {
    const { accessToken, daal, order } = await setupOrderedPo();

    const responses = await Promise.all([
      action(accessToken, order, 'receive'),
      action(accessToken, order, 'receive'),
    ]);

    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(responses.find((r) => r.status === 409).body.error.code).toBe('PO_NOT_RECEIVABLE');
    expect(await stockOf(daal)).toEqual({ warehouse: 15_000, shop: 1000 });
    expect(await StockMovement.countDocuments()).toBe(3);

    const again = await action(accessToken, order, 'receive').expect(409);
    expect(again.body.error.message).toBe('This purchase order is already received');
    expect(await stockOf(daal)).toEqual({ warehouse: 15_000, shop: 1000 });
  });

  it('rolls everything back when a step fails midway', async () => {
    const { accessToken, supplier, daal, meat, order } = await setupOrderedPo();
    const spy = jest
      .spyOn(Supplier, 'findOneAndUpdate')
      .mockRejectedValueOnce(new Error('Simulated database failure'));

    try {
      const response = await action(accessToken, order, 'receive')
        .send({
          items: [
            { lineId: lineFor(order, meat).id, quantity: 500, unitCost: 1, expiryDate: '2027-01-01' },
          ],
          ...paying(1000),
        })
        .expect(500);
      expect(response.body.error.code).toBe('INTERNAL_ERROR');
    } finally {
      spy.mockRestore();
    }

    const stored = await PurchaseOrder.findById(order.id).lean();
    expect(stored).toMatchObject({ status: 'ordered', receivedAt: null, receivedTotal: null });
    expect(stored.items.every((item) => item.receivedQuantity === null)).toBe(true);
    expect(await stockOf(daal)).toEqual({ warehouse: 5000, shop: 1000 });
    expect(await stockOf(meat)).toEqual({ warehouse: 0, shop: 0 });
    expect(await costsOf(daal)).toEqual({ avgCost: 40_000, lastCost: 0 });
    expect(await StockMovement.countDocuments()).toBe(0);
    expect(await StockBatch.countDocuments()).toBe(0);
    expect(await SupplierPayment.countDocuments()).toBe(0);
    expect(await AccountEntry.countDocuments()).toBe(0);
    expect(await balanceOf(supplier)).toBe(50_000);

    await action(accessToken, order, 'receive').expect(200);
  });

  it('keeps paying more than the receipt plus the previous balance as an advance', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier({ openingBalance: 5000 });
    const oil = await createOil();
    const draft = async () =>
      (await createDraft(accessToken, supplier, [line(oil, 2, 23_000)]).expect(201)).body.data
        .purchaseOrder;

    // Rs 50 owed + Rs 460 received - Rs 600 paid leaves a Rs 90 advance.
    const paid = await action(accessToken, await draft(), 'receive')
      .send(paying(60_000))
      .expect(200);
    expect(paid.body.data.supplier.balance).toBe(-9000);
    expect(await SupplierPayment.countDocuments({ amount: 60_000 })).toBe(1);

    // The next delivery uses the advance up first.
    const next = await action(accessToken, await draft(), 'receive').send({}).expect(200);
    expect(next.body.data.supplier.balance).toBe(37_000);
  });

  it('receives nothing when the account to pay from is closed or missing', async () => {
    const { accessToken, supplier, order } = await setupOrderedPo();
    await MoneyAccount.updateOne({ _id: cash._id }, { isActive: false });

    const inactive = await action(accessToken, order, 'receive').send(paying(1000)).expect(400);
    expect(inactive.body.error.code).toBe('ACCOUNT_INACTIVE');
    const missing = await action(accessToken, order, 'receive')
      .send({ paidAmount: 1000, accountId: FAKE_ID })
      .expect(404);
    expect(missing.body.error.code).toBe('ACCOUNT_NOT_FOUND');

    expect((await PurchaseOrder.findById(order.id).lean()).status).toBe('ordered');
    expect(await balanceOf(supplier)).toBe(50_000);
    expect(await SupplierPayment.countDocuments()).toBe(0);
    expect(await AccountEntry.countDocuments()).toBe(0);
  });

  it('rejects unknown lines, nothing delivered and inactive products', async () => {
    const { accessToken, daal, meat, oil, order } = await setupOrderedPo();
    const receive = (body) => action(accessToken, order, 'receive').send(body);

    const unknown = await receive({ items: [{ lineId: FAKE_ID, quantity: 1, unitCost: 1 }] })
      .expect(400);
    expect(unknown.body.error).toMatchObject({
      code: 'PO_LINE_NOT_FOUND',
      details: [{ lineId: FAKE_ID }],
    });

    const nothing = await receive({
      items: [daal, meat, oil].map((product) => ({
        lineId: lineFor(order, product).id,
        quantity: 0,
        unitCost: 0,
      })),
    }).expect(400);
    expect(nothing.body.error.code).toBe('NOTHING_TO_RECEIVE');

    await Product.updateOne({ _id: oil._id }, { isActive: false });
    const inactive = await receive({}).expect(400);
    expect(inactive.body.error).toMatchObject({
      code: 'PRODUCT_UNAVAILABLE',
      details: [{ productId: String(oil._id) }],
    });

    // A line that was not delivered may point at an inactive product.
    await receive({ items: [{ lineId: lineFor(order, oil).id, quantity: 0, unitCost: 0 }] })
      .expect(200);
  });

  it('validates the body', async () => {
    const { accessToken, order } = await setupOrderedPo();
    const lineId = order.items[0].id;

    for (const body of [
      { items: [{ lineId, quantity: -1, unitCost: 0 }] },
      { items: [{ lineId, quantity: 1 }] },
      { items: [{ lineId, quantity: 1, unitCost: 1 }, { lineId, quantity: 2, unitCost: 1 }] },
      { items: [{ lineId, quantity: 1, unitCost: 1, expiryDate: 'soon' }] },
      { items: [{ lineId, quantity: 1, unitCost: 1, kaatQuantity: -1 }] },
      { items: [{ lineId, quantity: 1, unitCost: 1, kaatQuantity: 0.5 }] },
      { paidAmount: -1 },
      { paidAmount: 1.5 },
      // Paying needs the account the money comes from.
      { paidAmount: 100 },
      { ...paying(100), accountId: 'not-an-id' },
      { ...paying(100), paidTo: 'A'.repeat(201) },
      { ...paying(100), attachmentIds: ['not-an-id'] },
      { receivedTotal: 0 },
    ]) {
      const response = await action(accessToken, order, 'receive').send(body);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect((await PurchaseOrder.findById(order.id).lean()).status).toBe('ordered');
  });

  it('rejects kaat above the received quantity on that line', async () => {
    const { accessToken, order } = await setupOrderedPo();
    const lineId = order.items[0].id;

    const response = await action(accessToken, order, 'receive')
      .send({ items: [{ lineId, quantity: 500, unitCost: 46_000, kaatQuantity: 501 }] })
      .expect(400);

    expect(response.body.error.details).toEqual([
      { field: 'items.0.kaatQuantity', message: 'Kaat cannot be more than the received quantity' },
    ]);
  });

  it('rejects kaat that would push the cost per unit past the limit', async () => {
    const { accessToken, order } = await setupOrderedPo();
    const lineId = order.items[0].id;

    const response = await action(accessToken, order, 'receive')
      .send({ items: [{ lineId, quantity: 1_000_000, unitCost: 10_000_000, kaatQuantity: 999_999 }] })
      .expect(400);

    expect(response.body.error.details).toEqual([
      { field: 'items.0.kaatQuantity', message: 'Kaat makes the cost per unit too large' },
    ]);
    expect((await PurchaseOrder.findById(order.id).lean()).status).toBe('ordered');
  });
});

describe('purchase taxes', () => {
  const GST = { name: 'GST', type: 'percent', value: 2000 };
  const FREIGHT = { name: 'Freight', type: 'fixed', value: 50_000 };

  it('owner example: 50 kg for Rs 20,000 with 20% tax costs Rs 480/kg', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const rice = await createProduct({ name: 'Rice', avgCost: 0 });

    const created = await createDraft(accessToken, supplier, [line(rice, 50_000, 40_000)], {
      taxes: [{ ...GST, name: '  GST ' }],
    }).expect(201);
    const order = created.body.data.purchaseOrder;
    expect(order).toMatchObject({
      taxes: [{ name: 'GST', type: 'percent', value: 2000, amount: 400_000 }],
      orderTotal: 2_400_000,
    });

    // Left out on receiving, the order's own taxes apply to what arrived.
    const response = await action(accessToken, order, 'receive').expect(200);

    expect(response.body.data.purchaseOrder).toMatchObject({
      receivedTotal: 2_400_000,
      taxes: [{ name: 'GST', type: 'percent', value: 2000, amount: 400_000 }],
      items: [expect.objectContaining({ taxAmount: 400_000 })],
    });
    expect(await balanceOf(supplier)).toBe(2_400_000);
    expect(await costsOf(rice)).toEqual({ avgCost: 48_000, lastCost: 48_000 });
    const movement = await StockMovement.findOne({ product: rice._id }).lean();
    expect(movement).toMatchObject({ quantity: 50_000, unitCost: 48_000 });

    const audit = await AuditLog.findOne({ action: 'purchase_order.receive' }).lean();
    expect(audit.changes.map(({ field, to }) => ({ field, to }))).toEqual([
      { field: 'receivedTotal', to: 2_400_000 },
      { field: 'taxes', to: [{ name: 'GST', type: 'percent', value: 2000, amount: 400_000 }] },
    ]);
  });

  it('taxes the received subtotal, adds fixed taxes and spreads the taxes exactly over the lines', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const [daal, oil] = [await createDaal(), await createOil()];
    const created = await createDraft(accessToken, supplier, [
      line(daal, 10_000, 40_000),
      line(oil, 3, 33_333),
    ]).expect(201);
    const order = created.body.data.purchaseOrder;

    const response = await action(accessToken, order, 'receive')
      .send({
        items: [
          { lineId: lineFor(order, daal).id, quantity: 5000, unitCost: 40_000, kaatQuantity: 200 },
          { lineId: lineFor(order, oil).id, quantity: 3, unitCost: 33_333 },
        ],
        taxes: [GST, FREIGHT],
      })
      .expect(200);

    // Subtotal Rs 2000 + Rs 999.99; GST 20% = Rs 599.998 -> Rs 600; Freight Rs 500.
    const received = response.body.data.purchaseOrder;
    expect(received.taxes.map((tax) => tax.amount)).toEqual([60_000, 50_000]);
    expect(received.receivedTotal).toBe(299_999 + 110_000);
    const shares = received.items.map((item) => item.taxAmount);
    expect(shares).toEqual([73_334, 36_666]);
    expect(await balanceOf(supplier)).toBe(409_999);

    // Daal: (Rs 2000 + Rs 733.34) over the 4.8 kg stocked = Rs 569.45/kg.
    expect((await costsOf(daal)).lastCost).toBe(56_944.58);
    // Oil: (Rs 999.99 + Rs 366.66) / 3 = Rs 455.55 each.
    expect((await costsOf(oil)).lastCost).toBe(45_555);
  });

  it('recomputes the draft total when its taxes or lines change', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const oil = await createOil();
    const created = await createDraft(accessToken, supplier, [line(oil, 10, 30_000)], {
      taxes: [GST],
    }).expect(201);
    const path = `/api/purchase-orders/${created.body.data.purchaseOrder.id}`;

    const relined = await authed('patch', path, accessToken)
      .send({ items: [line(oil, 20, 30_000)] })
      .expect(200);
    expect(relined.body.data.purchaseOrder).toMatchObject({
      taxes: [expect.objectContaining({ name: 'GST', amount: 120_000 })],
      orderTotal: 720_000,
    });

    const retaxed = await authed('patch', path, accessToken)
      .send({ taxes: [{ ...GST, value: 1000 }, FREIGHT] })
      .expect(200);
    expect(retaxed.body.data.purchaseOrder).toMatchObject({
      taxes: [
        expect.objectContaining({ value: 1000, amount: 60_000 }),
        expect.objectContaining({ name: 'Freight', amount: 50_000 }),
      ],
      orderTotal: 710_000,
    });

    const untaxed = await authed('patch', path, accessToken).send({ taxes: [] }).expect(200);
    expect(untaxed.body.data.purchaseOrder).toMatchObject({ taxes: [], orderTotal: 600_000 });
  });

  it('replaces the order taxes with the ones sent on receiving', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const oil = await createOil();
    const created = await createDraft(accessToken, supplier, [line(oil, 10, 30_000)], {
      taxes: [GST],
    }).expect(201);

    const response = await action(accessToken, created.body.data.purchaseOrder, 'receive')
      .send({ taxes: [FREIGHT] })
      .expect(200);

    expect(response.body.data.purchaseOrder).toMatchObject({
      taxes: [{ name: 'Freight', type: 'fixed', value: 50_000, amount: 50_000 }],
      receivedTotal: 350_000,
    });
    expect(await balanceOf(supplier)).toBe(350_000);
  });

  it('receives without taxes as before', async () => {
    const { accessToken, supplier, order } = await setupOrderedPo();

    const response = await action(accessToken, order, 'receive').send({ taxes: [] }).expect(200);

    expect(response.body.data.purchaseOrder).toMatchObject({
      taxes: [],
      receivedTotal: order.orderTotal,
    });
    expect(response.body.data.purchaseOrder.items.every((item) => item.taxAmount === 0)).toBe(true);
    expect(await balanceOf(supplier)).toBe(50_000 + order.orderTotal);
    const audit = await AuditLog.findOne({ action: 'purchase_order.receive' }).lean();
    expect(audit.changes.map((change) => change.field)).toEqual(['receivedTotal']);
  });

  it.each([
    [{ taxes: [{ ...GST, name: ' ' }] }, 'taxes.0.name', 'Tax name is required'],
    [{ taxes: [{ ...GST, type: 'vat' }] }, 'taxes.0.type', 'Tax type must be percent or fixed'],
    [{ taxes: [{ ...GST, value: -1 }] }, 'taxes.0.value', 'Tax cannot be negative'],
    [{ taxes: [{ ...GST, value: 12.5 }] }, 'taxes.0.value', 'Enter a whole number'],
    [{ taxes: [{ ...GST, value: 10_001 }] }, 'taxes.0.value', 'Tax is too large (percent at most 100)'],
    [{ taxes: [{ ...FREIGHT, value: 100_000_001 }] }, 'taxes.0.value', 'Tax is too large (percent at most 100)'],
    [{ taxes: [GST, { ...FREIGHT, name: 'gst' }] }, 'taxes', 'Each tax name can appear only once'],
    [{ taxes: Array.from({ length: 11 }, (_, i) => ({ ...FREIGHT, name: `T${i}` })) }, 'taxes', 'At most 10 taxes per purchase order'],
    [{ taxes: [{ ...GST, taxId: FAKE_ID }] }, 'taxes.0', expect.any(String)],
  ])('rejects invalid taxes %#', async (body, field, message) => {
    const { accessToken, supplier, oil, order } = await setupOrderedPo();

    const response = await action(accessToken, order, 'receive').send(body).expect(400);
    expect(response.body.error.details).toEqual([{ field, message }]);
    expect((await PurchaseOrder.findById(order.id).lean()).status).toBe('ordered');

    const draft = await createDraft(accessToken, supplier, [line(oil, 1, 100)], body).expect(400);
    expect(draft.body.error.details).toEqual([{ field, message }]);
  });

  it('no longer takes taxIds on a purchase order', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const oil = await createOil();

    await createDraft(accessToken, supplier, [line(oil, 1, 100)], { taxIds: [] }).expect(400);
  });

  it('still loads and receives orders saved with settings tax snapshots or before taxes existed', async () => {
    const { accessToken, supplier, order } = await setupOrderedPo();
    await PurchaseOrder.collection.updateOne(
      { poNumber: order.poNumber },
      {
        $set: {
          taxes: [{ taxId: new Types.ObjectId(), name: 'Old GST', type: 'percent', value: 1000, amount: 1 }],
        },
        $unset: { 'items.$[].taxAmount': 1 },
      },
    );

    const fetched = await authed('get', `/api/purchase-orders/${order.id}`, accessToken).expect(200);
    expect(fetched.body.data.purchaseOrder.taxes).toEqual([
      { name: 'Old GST', type: 'percent', value: 1000, amount: 1 },
    ]);
    expect(fetched.body.data.purchaseOrder.items[0].taxAmount).toBe(0);

    await PurchaseOrder.collection.updateOne({ poNumber: order.poNumber }, { $unset: { taxes: 1 } });
    const bare = await authed('get', `/api/purchase-orders/${order.id}`, accessToken).expect(200);
    expect(bare.body.data.purchaseOrder.taxes).toEqual([]);

    const received = await action(accessToken, order, 'receive').expect(200);
    expect(received.body.data.purchaseOrder.taxes).toEqual([]);
    expect(await balanceOf(supplier)).toBe(50_000 + order.orderTotal);
  });
});

describe('purchase order pack lines', () => {
  // One stock and one average cost; "Regular" and "Offer" are the company's two barcodes.
  const createSurf = () =>
    createProduct({
      name: 'Surf Excel',
      unitType: 'piece',
      salePrice: 50_000,
      avgCost: 40_000,
      stock: { warehouse: 10 },
      units: [
        { label: 'Regular', quantity: 1, barcode: '8961000000011' },
        { label: 'Offer', quantity: 1, barcode: '8961000000028', priceOverride: 47_000 },
      ],
    });

  const packLine = (product, label, quantity, unitCost) => ({
    ...line(product, quantity, unitCost),
    unitId: String(product.units.find((unit) => unit.label === label)._id),
  });

  const lineOf = (order, unitLabel) => order.items.find((item) => item.unitLabel === unitLabel);

  it('keeps a line per pack, with its label, next to a plain line of the same product', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const surf = await createSurf();

    const created = await createDraft(accessToken, supplier, [
      line(surf, 5, 40_000),
      packLine(surf, 'Regular', 12, 40_000),
      packLine(surf, 'Offer', 24, 38_000),
    ]).expect(201);

    const { purchaseOrder } = created.body.data;
    expect(purchaseOrder.items).toEqual([
      expect.objectContaining({
        productName: 'Surf Excel',
        unitId: null,
        unitLabel: null,
        quantity: 5,
      }),
      expect.objectContaining({
        unitId: String(surf.units[0]._id),
        unitLabel: 'Regular',
        quantity: 12,
        unitCost: 40_000,
      }),
      expect.objectContaining({
        unitId: String(surf.units[1]._id),
        unitLabel: 'Offer',
        quantity: 24,
        unitCost: 38_000,
      }),
    ]);
    expect(purchaseOrder.orderTotal).toBe(200_000 + 480_000 + 912_000);

    const updated = await authed('patch', `/api/purchase-orders/${purchaseOrder.id}`, accessToken)
      .send({ items: [packLine(surf, 'Offer', 6, 38_000)] })
      .expect(200);
    expect(updated.body.data.purchaseOrder.items).toEqual([
      expect.objectContaining({
        unitId: String(surf.units[1]._id),
        unitLabel: 'Offer',
        quantity: 6,
      }),
    ]);
    expect(updated.body.data.purchaseOrder.orderTotal).toBe(228_000);
  });

  it('rejects a pack of another product and a pack listed twice', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const surf = await createSurf();
    const daal = await createDaal();
    const daalUnitId = String(daal.units[0]._id);

    const wrong = await createDraft(accessToken, supplier, [
      { ...line(surf, 1, 100), unitId: daalUnitId },
      { ...line(daal, 500, 100), unitId: FAKE_ID },
      packLine(daal, '1 kg', 1000, 100),
    ]).expect(400);
    expect(wrong.body.error).toMatchObject({
      code: 'UNIT_NOT_FOUND',
      details: [
        { productId: String(surf._id), unitId: daalUnitId },
        { productId: String(daal._id), unitId: FAKE_ID },
      ],
    });

    const twice = await createDraft(accessToken, supplier, [
      packLine(surf, 'Offer', 1, 100),
      packLine(surf, 'Offer', 2, 100),
    ]).expect(400);
    expect(twice.body.error.details).toEqual([
      { field: 'items', message: 'Each product or pack can appear only once' },
    ]);

    const draft = await createDraft(accessToken, supplier, [line(surf, 1, 100)]).expect(201);
    const patched = await authed(
      'patch',
      `/api/purchase-orders/${draft.body.data.purchaseOrder.id}`,
      accessToken,
    )
      .send({ items: [{ ...line(surf, 1, 100), unitId: daalUnitId }] })
      .expect(400);
    expect(patched.body.error.code).toBe('UNIT_NOT_FOUND');
    expect(await PurchaseOrder.countDocuments()).toBe(1);
  });

  it('receives pack lines into one stock and averages their costs one after the other', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const surf = await createSurf();
    const created = await createDraft(accessToken, supplier, [
      packLine(surf, 'Regular', 12, 42_000),
      packLine(surf, 'Offer', 24, 36_000),
    ]).expect(201);
    const order = created.body.data.purchaseOrder;

    const response = await action(accessToken, order, 'receive')
      .send({
        items: [
          { lineId: lineOf(order, 'Offer').id, quantity: 24, unitCost: 36_000, kaatQuantity: 4 },
        ],
      })
      .expect(200);

    const received = response.body.data.purchaseOrder;
    expect(lineOf(received, 'Regular')).toMatchObject({ receivedQuantity: 12, kaatQuantity: 0 });
    expect(lineOf(received, 'Offer')).toMatchObject({ receivedQuantity: 24, kaatQuantity: 4 });
    expect(await stockOf(surf)).toEqual({ warehouse: 10 + 12 + 20, shop: 0 });
    // (10 x Rs 400 + 12 x Rs 420 + 24 x Rs 360 billed for 20 stocked) / 42 = Rs 420.95
    expect(await costsOf(surf)).toEqual({ avgCost: 42_095.24, lastCost: 43_200 });
    const movements = await StockMovement.find({ product: surf._id }).sort({ _id: 1 }).lean();
    expect(movements.map(({ quantity, unitCost }) => ({ quantity, unitCost }))).toEqual([
      { quantity: 12, unitCost: 42_000 },
      { quantity: 20, unitCost: 43_200 },
    ]);
  });

  it('still loads and receives lines saved before packs existed', async () => {
    const { accessToken, daal, order } = await setupOrderedPo();
    await PurchaseOrder.collection.updateOne(
      { poNumber: order.poNumber },
      { $unset: { 'items.$[].unitId': 1, 'items.$[].unitLabel': 1 } },
    );

    const fetched = await authed('get', `/api/purchase-orders/${order.id}`, accessToken).expect(200);
    expect(fetched.body.data.purchaseOrder.items).toEqual(
      order.items.map(() => expect.objectContaining({ unitId: null, unitLabel: null })),
    );

    await action(accessToken, order, 'receive').expect(200);
    expect(await stockOf(daal)).toEqual({ warehouse: 15_000, shop: 1000 });
  });
});

describe('purchase discount', () => {
  const GST = { name: 'GST', type: 'percent', value: 2000 };
  const TEN_PERCENT = { type: 'percent', value: 1000 };

  it('takes the discount off the goods before the taxes, and lowers the stocked cost', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const rice = await createProduct({ name: 'Rice', avgCost: 0 });

    // 50 kg at Rs 400/kg = Rs 20,000; 10% off = Rs 18,000; 20% GST on that = Rs 3,600.
    const created = await createDraft(accessToken, supplier, [line(rice, 50_000, 40_000)], {
      discount: TEN_PERCENT,
      taxes: [GST],
    }).expect(201);
    const order = created.body.data.purchaseOrder;
    expect(order).toMatchObject({
      discount: { type: 'percent', value: 1000, amount: 200_000 },
      taxes: [expect.objectContaining({ amount: 360_000 })],
      orderTotal: 2_160_000,
    });

    // Left out on receiving, the order's own discount applies.
    const response = await action(accessToken, order, 'receive').expect(200);

    expect(response.body.data.purchaseOrder).toMatchObject({
      discount: { type: 'percent', value: 1000, amount: 200_000 },
      receivedTotal: 2_160_000,
      items: [expect.objectContaining({ taxAmount: 360_000, discountAmount: 200_000 })],
    });
    expect(await balanceOf(supplier)).toBe(2_160_000);
    // Rs 21,600 over 50 kg = Rs 432/kg.
    expect(await costsOf(rice)).toEqual({ avgCost: 43_200, lastCost: 43_200 });

    const audit = await AuditLog.findOne({ action: 'purchase_order.receive' }).lean();
    expect(audit.changes.map((change) => change.field)).toEqual(['receivedTotal', 'taxes', 'discount']);
  });

  it('takes a discount entered on receiving and spreads it exactly over the lines', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const [daal, oil] = [await createDaal(), await createOil()];
    const created = await createDraft(accessToken, supplier, [
      line(daal, 5000, 40_000),
      line(oil, 3, 33_333),
    ]).expect(201);

    const response = await action(accessToken, created.body.data.purchaseOrder, 'receive')
      .send({ discount: { type: 'fixed', value: 10_000 } })
      .expect(200);

    // Subtotal Rs 2000 + Rs 999.99; Rs 100 off.
    const received = response.body.data.purchaseOrder;
    expect(received.receivedTotal).toBe(299_999 - 10_000);
    expect(received.items.map((item) => item.discountAmount)).toEqual([6_667, 3_333]);
    expect(await balanceOf(supplier)).toBe(289_999);
    // Daal: (Rs 2000 - Rs 66.67) / 5 kg = Rs 386.67/kg.
    expect((await costsOf(daal)).lastCost).toBe(38_666.6);
  });

  it('edits and removes the discount of a draft', async () => {
    const { accessToken } = await loginAs('manager');
    const supplier = await createSupplier();
    const oil = await createOil();
    const created = await createDraft(accessToken, supplier, [line(oil, 10, 30_000)]).expect(201);
    const path = `/api/purchase-orders/${created.body.data.purchaseOrder.id}`;

    const discounted = await authed('patch', path, accessToken)
      .send({ discount: { type: 'fixed', value: 50_000 } })
      .expect(200);
    expect(discounted.body.data.purchaseOrder).toMatchObject({
      discount: { type: 'fixed', value: 50_000, amount: 50_000 },
      orderTotal: 250_000,
    });

    const cleared = await authed('patch', path, accessToken).send({ discount: null }).expect(200);
    expect(cleared.body.data.purchaseOrder).toMatchObject({ discount: null, orderTotal: 300_000 });
  });

  it('rejects a fixed discount above the goods total', async () => {
    const { accessToken, supplier, oil, order } = await setupOrderedPo();

    const response = await action(accessToken, order, 'receive')
      .send({ discount: { type: 'fixed', value: order.orderTotal + 1 } })
      .expect(400);
    expect(response.body.error.code).toBe('DISCOUNT_TOO_LARGE');
    expect((await PurchaseOrder.findById(order.id).lean()).status).toBe('ordered');

    const draft = await createDraft(accessToken, supplier, [line(oil, 1, 100)], {
      discount: { type: 'fixed', value: 101 },
    }).expect(400);
    expect(draft.body.error.code).toBe('DISCOUNT_TOO_LARGE');
  });

  it.each([
    [{ discount: { type: 'off', value: 1 } }, 'discount.type', 'Discount type must be percent or fixed'],
    [{ discount: { type: 'percent', value: -1 } }, 'discount.value', 'Discount cannot be negative'],
    [{ discount: { type: 'percent', value: 10_001 } }, 'discount.value', 'Discount is too large (percent at most 100)'],
  ])('rejects an invalid discount %#', async (body, field, message) => {
    const { accessToken, order } = await setupOrderedPo();

    const response = await action(accessToken, order, 'receive').send(body).expect(400);
    expect(response.body.error.details).toEqual([{ field, message }]);
  });
});
