const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { AccountEntry } = require('../../src/models/AccountEntry');
const { AuditLog } = require('../../src/models/AuditLog');
const { MoneyAccount } = require('../../src/models/MoneyAccount');
const { ProcessingOrder } = require('../../src/models/ProcessingOrder');
const { Product } = require('../../src/models/Product');
const { Sale } = require('../../src/models/Sale');
const { SaleCostAdjustment } = require('../../src/models/SaleCostAdjustment');
const { Stock } = require('../../src/models/Stock');
const { StockBatch } = require('../../src/models/StockBatch');
const { StockMovement } = require('../../src/models/StockMovement');
const { User } = require('../../src/models/User');
const { useTestDatabase } = require('../helpers/db');
const { createUserAndLogin } = require('../helpers/auth');
const { createProduct } = require('../helpers/fixtures');

useTestDatabase();

const app = createApp();

const FAKE_ID = '0123456789abcdef01234567';
const BASE = '/api/inventory/processing';

const authed = (method, path, token) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

const loginAs = (role, email = `${role}@example.com`) =>
  createUserAndLogin(app, { role, email, name: `Test ${role}` });

const send = (token, body) =>
  authed('post', BASE, token).send({
    clientRequestId: crypto.randomUUID(),
    fromLocation: 'warehouse',
    ...body,
  });

const receive = (token, id, body) =>
  authed('post', `${BASE}/${id}/receive`, token).send({
    clientRequestId: crypto.randomUUID(),
    toLocation: 'warehouse',
    ...body,
  });

const cancel = (token, id, body = {}) => authed('post', `${BASE}/${id}/cancel`, token).send(body);

const stockAt = async (product, location = 'warehouse') =>
  (await Stock.findOne({ product: product._id, location }).lean()).quantity;

const productOf = (product) => Product.findById(product._id).lean();

/** Chana daal (Rs 200/kg avg cost, 20 kg in the warehouse) and besan (Rs 250/kg, 5 kg). */
async function daalAndBesan() {
  const daal = await createProduct({
    name: 'Chana Daal',
    avgCost: 20_000,
    stock: { warehouse: 20_000 },
  });
  const besan = await createProduct({
    name: 'Besan',
    salePrice: 30_000,
    avgCost: 25_000,
    stock: { warehouse: 5000 },
  });
  return { daal, besan };
}

/** Sends `grams` of daal to be ground into besan. */
const daalToBesan = (daal, besan, grams = 10_000) => ({
  inputs: [{ productId: String(daal._id), quantity: grams }],
  outputProductId: String(besan._id),
});

async function sendDaal(token, daal, besan) {
  const response = await send(token, daalToBesan(daal, besan)).expect(201);
  return response.body.data.processingOrder;
}

