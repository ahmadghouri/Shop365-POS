import { useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-context';
import { cashCountKeys } from '@/features/cash-counts/use-cash-counts';
import { inventoryKeys } from '@/features/inventory/use-inventory';
import { useChangeShopStock } from '@/features/pos/use-pos';
import { productKeys } from '@/features/products/use-products';
import { reportKeys } from '@/features/reports/use-reports';
import { saleKeys } from '@/features/sales/use-sales';
import { sendVoids } from '@/features/void-items/void-log';
import { useOnline } from '@/hooks/use-online';
import { isNetworkError } from '@/lib/api-client';
import { saleService } from '@/services/sale.service';
import { createOfflineReturn, createOfflineSale, shopStockChanges } from './offline-bills';
import { listQueue, nextOfflineNo, putQueueItem, removeQueueItem } from './offline-store';

const queueKey = ['offline-queue'];
const SYNC_INTERVAL = 30 * 1000;
const NO_ITEMS = [];
const SEND = { sale: saleService.createOffline, return: saleService.createOfflineReturn };
// A sync that fails here (for example storage) simply runs again on the next tick.
const ignore = () => {};

let running = null;

/**
 * Sends the pending bills of `userId` (the server records whoever sends them), oldest first and
 * one at a time. A bill the server refuses is marked failed; no response or a 401 stops the run.
 */
async function sendPending(queryClient, userId) {
  const items = (await listQueue()).filter(
    (item) => item.status === 'pending' && item.user.id === userId,
  );
  let synced = false;
  for (const item of items) {
    try {
      await SEND[item.kind](item.body);
      await removeQueueItem(item.id);
      synced = true;
    } catch (error) {
      if (isNetworkError(error) || error.status === 401) {
        break;
      }
      await putQueueItem({ ...item, status: 'failed', error: error.message });
    }
  }
  await queryClient.invalidateQueries({ queryKey: queueKey });
  if (synced) {
    await Promise.all(
      [saleKeys.all, reportKeys.all, productKeys.all, inventoryKeys.all, cashCountKeys.all].map(
        (queryKey) => queryClient.invalidateQueries({ queryKey }),
      ),
    );
  }
}

/** Syncs the offline queue; a call while a sync runs joins that one. */
export function syncQueue(queryClient, userId) {
  running ??= sendPending(queryClient, userId).finally(() => {
    running = null;
  });
  return running;
}

/** The offline bills saved on this till (every user's), with Sync now, Retry and Remove. */
export function useOfflineQueue() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { data: items = NO_ITEMS } = useQuery({
    queryKey: queueKey,
    queryFn: listQueue,
    staleTime: Infinity,
    networkMode: 'always',
  });
  const syncNow = useCallback(() => syncQueue(queryClient, user.id), [queryClient, user.id]);

  return {
    items,
    syncNow,
    retry: async (item) => {
      await putQueueItem({ ...item, status: 'pending', error: null });
      return syncNow();
    },
    remove: async (id) => {
      await removeQueueItem(id);
      return queryClient.invalidateQueries({ queryKey: queueKey });
    },
  };
}

/** Saves bills made offline in the queue; their items move the till's shop stock at once. */
export function useOfflineBills() {
  const queryClient = useQueryClient();
  const changeShopStock = useChangeShopStock();
  const { user } = useAuth();

  async function save(item, lines, sign) {
    await putQueueItem(item);
    changeShopStock(shopStockChanges(lines, sign));
    queryClient.invalidateQueries({ queryKey: queueKey });
    return item;
  }

  return {
    /** A cash sale on a temporary slip (priced `lines` from `priceCart`); resolves with its receipt. */
    sell: async ({ requestId, lines, subtotal, discount, cashReceived }) => {
      const offlineNo = await nextOfflineNo();
      const sale = createOfflineSale({
        requestId,
        offlineNo,
        lines,
        subtotal,
        discount,
        cashReceived,
        user,
      });
      return (await save(sale, lines, -1)).receipt;
    },
    /** A cash refund without a receipt; the items go back on the shop stock. */
    refund: ({ requestId, lines, subtotal, reason }) =>
      save(createOfflineReturn({ requestId, lines, subtotal, reason, user }), lines, 1),
  };
}

/** Syncs the queue at start and whenever the till is back online, then every 30 s while bills wait. */
export function useSyncEngine() {
  const { user } = useAuth();
  const { items, syncNow } = useOfflineQueue();
  const online = useOnline();
  const waiting = items.some((item) => item.status === 'pending' && item.user.id === user.id);

  useEffect(() => {
    if (online) {
      syncNow().catch(ignore);
      // Items the till took off bills while offline.
      sendVoids(user.id).catch(ignore);
    }
  }, [online, syncNow, user.id]);

  useEffect(() => {
    if (!waiting) {
      return undefined;
    }
    const timer = setInterval(() => syncNow().catch(ignore), SYNC_INTERVAL);
    return () => clearInterval(timer);
  }, [waiting, syncNow]);
}
