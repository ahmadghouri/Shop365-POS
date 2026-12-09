import { QueryClient } from '@tanstack/react-query';
import { idb } from '@/lib/idb';
import { mockApi, networkDown, unauthorized } from '@/test/mock-api';
import { apiError, ok } from '@/test/pos-fixtures';
import { syncQueue } from './use-offline-queue';

const USER_ID = 'user-1';

/** A pending offline bill rung up `minute` minutes past nine by `userId`. */
const bill = (id, kind, minute, userId = USER_ID) => ({
  id,
  kind,
  body: { clientRequestId: id, expectedTotal: 10000 },
  user: { id: userId, name: 'Jane Doe' },
  createdAt: `2026-12-08T04:0${minute}:00.000Z`,
  status: 'pending',
  error: null,
});

async function queue(...items) {
  for (const item of items) {
    await idb.set('queue', item.id, item);
  }
}

const created = ok({ sale: { id: 'sale-1' }, stock: [] }, 201);
// The bills sent, as [url, clientRequestId]; a 401 also tries to refresh the session.
const sentIds = (fetchMock) =>
  fetchMock.mock.calls
    .filter(([url]) => url.startsWith('/api/sales'))
    .map(([url, options]) => [url, JSON.parse(options.body).clientRequestId]);
const queued = async () =>
  Object.fromEntries((await idb.getAll('queue')).map((item) => [item.id, item.status]));

function startSync() {
  const queryClient = new QueryClient();
  const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
  const invalidated = () => invalidate.mock.calls.map(([filters]) => filters.queryKey);
  return { done: syncQueue(queryClient, USER_ID), invalidated };
}

describe('syncQueue', () => {
  it("sends the user's bills oldest first, removes them and refreshes the server data", async () => {
    await queue(bill('b', 'sale', 2), bill('a', 'return', 1), bill('c', 'sale', 3, 'user-2'));
    const fetchMock = mockApi({
      'POST /api/sales/offline': created,
      'POST /api/sales/returns/offline': created,
    });

    const { done, invalidated } = startSync();
    await done;

    expect(sentIds(fetchMock)).toEqual([
      ['/api/sales/returns/offline', 'a'],
      ['/api/sales/offline', 'b'],
    ]);
    // Another user's bill waits: the server records whoever sends it.
    expect(await queued()).toEqual({ c: 'pending' });
    expect(invalidated()).toEqual([
      ['offline-queue'],
      ['sales'],
      ['reports'],
      ['products'],
      ['inventory'],
      ['cash-counts'],
    ]);
  });

  it('marks a bill the server refuses as failed and goes on with the next', async () => {
    await queue(bill('a', 'sale', 1), bill('b', 'sale', 2));
    const fetchMock = mockApi({
      'POST /api/sales/offline': (request) =>
        request.body.clientRequestId === 'a'
          ? apiError(400, 'TOTAL_MISMATCH', 'The total does not match the prices.', { total: 9000 })
          : created,
    });

    await startSync().done;

    expect(sentIds(fetchMock)).toEqual([
      ['/api/sales/offline', 'a'],
      ['/api/sales/offline', 'b'],
    ]);
    const [failed] = await idb.getAll('queue');
    expect(failed).toMatchObject({
      id: 'a',
      status: 'failed',
      error: 'The total does not match the prices.',
    });
  });

  it.each([
    ['no response', networkDown],
    ['a 401', () => unauthorized('TOKEN_EXPIRED')],
  ])('stops at %s and keeps every bill for the next run', async (_case, route) => {
    await queue(bill('a', 'sale', 1), bill('b', 'sale', 2));
    const fetchMock = mockApi({ 'POST /api/sales/offline': route });

    const { done, invalidated } = startSync();
    await done;

    expect(sentIds(fetchMock)).toEqual([['/api/sales/offline', 'a']]);
    expect(await queued()).toEqual({ a: 'pending', b: 'pending' });
    expect(invalidated()).toEqual([['offline-queue']]);
  });
});