describe('POST /api/inventory/processing', () => {
  it('takes the inputs out of stock at their avgCost', async () => {
    const manager = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();

    const response = await send(manager.accessToken, {
      ...daalToBesan(daal, besan),
      processor: '  Ali Chakki ',
    }).expect(201);

    // 10 kg at Rs 200 per kg.
    expect(response.body.data.processingOrder).toEqual({
      id: expect.any(String),
      processingNumber: 'PRC-000001',
      status: 'in_process',
      kind: 'single',
      fromLocation: 'warehouse',
      inputs: [
        {
          productId: String(daal._id),
          productName: 'Chana Daal',
          unitType: 'weight',
          quantity: 10_000,
          unitCost: 20_000,
        },
      ],
      inputValue: 200_000,
      output: { productId: String(besan._id), productName: 'Besan', unitType: 'weight' },
      plannedQuantity: null,
      processor: 'Ali Chakki',
      note: '',
      createdBy: { id: manager.user.id, name: 'Test manager' },
      createdAt: expect.any(String),
      received: null,
      cancelled: null,
    });
    expect(await stockAt(daal)).toBe(10_000);
    expect(await stockAt(besan)).toBe(5000);
    const movements = await StockMovement.find().lean();
    expect(movements).toMatchObject([
      { type: 'processing_out', location: 'warehouse', quantity: -10_000, balanceAfter: 10_000 },
    ]);
    expect(movements[0].ref).toMatchObject({ kind: 'processing' });
    expect(String(movements[0].ref.id)).toBe(response.body.data.processingOrder.id);
    const audit = await AuditLog.findOne({ action: 'processing.create' }).lean();
    expect(audit.entityLabel).toBe('PRC-000001 (Chana Daal to Besan)');
  });

  it('keeps the quantity to make of one item made into another', async () => {
    const manager = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();

    const response = await send(manager.accessToken, {
      ...daalToBesan(daal, besan),
      kind: 'single',
      // More daal goes in than besan comes out: a single processing has no limit.
      plannedQuantity: 9500,
    }).expect(201);

    expect(response.body.data.processingOrder).toMatchObject({
      kind: 'single',
      plannedQuantity: 9500,
    });
    expect((await ProcessingOrder.findOne().lean()).plannedQuantity).toBe(9500);
  });

  it('mixes items up to the quantity to make, never more', async () => {
    const manager = await loginAs('manager');
    const dalchini = await createProduct({ name: 'Dalchini', stock: { warehouse: 5000 } });
    const elaichi = await createProduct({ name: 'Elaichi', stock: { warehouse: 5000 } });
    const oil = await createProduct({
      name: 'Oil',
      unitType: 'volume',
      stock: { warehouse: 5000 },
    });
    const masala = await createProduct({ name: 'Garam Masala' });
    const mix = (dalchiniGrams, plannedQuantity) => ({
      kind: 'mix',
      plannedQuantity,
      inputs: [
        { productId: String(dalchini._id), quantity: dalchiniGrams },
        { productId: String(elaichi._id), quantity: 1000 },
        // Litres are not weighed against the kg to make.
        { productId: String(oil._id), quantity: 500 },
      ],
      outputProductId: String(masala._id),
    });

    const over = await send(manager.accessToken, mix(1600, 2500)).expect(400);
    expect(over.body.error).toMatchObject({
      code: 'MIX_OVER_QUANTITY',
      details: [{ used: 2600, plannedQuantity: 2500 }],
    });
    expect(await ProcessingOrder.countDocuments()).toBe(0);
    expect(await stockAt(dalchini)).toBe(5000);

    const response = await send(manager.accessToken, mix(1500, 2500)).expect(201);
    expect(response.body.data.processingOrder).toMatchObject({
      kind: 'mix',
      plannedQuantity: 2500,
    });
    expect(await stockAt(dalchini)).toBe(3500);
  });

  it('does not limit a mix counted in pieces', async () => {
    const manager = await loginAs('manager');
    const soap = await createProduct({
      name: 'Soap',
      unitType: 'piece',
      stock: { warehouse: 10 },
    });
    const towel = await createProduct({
      name: 'Towel',
      unitType: 'piece',
      stock: { warehouse: 10 },
    });
    const giftPack = await createProduct({ name: 'Gift Pack', unitType: 'piece' });

    // 3 soaps and 1 towel make 1 gift pack.
    const response = await send(manager.accessToken, {
      kind: 'mix',
      plannedQuantity: 1,
      inputs: [
        { productId: String(soap._id), quantity: 3 },
        { productId: String(towel._id), quantity: 1 },
      ],
      outputProductId: String(giftPack._id),
    }).expect(201);
    expect(response.body.data.processingOrder).toMatchObject({ kind: 'mix', plannedQuantity: 1 });
  });

  it('reads an order sent before kinds by its number of items', async () => {
    const manager = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const moong = await createProduct({ name: 'Moong Daal', stock: { warehouse: 5000 } });
    const sent = await send(manager.accessToken, {
      inputs: [
        { productId: String(daal._id), quantity: 1000 },
        { productId: String(moong._id), quantity: 1000 },
      ],
      outputProductId: String(besan._id),
    }).expect(201);
    const { id } = sent.body.data.processingOrder;
    await ProcessingOrder.collection.updateOne({}, { $unset: { kind: '', plannedQuantity: '' } });

    const response = await authed('get', `${BASE}/${id}`, manager.accessToken).expect(200);
    expect(response.body.data.processingOrder).toMatchObject({ kind: 'mix', plannedQuantity: null });
  });

  it('refuses a kind that does not fit its items', async () => {
    const manager = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const moong = await createProduct({ name: 'Moong Daal', stock: { warehouse: 5000 } });
    const twoItems = {
      inputs: [
        { productId: String(daal._id), quantity: 1000 },
        { productId: String(moong._id), quantity: 1000 },
      ],
      outputProductId: String(besan._id),
    };

    for (const body of [
      { ...twoItems, kind: 'single', plannedQuantity: 2000 },
      { ...daalToBesan(daal, besan), kind: 'mix', plannedQuantity: 2000 },
      { ...twoItems, kind: 'mix' },
    ]) {
      const response = await send(manager.accessToken, body).expect(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
    // An older till sends no kind: two items are a mix, without a quantity to make.
    const legacy = await send(manager.accessToken, twoItems).expect(201);
    expect(legacy.body.data.processingOrder).toMatchObject({ kind: 'mix', plannedQuantity: null });
  });

  it('applies a replayed request only once', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const body = { clientRequestId: crypto.randomUUID(), ...daalToBesan(daal, besan) };

    const first = await send(accessToken, body).expect(201);
    const replay = await send(accessToken, body).expect(200);

    expect(replay.body.data.processingOrder.id).toBe(first.body.data.processingOrder.id);
    expect(await stockAt(daal)).toBe(10_000);
    expect(await StockMovement.countDocuments()).toBe(1);
    expect(await ProcessingOrder.countDocuments()).toBe(1);
  });

  it('rejects a short input with INSUFFICIENT_STOCK and writes nothing', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();

    const response = await send(accessToken, daalToBesan(daal, besan, 25_000)).expect(409);

    expect(response.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(response.body.error.details).toEqual([
      expect.objectContaining({
        productId: String(daal._id),
        requested: 25_000,
        available: 20_000,
      }),
    ]);
    expect(await stockAt(daal)).toBe(20_000);
    expect(await StockMovement.countDocuments()).toBe(0);
    expect(await ProcessingOrder.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'processing.create' })).toBe(0);
  });

  it('rejects inactive products, shop-only inputs in the warehouse and a sent output', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const meat = await createProduct({ name: 'Chicken', shopOnly: true, stock: { shop: 5000 } });
    await Product.updateOne({ _id: besan._id }, { isActive: false });

    const inactive = await send(accessToken, daalToBesan(daal, besan)).expect(400);
    expect(inactive.body.error).toMatchObject({
      code: 'PRODUCT_UNAVAILABLE',
      details: [{ productId: String(besan._id) }],
    });
    await Product.updateOne({ _id: besan._id }, { isActive: true });

    const shopOnly = await send(accessToken, daalToBesan(meat, besan, 1000)).expect(400);
    expect(shopOnly.body.error.code).toBe('SHOP_ONLY_PRODUCT');
    const fromShop = { ...daalToBesan(meat, besan, 1000), fromLocation: 'shop' };
    await send(accessToken, fromShop).expect(201);

    const same = await send(accessToken, {
      inputs: [
        { productId: String(daal._id), quantity: 1000 },
        { productId: String(besan._id), quantity: 1000 },
      ],
      outputProductId: String(besan._id),
    }).expect(400);
    expect(same.body.error.code).toBe('VALIDATION_ERROR');
    expect(same.body.error.details).toEqual([
      expect.objectContaining({ field: 'outputProductId' }),
    ]);
    expect(await stockAt(daal)).toBe(20_000);
  });

  it('needs the stock permission', async () => {
    const manager = await loginAs('manager');
    const cashier = await loginAs('cashier');
    const { daal, besan } = await daalAndBesan();

    const blocked = await send(cashier.accessToken, daalToBesan(daal, besan)).expect(403);
    expect(blocked.body.error.code).toBe('PERMISSION_DENIED');
    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['stock'] });
    await send(manager.accessToken, daalToBesan(daal, besan)).expect(403);
    expect(await stockAt(daal)).toBe(20_000);
  });
});

