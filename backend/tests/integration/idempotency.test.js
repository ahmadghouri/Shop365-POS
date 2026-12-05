const { randomUUID } = require('node:crypto');
const { Schema, Types, model } = require('mongoose');
const { withIdempotency } = require('../../src/lib/idempotency');
const { runInTransaction } = require('../../src/lib/transaction');
const { Stock } = require('../../src/models/Stock');
const { StockMovement } = require('../../src/models/StockMovement');
const { applyStockChanges } = require('../../src/services/stock.service');
const { useTestDatabase } = require('../helpers/db');

const Probe = model(
  'IdempotencyProbe',
  new Schema({
    clientRequestId: { type: String, required: true, unique: true },
    createdBy: { type: Schema.Types.ObjectId },
    cashier: { type: Schema.Types.ObjectId },
  }),
);

useTestDatabase();

describe('withIdempotency', () => {
  const userId = new Types.ObjectId();
  const otherUserId = new Types.ObjectId();

  function createProbe(clientRequestId, createdBy = userId) {
    return Probe.create({ clientRequestId, createdBy });
  }

  it('creates once and replays the same document for the same user', async () => {
    const clientRequestId = randomUUID();
    const first = await withIdempotency(Probe, { clientRequestId, userId }, () =>
      createProbe(clientRequestId),
    );
    const create = jest.fn();
    const second = await withIdempotency(Probe, { clientRequestId, userId: String(userId) }, create);

    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(String(second.doc._id)).toBe(String(first.doc._id));
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects a request id already used by another user', async () => {
    const clientRequestId = randomUUID();
    await createProbe(clientRequestId, otherUserId);
    const create = jest.fn();

    await expect(withIdempotency(Probe, { clientRequestId, userId }, create)).rejects.toMatchObject({
      statusCode: 409,
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('checks ownership on a custom user field', async () => {
    const clientRequestId = randomUUID();
    await Probe.create({ clientRequestId, cashier: userId, createdBy: otherUserId });

    const result = await withIdempotency(
      Probe,
      { clientRequestId, userId, userField: 'cashier' },
      jest.fn(),
    );
    expect(result.replayed).toBe(true);
  });

  it('returns the winner when a concurrent request inserts first (duplicate key)', async () => {
    const clientRequestId = randomUUID();
    const result = await withIdempotency(Probe, { clientRequestId, userId }, async () => {
      const winner = await createProbe(clientRequestId);
      await createProbe(clientRequestId);
      return winner;
    });

    expect(result.replayed).toBe(true);
    expect(await Probe.countDocuments({ clientRequestId })).toBe(1);
  });

  it('rejects the race when another user won it', async () => {
    const clientRequestId = randomUUID();

    await expect(
      withIdempotency(Probe, { clientRequestId, userId }, async () => {
        await createProbe(clientRequestId, otherUserId);
        return createProbe(clientRequestId);
      }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('passes other errors through', async () => {
    await expect(
      withIdempotency(Probe, { clientRequestId: randomUUID(), userId }, () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
  });

  it('creates exactly one document for parallel identical requests', async () => {
    const clientRequestId = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        withIdempotency(Probe, { clientRequestId, userId }, () => createProbe(clientRequestId)),
      ),
    );

    expect(results.filter((result) => !result.replayed)).toHaveLength(1);
    expect(new Set(results.map((result) => String(result.doc._id))).size).toBe(1);
    expect(await Probe.countDocuments({ clientRequestId })).toBe(1);
  });

  it('applies a stock adjustment once when the same request races itself', async () => {
    const productId = new Types.ObjectId();
    await Stock.create({ product: productId, location: 'shop', quantity: 0 });
    const clientRequestId = randomUUID();

    const adjust = () =>
      withIdempotency(StockMovement, { clientRequestId, userId }, () =>
        runInTransaction(async (session) => {
          const { movements } = await applyStockChanges(
            [{ productId, productName: 'Daal', location: 'shop', quantity: 5, type: 'adjustment', reason: 'stock_in' }],
            { session, userId, clientRequestId },
          );
          return movements[0];
        }),
      );

    const results = await Promise.all([adjust(), adjust(), adjust()]);

    expect(results.filter((result) => !result.replayed)).toHaveLength(1);
    expect(await StockMovement.countDocuments({ clientRequestId })).toBe(1);
    expect((await Stock.findOne({ product: productId }).lean()).quantity).toBe(5);
  });
});
