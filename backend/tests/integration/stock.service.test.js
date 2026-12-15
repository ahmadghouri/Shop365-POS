const { Types } = require('mongoose');
const { runInTransaction } = require('../../src/lib/transaction');
const { Stock } = require('../../src/models/Stock');
const { StockBatch, toPublicBatch } = require('../../src/models/StockBatch');
const { StockMovement, toPublicMovement } = require('../../src/models/StockMovement');
const { User } = require('../../src/models/User');
const stockService = require('../../src/services/stock.service');
const { useTestDatabase } = require('../helpers/db');

useTestDatabase();

const JAN = new Date('2030-01-31T00:00:00.000Z');
const FEB = new Date('2030-02-28T00:00:00.000Z');
const MAR = new Date('2030-03-31T00:00:00.000Z');
const EXPIRED = new Date('2020-01-01T00:00:00.000Z');

const userId = new Types.ObjectId();

/** Stock rows for a new product id (no Product document needed). */
async function seedStock({ warehouse = 0, shop = 0 } = {}) {
  const productId = new Types.ObjectId();
  await Stock.insertMany([
    { product: productId, location: 'warehouse', quantity: warehouse },
    { product: productId, location: 'shop', quantity: shop },
  ]);
  return productId;
}

async function seedBatch(productId, location, expiryDate, quantity) {
  const batch = await StockBatch.create({ product: productId, location, expiryDate, quantity });
  return batch._id;
}

async function quantityOf(productId, location) {
  return (await Stock.findOne({ product: productId, location }).lean()).quantity;
}

/** Remaining batch quantities at a location, earliest expiry first. */
async function batchesOf(productId, location) {
  const batches = await StockBatch.find({ product: productId, location }).sort({ expiryDate: 1 }).lean();
  return batches.map((batch) => [batch.expiryDate.toISOString().slice(0, 10), batch.quantity]);
}

function apply(changes, options = {}) {
  return runInTransaction((session) =>
    stockService.applyStockChanges(changes, { session, userId, ...options }),
  );
}

function transfer(items, from = 'warehouse', to = 'shop', options = {}) {
  return runInTransaction((session) =>
    stockService.transferStock({ items, from, to }, { session, userId, ...options }),
  );
}

const change = (productId, location, quantity, extra = {}) => ({
  productId,
  productName: 'Daal Chana',
  location,
  quantity,
  type: quantity > 0 ? 'adjustment' : 'sale',
  ...extra,
});