describe('POST /api/inventory/processing/:processingId/receive', () => {
  it('stocks the output at the inputs value plus the charge, paid from an account', async () => {
    const manager = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const account = await MoneyAccount.create({ name: 'Galla', type: 'cash', balance: 50_000 });
    const created = await send(manager.accessToken, {
      ...daalToBesan(daal, besan),
      processor: 'Ali Chakki',
    }).expect(201);
    const sent = created.body.data.processingOrder;

    const response = await receive(manager.accessToken, sent.id, {
      receivedQuantity: 9500,
      processingCost: 10_000,
      accountId: String(account._id),
      expiryDate: '2027-06-30',
      note: 'Fine grind',
    }).expect(200);

    // (Rs 2,000 + Rs 100) / 9.5 kg = Rs 221.05 per kg.
    expect(response.body.data.processingOrder).toMatchObject({
      status: 'received',
      received: {
        quantity: 9500,
        toLocation: 'warehouse',
        kaat: 500,
        expiryDate: '2027-06-30T00:00:00.000Z',
        processingCost: 10_000,
        unitCost: 22_105.26,
        account: { id: String(account._id), name: 'Galla' },
        salePrice: null,
        note: 'Fine grind',
        receivedBy: { id: manager.user.id, name: 'Test manager' },
        receivedAt: expect.any(String),
      },
      cancelled: null,
    });
    expect(await stockAt(besan)).toBe(14_500);
    // (5 kg x Rs 250 + 9.5 kg x Rs 221.05) / 14.5 kg = Rs 231.03 per kg; this batch is the last cost.
    expect(await productOf(besan)).toMatchObject({ avgCost: 23_103.45, lastCost: 22_105.26 });
    expect(await StockMovement.findOne({ type: 'processing_in' }).lean()).toMatchObject({
      location: 'warehouse',
      quantity: 9500,
      balanceAfter: 14_500,
      unitCost: 22_105.26,
    });
    expect(await StockBatch.find({ product: besan._id }).lean()).toMatchObject([
      { location: 'warehouse', quantity: 9500, expiryDate: new Date('2027-06-30') },
    ]);

    expect((await MoneyAccount.findById(account._id).lean()).balance).toBe(40_000);
    const entry = await AccountEntry.findOne().lean();
    expect(entry).toMatchObject({
      type: 'processing',
      amount: -10_000,
      note: 'Processing charge, PRC-000001, Ali Chakki',
      ref: { kind: 'processing', label: 'PRC-000001' },
    });
    expect(String(entry._id)).toBe(String((await ProcessingOrder.findById(sent.id)).accountEntry));
    expect(
      (await AuditLog.findOne({ action: 'processing.receive' }).lean()).changes,
    ).toEqual([
      { field: 'receivedQuantity', from: null, to: 9500, unitType: 'weight' },
      { field: 'kaat', from: null, to: 500, unitType: 'weight' },
      { field: 'avgCost', from: 25_000, to: 23_103.45 },
    ]);
  });

  it('has no kaat when the inputs are counted in pieces', async () => {
    const { accessToken } = await loginAs('manager');
    const packs = await createProduct({
      name: 'Sabut Lal Mirch 1 kg',
      unitType: 'piece',
      avgCost: 50_000,
      stock: { shop: 5 },
    });
    const powder = await createProduct({ name: 'Lal Mirch Powder', stock: {} });
    const sent = await send(accessToken, {
      ...daalToBesan(packs, powder, 3),
      fromLocation: 'shop',
    }).expect(201);

    const response = await receive(accessToken, sent.body.data.processingOrder.id, {
      receivedQuantity: 2900,
      toLocation: 'shop',
    }).expect(200);

    // Rs 1,500 over 2.9 kg = Rs 517.24 per kg.
    expect(response.body.data.processingOrder.received).toMatchObject({
      kaat: null,
      processingCost: 0,
      unitCost: 51_724.14,
      account: null,
    });
    expect(await stockAt(powder, 'shop')).toBe(2900);
    expect((await productOf(powder)).avgCost).toBe(51_724.14);
  });

  it('keeps the output costs when nothing sent had a cost and there is no charge', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    await Product.updateOne({ _id: daal._id }, { avgCost: 0 });
    await Product.updateOne({ _id: besan._id }, { lastCost: 24_000 });
    const sent = await sendDaal(accessToken, daal, besan);

    const response = await receive(accessToken, sent.id, { receivedQuantity: 9800 }).expect(200);

    expect(response.body.data.processingOrder.received).toMatchObject({ unitCost: 0 });
    expect(await productOf(besan)).toMatchObject({ avgCost: 25_000, lastCost: 24_000 });
  });

  it('sets a new sale price with a product.update audit entry', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const sent = await sendDaal(accessToken, daal, besan);

    const response = await receive(accessToken, sent.id, {
      receivedQuantity: 9500,
      salePrice: 32_000,
    }).expect(200);

    expect(response.body.data.processingOrder.received.salePrice).toEqual({
      from: 30_000,
      to: 32_000,
    });
    expect((await productOf(besan)).salePrice).toBe(32_000);
    const audit = await AuditLog.findOne({ action: 'product.update' }).lean();
    expect(String(audit.entityId)).toBe(String(besan._id));
    expect(audit.changes).toEqual([{ field: 'salePrice', from: 30_000, to: 32_000 }]);
  });

  it('changes nothing for the same sale price', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const sent = await sendDaal(accessToken, daal, besan);

    const response = await receive(accessToken, sent.id, {
      receivedQuantity: 9500,
      salePrice: 30_000,
    }).expect(200);

    expect(response.body.data.processingOrder.received.salePrice).toBeNull();
    expect(await AuditLog.countDocuments({ action: 'product.update' })).toBe(0);
  });

  it('needs catalog for a sale price and accounts for an account, or changes nothing', async () => {
    const manager = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const account = await MoneyAccount.create({ name: 'Galla', type: 'cash' });
    const sent = await sendDaal(manager.accessToken, daal, besan);

    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['catalog'] });
    const price = await receive(manager.accessToken, sent.id, {
      receivedQuantity: 9500,
      salePrice: 32_000,
    }).expect(403);
    expect(price.body.error.code).toBe('PERMISSION_DENIED');

    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['accounts'] });
    const paid = await receive(manager.accessToken, sent.id, {
      receivedQuantity: 9500,
      processingCost: 10_000,
      accountId: String(account._id),
    }).expect(403);
    expect(paid.body.error.code).toBe('PERMISSION_DENIED');

    expect((await ProcessingOrder.findById(sent.id).lean()).status).toBe('in_process');
    expect(await productOf(besan)).toMatchObject({ salePrice: 30_000, avgCost: 25_000 });
    expect(await stockAt(besan)).toBe(5000);
    expect(await AccountEntry.countDocuments()).toBe(0);
  });

  it('allows an account only with a charge', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const sent = await sendDaal(accessToken, daal, besan);

    const response = await receive(accessToken, sent.id, {
      receivedQuantity: 9500,
      accountId: FAKE_ID,
    }).expect(400);

    expect(response.body.error.details).toEqual([
      expect.objectContaining({ field: 'accountId' }),
    ]);
  });

  it('receives once: a replay returns it unchanged and another receipt is a conflict', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const sent = await sendDaal(accessToken, daal, besan);
    const body = { clientRequestId: crypto.randomUUID(), receivedQuantity: 9500 };

    const first = await receive(accessToken, sent.id, body).expect(200);
    const replay = await receive(accessToken, sent.id, { ...body, receivedQuantity: 9000 }).expect(
      200,
    );
    const again = await receive(accessToken, sent.id, { receivedQuantity: 9500 }).expect(409);

    expect(replay.body.data.processingOrder).toEqual(first.body.data.processingOrder);
    expect(again.body.error.code).toBe('PROCESSING_NOT_RECEIVABLE');
    expect(await stockAt(besan)).toBe(14_500);
    expect(await StockMovement.countDocuments({ type: 'processing_in' })).toBe(1);
  });

  it('rejects an inactive output and a shop-only output in the warehouse', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const sent = await sendDaal(accessToken, daal, besan);

    await Product.updateOne({ _id: besan._id }, { isActive: false });
    const inactive = await receive(accessToken, sent.id, { receivedQuantity: 9500 }).expect(400);
    expect(inactive.body.error.code).toBe('PRODUCT_UNAVAILABLE');

    await Product.updateOne({ _id: besan._id }, { isActive: true, shopOnly: true });
    const shopOnly = await receive(accessToken, sent.id, { receivedQuantity: 9500 }).expect(400);
    expect(shopOnly.body.error.code).toBe('SHOP_ONLY_PRODUCT');

    expect((await ProcessingOrder.findById(sent.id).lean()).status).toBe('in_process');
    await receive(accessToken, sent.id, { receivedQuantity: 9500, toLocation: 'shop' }).expect(200);
    expect(await stockAt(besan, 'shop')).toBe(9500);
  });

  it('hides costs from a manager without reports', async () => {
    const manager = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const sent = await sendDaal(manager.accessToken, daal, besan);
    await User.updateOne({ _id: manager.user.id }, { deniedPermissions: ['reports'] });

    const response = await receive(manager.accessToken, sent.id, {
      receivedQuantity: 9500,
      processingCost: 10_000,
    }).expect(200);

    const order = response.body.data.processingOrder;
    expect(order).not.toHaveProperty('inputValue');
    expect(order.inputs[0]).not.toHaveProperty('unitCost');
    expect(order.received).not.toHaveProperty('processingCost');
    expect(order.received).not.toHaveProperty('unitCost');
    expect(order.received).toMatchObject({ quantity: 9500, kaat: 500 });
  });

  it('settles the pending cost of a sale made before the output came in', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal } = await daalAndBesan();
    const packs = await createProduct({
      name: 'Besan 1 kg pack',
      unitType: 'piece',
      salePrice: 25_000,
      units: [],
    });
    const sale = await authed('post', '/api/sales', accessToken)
      .send({
        clientRequestId: crypto.randomUUID(),
        items: [{ productId: String(packs._id), quantity: 4 }],
        cashReceived: 100_000,
        expectedTotal: 100_000,
        allowShortStock: true,
      })
      .expect(201);
    const sent = await sendDaal(accessToken, daal, packs);

    await receive(accessToken, sent.id, { receivedQuantity: 10, toLocation: 'shop' }).expect(200);

    // Rs 2,000 over 10 packs = Rs 200 a pack, for the 4 sold at no cost.
    const [line] = (await Sale.findById(sale.body.data.sale.id).lean()).items;
    expect(line).toMatchObject({ costAdjustment: 80_000, costPending: 0 });
    expect(await SaleCostAdjustment.find().lean()).toMatchObject([
      {
        kind: 'settled',
        quantity: 4,
        toUnitCost: 20_000,
        source: { kind: 'processing', label: sent.processingNumber },
      },
    ]);
    expect((await stockAt(packs, 'shop')) + (await stockAt(packs))).toBe(6);
  });
});

