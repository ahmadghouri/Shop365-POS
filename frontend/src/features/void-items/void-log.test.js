import { idb } from '@/lib/idb';
import { mockApi, networkDown } from '@/test/mock-api';
import { apiError, ok } from '@/test/pos-fixtures';
import { buildVoids, saveVoids, sendVoids } from './void-log';

const USER_ID = 'user-1';
const BILL = 'bill-1';

/** A priced cart line of 3 × 500 g daal (Rs 750) and one of 1.5 kg loose (Rs 750). */
const unitLine = {
  id: 1,
  productId: 'product-daal',
  unitId: 'unit-500g',
  unit: { quantity: 500 },
  count: 3,
  quantity: 1500,
  lineTotal: 75000,
  available: true,
};
const looseLine = {
  id: 2,
  productId: 'product-daal',
  unitId: null,
  quantity: 1500,
  lineTotal: 75000,
  available: true,
};

const saved = async () => (await idb.get('keyval', 'voidItems')) ?? [];
const sentIds = (fetchMock) =>
  fetchMock.mock.calls
    .filter(([url]) => url === '/api/void-items')
    .flatMap(([, init]) => JSON.parse(init.body).items.map((item) => item.clientId));

describe('buildVoids', () => {
  it('takes whole lines, skipping those no longer for sale', () => {
    const voids = buildVoids('cleared', [unitLine, looseLine, { ...looseLine, available: false }], BILL);
    expect(voids).toEqual([
      expect.objectContaining({ kind: 'cleared', unitId: 'unit-500g', quantity: 1500, count: 3, amount: 75000 }),
      expect.objectContaining({ kind: 'cleared', unitId: null, quantity: 1500, count: null, amount: 75000 }),
    ]);
    expect(voids[0].billRequestId).toBe(BILL);
  });

  it('takes the part a count or quantity was lowered by, and nothing when it went up', () => {
    expect(buildVoids('reduced', [unitLine], BILL, 1)).toEqual([
      expect.objectContaining({ quantity: 1000, count: 2, amount: 50000 }),
    ]);
    expect(buildVoids('reduced', [looseLine], BILL, 1000)).toEqual([
      expect.objectContaining({ quantity: 500, count: null, amount: 25000 }),
    ]);
    expect(buildVoids('reduced', [unitLine], BILL, 4)).toEqual([]);
  });
});

describe('saveVoids', () => {
  it('keeps voids made offline and sends them once the server answers', async () => {
    let online = false;
    const fetchMock = mockApi({
      'POST /api/void-items': () => (online ? ok({ recorded: 1 }, 201) : networkDown()),
    });
    const [item] = buildVoids('removed', [unitLine], BILL);

    await saveVoids(USER_ID, [item]);
    expect(await saved()).toEqual([{ userId: USER_ID, item }]);

    online = true;
    await sendVoids(USER_ID);
    expect(await saved()).toEqual([]);
    expect(sentIds(fetchMock)).toEqual([item.clientId, item.clientId]);
  });

  it("drops voids the server refuses and leaves another user's for them", async () => {
    const fetchMock = mockApi({
      'POST /api/void-items': apiError(400, 'VALIDATION_ERROR', 'Invalid input'),
    });
    const [mine] = buildVoids('removed', [unitLine], BILL);
    const [theirs] = buildVoids('removed', [looseLine], BILL);
    await idb.set('keyval', 'voidItems', [{ userId: 'user-2', item: theirs }]);

    await saveVoids(USER_ID, [mine]);

    expect(await saved()).toEqual([{ userId: 'user-2', item: theirs }]);
    expect(sentIds(fetchMock)).toEqual([mine.clientId]);
  });
});