describe('stock.service', () => {
  describe('createStockRows', () => {
    it('creates both locations at quantity 0 with their thresholds', async () => {
      const productId = new Types.ObjectId();

      const levels = await runInTransaction((session) =>
        stockService.createStockRows(productId, { warehouse: 50 }, { session }),
      );

      const expected = {
        warehouse: { quantity: 0, lowStockThreshold: 50 },
        shop: { quantity: 0, lowStockThreshold: 0 },
      };
      expect(levels).toEqual(expected);
      expect((await stockService.getStockLevels([productId])).get(String(productId))).toEqual(expected);
    });
  });

  describe('applyStockChanges', () => {
    it('applies signed changes in order and records each movement with its balance', async () => {
      const productId = await seedStock({ warehouse: 10 });
      const ref = { kind: 'purchase_order', id: new Types.ObjectId() };

      const { balances, movements } = await apply(
        [
          change(productId, 'shop', 5, { type: 'purchase_receive', unitCost: 1_200, note: 'Invoice 42' }),
          change(productId, 'shop', -2),
          change(productId, 'warehouse', -3, { type: 'adjustment', reason: 'wastage' }),
        ],
        { ref, clientRequestId: 'request-1' },
      );

      expect(balances).toEqual([
        { productId: String(productId), location: 'shop', quantity: 3 },
        { productId: String(productId), location: 'warehouse', quantity: 7 },
      ]);
      expect(movements.map(({ location, quantity, balanceAfter }) => [location, quantity, balanceAfter])).toEqual([
        ['shop', 5, 5],
        ['shop', -2, 3],
        ['warehouse', -3, 7],
      ]);
      expect(await quantityOf(productId, 'shop')).toBe(3);
      expect(await quantityOf(productId, 'warehouse')).toBe(7);

      const user = await User.create({ name: 'Manager', email: 'm@example.com', passwordHash: 'x' });
      await StockMovement.updateMany({}, { createdBy: user._id });
      const stored = await StockMovement.findById(movements[0]._id).populate('createdBy', 'name').lean();
      expect(toPublicMovement(stored, { includeCost: true })).toEqual({
        id: String(movements[0]._id),
        product: { id: String(productId), name: 'Daal Chana' },
        location: 'shop',
        type: 'purchase_receive',
        quantity: 5,
        balanceAfter: 5,
        unitCost: 1_200,
        reason: null,
        note: 'Invoice 42',
        ref: { kind: 'purchase_order', id: String(ref.id) },
        createdBy: { id: String(user._id), name: 'Manager' },
        createdAt: stored.createdAt,
      });
      expect(toPublicMovement(movements[2], { includeCost: true })).toMatchObject({
        type: 'adjustment',
        reason: 'wastage',
        unitCost: null,
        note: '',
        createdBy: { id: String(userId), name: null },
      });
    });

    it('rolls back everything and lists every shortage when any item is short', async () => {
      const enough = await seedStock({ shop: 10 });
      const short = await seedStock({ shop: 1 });
      const empty = await seedStock();
      await seedBatch(enough, 'shop', JAN, 4);

      const error = await apply([
        change(enough, 'shop', -5),
        change(short, 'shop', -3, { productName: 'Ketchup' }),
        change(empty, 'shop', -1, { productName: 'Ghee' }),
        change(enough, 'shop', 2, { expiryDate: FEB }),
      ]).catch((caught) => caught);

      expect(error).toMatchObject({ statusCode: 409, code: 'INSUFFICIENT_STOCK' });
      expect(error.details).toEqual([
        { productId: String(short), productName: 'Ketchup', location: 'shop', requested: 3, available: 1 },
        { productId: String(empty), productName: 'Ghee', location: 'shop', requested: 1, available: 0 },
      ]);
      expect(await quantityOf(enough, 'shop')).toBe(10);
      expect(await quantityOf(short, 'shop')).toBe(1);
      expect(await batchesOf(enough, 'shop')).toEqual([['2030-01-31', 4]]);
      expect(await StockMovement.countDocuments()).toBe(0);
    });

    it('adds a batch for an increase with an expiry date', async () => {
      const productId = await seedStock();
      const ref = { kind: 'purchase_order', id: new Types.ObjectId() };

      await apply([change(productId, 'warehouse', 12, { type: 'purchase_receive', expiryDate: JAN })], { ref });

      const [batch] = await StockBatch.find({ product: productId }).lean();
      expect(batch).toMatchObject({ location: 'warehouse', quantity: 12, expiryDate: JAN, ref });
      expect(batch.receivedAt).toBeInstanceOf(Date);
      expect(toPublicBatch({ ...batch, product: { _id: productId, name: 'Daal Chana' } })).toEqual({
        id: String(batch._id),
        product: { id: String(productId), name: 'Daal Chana' },
        location: 'warehouse',
        expiryDate: JAN,
        quantity: 12,
        receivedAt: batch.receivedAt,
      });
    });

    it('consumes the earliest expiry first, then untracked stock', async () => {
      const productId = await seedStock({ shop: 30 });
      await seedBatch(productId, 'shop', MAR, 10);
      await seedBatch(productId, 'shop', JAN, 5);
      await seedBatch(productId, 'shop', FEB, 10);

      await apply([change(productId, 'shop', -18)]);
      expect(await batchesOf(productId, 'shop')).toEqual([
        ['2030-01-31', 0],
        ['2030-02-28', 0],
        ['2030-03-31', 7],
      ]);

      await apply([change(productId, 'shop', -10)]);
      expect(await batchesOf(productId, 'shop')).toEqual([
        ['2030-01-31', 0],
        ['2030-02-28', 0],
        ['2030-03-31', 0],
      ]);
      expect(await quantityOf(productId, 'shop')).toBe(2);
    });

    it('lets a later decrease consume a batch added earlier in the same call', async () => {
      const productId = await seedStock();

      const { movements } = await apply([
        change(productId, 'shop', 10, { expiryDate: JAN }),
        change(productId, 'shop', -4),
      ]);

      expect(movements.map((movement) => movement.balanceAfter)).toEqual([10, 6]);
      expect(await batchesOf(productId, 'shop')).toEqual([['2030-01-31', 6]]);
    });

    it('takes a decrease from the given batch', async () => {
      const productId = await seedStock({ shop: 15 });
      await seedBatch(productId, 'shop', JAN, 5);
      const febBatch = await seedBatch(productId, 'shop', FEB, 10);

      await apply([change(productId, 'shop', -6, { type: 'adjustment', reason: 'expiry', batchId: febBatch })]);

      expect(await batchesOf(productId, 'shop')).toEqual([
        ['2030-01-31', 5],
        ['2030-02-28', 4],
      ]);
      expect(await quantityOf(productId, 'shop')).toBe(9);
    });

    it('rejects a batch that lacks the quantity and rolls back', async () => {
      const productId = await seedStock({ shop: 15 });
      const janBatch = await seedBatch(productId, 'shop', JAN, 5);

      const error = await apply([change(productId, 'shop', -6, { batchId: janBatch })]).catch(
        (caught) => caught,
      );

      expect(error).toMatchObject({ statusCode: 409, code: 'BATCH_INSUFFICIENT' });
      expect(error.details).toEqual([{ batchId: String(janBatch), requested: 6, available: 5 }]);
      expect(await quantityOf(productId, 'shop')).toBe(15);
      expect(await StockMovement.countDocuments()).toBe(0);
    });

    it('rejects a batch of another product or location', async () => {
      const productId = await seedStock({ shop: 5, warehouse: 5 });
      const warehouseBatch = await seedBatch(productId, 'warehouse', JAN, 5);

      await expect(apply([change(productId, 'shop', -1, { batchId: warehouseBatch })])).rejects.toMatchObject({
        statusCode: 404,
        code: 'BATCH_NOT_FOUND',
      });
      expect(await quantityOf(productId, 'shop')).toBe(5);
    });

    it('never stores an invalid movement quantity', async () => {
      const productId = await seedStock({ shop: 5 });

      await expect(apply([change(productId, 'shop', 1.5)])).rejects.toThrow(/non-zero integer/);
      expect(await quantityOf(productId, 'shop')).toBe(5);
    });
  });

  describe('transferStock', () => {
    it('pairs out and in movements and moves the consumed batches with their expiry', async () => {
      const daal = await seedStock({ warehouse: 20 });
      const ghee = await seedStock({ warehouse: 3, shop: 1 });
      await seedBatch(daal, 'warehouse', JAN, 4);
      await seedBatch(daal, 'warehouse', FEB, 10);
      const ref = { kind: 'transfer', id: new Types.ObjectId() };

      const { balances, movements } = await transfer(
        [
          { productId: daal, productName: 'Daal Chana', quantity: 6 },
          { productId: ghee, productName: 'Ghee', quantity: 3 },
        ],
        'warehouse',
        'shop',
        { ref, clientRequestId: 'transfer-1' },
      );

      expect(movements.map(({ productName, type, location, quantity, balanceAfter }) => [
        productName,
        type,
        location,
        quantity,
        balanceAfter,
      ])).toEqual([
        ['Daal Chana', 'transfer_out', 'warehouse', -6, 14],
        ['Daal Chana', 'transfer_in', 'shop', 6, 6],
        ['Ghee', 'transfer_out', 'warehouse', -3, 0],
        ['Ghee', 'transfer_in', 'shop', 3, 4],
      ]);
      expect(movements.every((movement) => movement.clientRequestId === 'transfer-1')).toBe(true);
      expect(balances).toEqual([
        { productId: String(daal), location: 'warehouse', quantity: 14 },
        { productId: String(ghee), location: 'warehouse', quantity: 0 },
        { productId: String(daal), location: 'shop', quantity: 6 },
        { productId: String(ghee), location: 'shop', quantity: 4 },
      ]);
      expect(await batchesOf(daal, 'warehouse')).toEqual([
        ['2030-01-31', 0],
        ['2030-02-28', 8],
      ]);
      expect(await batchesOf(daal, 'shop')).toEqual([
        ['2030-01-31', 4],
        ['2030-02-28', 2],
      ]);
      expect(await StockBatch.countDocuments({ location: 'shop', 'ref.id': ref.id })).toBe(2);
    });

    it('moves nothing when any item is short', async () => {
      const daal = await seedStock({ warehouse: 10 });
      const ghee = await seedStock({ warehouse: 1 });
      await seedBatch(daal, 'warehouse', JAN, 10);

      await expect(
        transfer([
          { productId: daal, productName: 'Daal Chana', quantity: 5 },
          { productId: ghee, productName: 'Ghee', quantity: 2 },
        ]),
      ).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK', details: [expect.objectContaining({ requested: 2, available: 1 })] });

      expect(await quantityOf(daal, 'warehouse')).toBe(10);
      expect(await quantityOf(daal, 'shop')).toBe(0);
      expect(await batchesOf(daal, 'warehouse')).toEqual([['2030-01-31', 10]]);
      expect(await batchesOf(daal, 'shop')).toEqual([]);
      expect(await StockMovement.countDocuments()).toBe(0);
    });

    it('lets exactly one of two concurrent transfers drain the same stock', async () => {
      const productId = await seedStock({ warehouse: 10 });
      await seedBatch(productId, 'warehouse', JAN, 10);
      const items = [{ productId, productName: 'Daal Chana', quantity: 7 }];

      const results = await Promise.allSettled([transfer(items), transfer(items)]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const [rejected] = results.filter((result) => result.status === 'rejected');
      expect(rejected.reason).toMatchObject({ code: 'INSUFFICIENT_STOCK' });

      expect(await quantityOf(productId, 'warehouse')).toBe(3);
      expect(await quantityOf(productId, 'shop')).toBe(7);
      expect(await batchesOf(productId, 'warehouse')).toEqual([['2030-01-31', 3]]);
      expect(await batchesOf(productId, 'shop')).toEqual([['2030-01-31', 7]]);

      const ledger = await StockMovement.find().sort({ _id: 1 }).lean();
      expect(ledger.map(({ type, quantity, balanceAfter }) => [type, quantity, balanceAfter])).toEqual([
        ['transfer_out', -7, 3],
        ['transfer_in', 7, 7],
      ]);
    });
  });

  describe('getStockLevels', () => {
    it('maps each product id to both locations, with zeros for unknown ids', async () => {
      const productId = await seedStock({ warehouse: 8, shop: 2 });
      await Stock.updateOne({ product: productId, location: 'shop' }, { lowStockThreshold: 5 });
      const unknownId = new Types.ObjectId();

      const levels = await stockService.getStockLevels([productId, unknownId]);

      expect(levels.get(String(productId))).toEqual({
        warehouse: { quantity: 8, lowStockThreshold: 0 },
        shop: { quantity: 2, lowStockThreshold: 5 },
      });
      expect(levels.get(String(unknownId))).toEqual({
        warehouse: { quantity: 0, lowStockThreshold: 0 },
        shop: { quantity: 0, lowStockThreshold: 0 },
      });
    });
  });

  describe('below zero', () => {
    it('goes below zero only with allowNegative and still uses up the batches', async () => {
      const productId = await seedStock({ shop: 3 });
      await seedBatch(productId, 'shop', JAN, 2);

      await expect(apply([change(productId, 'shop', -5)])).rejects.toMatchObject({
        code: 'INSUFFICIENT_STOCK',
      });
      const { balances, movements } = await apply([
        change(productId, 'shop', -5, { allowNegative: true }),
      ]);

      expect(balances).toEqual([{ productId: String(productId), location: 'shop', quantity: -2 }]);
      expect(movements[0].balanceAfter).toBe(-2);
      expect(await batchesOf(productId, 'shop')).toEqual([['2030-01-31', 0]]);
    });

    it('fills the minus first, so a new batch holds only what is left', async () => {
      const productId = await seedStock({ warehouse: -3 });

      await apply([change(productId, 'warehouse', 50, { expiryDate: FEB })]);

      expect(await quantityOf(productId, 'warehouse')).toBe(47);
      expect(await batchesOf(productId, 'warehouse')).toEqual([['2030-02-28', 47]]);
    });

    it('adds no batch while the balance stays at or below zero', async () => {
      const productId = await seedStock({ shop: 5, warehouse: -10 });
      await seedBatch(productId, 'shop', MAR, 5);

      await transfer([{ productId, productName: 'Daal Chana', quantity: 4 }], 'shop', 'warehouse');

      expect(await quantityOf(productId, 'warehouse')).toBe(-6);
      expect(await batchesOf(productId, 'warehouse')).toEqual([]);
      expect(await batchesOf(productId, 'shop')).toEqual([['2030-03-31', 1]]);
    });
  });

  describe('findProductsWithExpiredStock', () => {
    it('finds only given products with expired, non-empty batches at the location', async () => {
      const [expired, usedUp, fresh, inWarehouse, notAsked] = await Promise.all(
        Array.from({ length: 5 }, () => seedStock()),
      );
      await Promise.all([
        seedBatch(expired, 'shop', EXPIRED, 2),
        seedBatch(usedUp, 'shop', EXPIRED, 0),
        seedBatch(fresh, 'shop', JAN, 5),
        seedBatch(inWarehouse, 'warehouse', EXPIRED, 5),
        seedBatch(notAsked, 'shop', EXPIRED, 5),
      ]);
      const asked = [expired, usedUp, fresh, inWarehouse];

      expect(await stockService.findProductsWithExpiredStock(asked)).toEqual(new Set([String(expired)]));
      expect(await stockService.findProductsWithExpiredStock(asked, 'warehouse')).toEqual(
        new Set([String(inWarehouse)]),
      );
    });
  });
});