describe('POST /api/inventory/processing/:processingId/cancel', () => {
  it('puts the inputs back and cannot be cancelled or received again', async () => {
    const manager = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const sent = await sendDaal(manager.accessToken, daal, besan);

    const response = await cancel(manager.accessToken, sent.id, { reason: 'Mill closed' }).expect(
      200,
    );

    expect(response.body.data.processingOrder).toMatchObject({
      status: 'cancelled',
      received: null,
      cancelled: {
        reason: 'Mill closed',
        cancelledBy: { id: manager.user.id, name: 'Test manager' },
        cancelledAt: expect.any(String),
      },
    });
    expect(await stockAt(daal)).toBe(20_000);
    expect(await StockMovement.findOne({ type: 'processing_return' }).lean()).toMatchObject({
      location: 'warehouse',
      quantity: 10_000,
      balanceAfter: 20_000,
      unitCost: 20_000,
    });
    expect(await AuditLog.countDocuments({ action: 'processing.cancel' })).toBe(1);

    const twice = await cancel(manager.accessToken, sent.id).expect(409);
    expect(twice.body.error.code).toBe('PROCESSING_NOT_CANCELLABLE');
    const received = await receive(manager.accessToken, sent.id, { receivedQuantity: 9500 }).expect(
      409,
    );
    expect(received.body.error.code).toBe('PROCESSING_NOT_RECEIVABLE');
    expect(await stockAt(daal)).toBe(20_000);
    expect(await stockAt(besan)).toBe(5000);
  });

  it('cannot cancel a received order and answers 404 for an unknown one', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const sent = await sendDaal(accessToken, daal, besan);
    await receive(accessToken, sent.id, { receivedQuantity: 9500 }).expect(200);

    const received = await cancel(accessToken, sent.id).expect(409);
    expect(received.body.error.code).toBe('PROCESSING_NOT_CANCELLABLE');
    const missing = await cancel(accessToken, FAKE_ID).expect(404);
    expect(missing.body.error.code).toBe('PROCESSING_NOT_FOUND');
    const missingReceipt = await receive(accessToken, FAKE_ID, { receivedQuantity: 1 }).expect(404);
    expect(missingReceipt.body.error.code).toBe('PROCESSING_NOT_FOUND');
  });
});

describe('GET /api/inventory/processing', () => {
  it('lists newest first, filtered by status and by an input or output product', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const other = await createProduct({ name: 'Zeera', stock: { warehouse: 1000 } });
    const first = await sendDaal(accessToken, daal, besan);
    await receive(accessToken, first.id, { receivedQuantity: 9500 }).expect(200);
    await sendDaal(accessToken, daal, besan);

    const numbers = async (query = '') => {
      const response = await authed('get', `${BASE}${query}`, accessToken).expect(200);
      return response.body.data.processingOrders.map((order) => order.processingNumber);
    };

    expect(await numbers()).toEqual(['PRC-000002', 'PRC-000001']);
    expect(await numbers('?status=received')).toEqual(['PRC-000001']);
    expect(await numbers('?status=in_process')).toEqual(['PRC-000002']);
    expect(await numbers(`?productId=${daal._id}`)).toEqual(['PRC-000002', 'PRC-000001']);
    expect(await numbers(`?productId=${besan._id}&status=received`)).toEqual(['PRC-000001']);
    expect(await numbers(`?productId=${other._id}`)).toEqual([]);
    await authed('get', `${BASE}?status=done`, accessToken).expect(400);
  });

  it('gets one order and answers 404 for an unknown one', async () => {
    const { accessToken } = await loginAs('manager');
    const { daal, besan } = await daalAndBesan();
    const sent = await sendDaal(accessToken, daal, besan);

    const response = await authed('get', `${BASE}/${sent.id}`, accessToken).expect(200);
    expect(response.body.data.processingOrder).toEqual(sent);
    const missing = await authed('get', `${BASE}/${FAKE_ID}`, accessToken).expect(404);
    expect(missing.body.error.code).toBe('PROCESSING_NOT_FOUND');
  });
});

describe('product processing recipe', () => {
  /** Garam masala and two of its spices. */
  async function masala() {
    const dalchini = await createProduct({ name: 'Dalchini', stock: { warehouse: 5000 } });
    const elaichi = await createProduct({ name: 'Elaichi', stock: { warehouse: 5000 } });
    const garamMasala = await createProduct({ name: 'Garam Masala', salePrice: 200_000 });
    return { dalchini, elaichi, garamMasala };
  }

  it('saves a recipe per kg, shows it on the product and at the till, and removes it', async () => {
    const { accessToken } = await loginAs('manager');
    const { dalchini, elaichi, garamMasala } = await masala();
    const path = `/api/products/${garamMasala._id}`;
    // 1 kg of garam masala takes 300 g of dalchini and 200 g of elaichi.
    const recipe = [
      { productId: String(dalchini._id), quantity: 300 },
      { productId: String(elaichi._id), quantity: 200 },
    ];

    const saved = await authed('patch', path, accessToken)
      .send({ processingRecipe: recipe })
      .expect(200);
    expect(saved.body.data.product.processingRecipe).toEqual(recipe);
    const catalog = await authed('get', '/api/products/catalog', accessToken).expect(200);
    const byName = (name) => catalog.body.data.products.find((product) => product.name === name);
    expect(byName('Garam Masala').processingRecipe).toEqual(recipe);
    expect(byName('Dalchini').processingRecipe).toEqual([]);

    const removed = await authed('patch', path, accessToken)
      .send({ processingRecipe: [] })
      .expect(200);
    expect(removed.body.data.product.processingRecipe).toEqual([]);
  });

  it('refuses a recipe that uses the product itself or the same item twice', async () => {
    const { accessToken } = await loginAs('manager');
    const { dalchini, garamMasala } = await masala();
    const path = `/api/products/${garamMasala._id}`;

    const self = await authed('patch', path, accessToken)
      .send({ processingRecipe: [{ productId: String(garamMasala._id), quantity: 100 }] })
      .expect(400);
    expect(self.body.error.code).toBe('INVALID_RECIPE');
    const twice = await authed('patch', path, accessToken)
      .send({
        processingRecipe: [
          { productId: String(dalchini._id), quantity: 100 },
          { productId: String(dalchini._id), quantity: 200 },
        ],
      })
      .expect(400);
    expect(twice.body.error.code).toBe('VALIDATION_ERROR');
    expect((await productOf(garamMasala)).processingRecipe).toEqual([]);
  });

  it('keeps an item used in a recipe from being deleted', async () => {
    const { accessToken } = await loginAs('manager');
    const { dalchini, garamMasala } = await masala();
    await Stock.updateMany({ product: dalchini._id }, { quantity: 0 });
    await authed('patch', `/api/products/${garamMasala._id}`, accessToken)
      .send({ processingRecipe: [{ productId: String(dalchini._id), quantity: 300 }] })
      .expect(200);

    const response = await authed('delete', `/api/products/${dalchini._id}`, accessToken).expect(
      409,
    );

    expect(response.body.error.code).toBe('PRODUCT_IN_USE');
  });
});
