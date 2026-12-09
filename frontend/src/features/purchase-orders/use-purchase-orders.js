import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { purchaseOrderService } from '@/services/purchase-order.service';
import { inventoryKeys } from '@/features/inventory/use-inventory';
import { moneyAccountKeys } from '@/features/money-accounts/use-money-accounts';
import { saveCopy } from '@/features/offline/offline-store';
import { productKeys } from '@/features/products/use-products';
import { reportKeys } from '@/features/reports/use-reports';
import { settingsKey } from '@/features/settings/use-settings';
import { supplierKeys } from '@/features/suppliers/use-suppliers';

const purchaseOrderKeys = {
  lists: () => ['purchase-orders', 'list'],
  list: (params) => ['purchase-orders', 'list', params],
  // Under `lists`, so every order change refreshes it too.
  auto: () => ['purchase-orders', 'list', 'auto'],
  detail: (purchaseOrderId) => ['purchase-orders', 'detail', purchaseOrderId],
  history: () => ['purchase-orders', 'history'],
  productHistory: (productId, page) => ['purchase-orders', 'history', productId, page],
  lastPurchases: (productIds) => ['purchase-orders', 'history', 'last', productIds],
};

const NO_PRODUCTS = [];
const AUTO_ORDERS_REFRESH_MS = 60 * 1000;

/** One page of a product's past purchases. */
export function usePurchaseHistory(productId, page) {
  return useQuery({
    queryKey: purchaseOrderKeys.productHistory(productId, page),
    queryFn: ({ signal }) => purchaseOrderService.purchaseHistory({ productId, page }, { signal }),
    placeholderData: keepPreviousData,
  });
}

/** The newest purchase of each product on a form, keyed by product id. */
export function useLastPurchases(productIds = NO_PRODUCTS) {
  const ids = [...new Set(productIds)].sort();
  return useQuery({
    queryKey: purchaseOrderKeys.lastPurchases(ids),
    queryFn: ({ signal }) =>
      purchaseOrderService.lastPurchases(ids, { signal }).then((data) => data.lastPurchases),
    enabled: ids.length > 0,
    placeholderData: keepPreviousData,
  });
}

/** One page of purchase orders. The previous page stays visible while the next one loads. */
export function usePurchaseOrderList(params) {
  return useQuery({
    queryKey: purchaseOrderKeys.list(params),
    queryFn: ({ signal }) => purchaseOrderService.list(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function usePurchaseOrder(purchaseOrderId) {
  return useQuery({
    queryKey: purchaseOrderKeys.detail(purchaseOrderId),
    queryFn: ({ signal }) =>
      purchaseOrderService.get(purchaseOrderId, { signal }).then((data) => data.purchaseOrder),
    enabled: Boolean(purchaseOrderId),
  });
}

/** One product's entry in `useLastPurchases`: undefined while unknown, null if never bought. */
export function lastPurchaseOf(query, productId) {
  const purchase = query.data?.[productId];
  if (purchase) {
    return purchase;
  }
  return query.isSuccess && !query.isPlaceholderData ? null : undefined;
}

/** A status change moves the order between list filters, so its detail and the lists refetch. */
function invalidateOrder(queryClient, purchaseOrderId) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.lists() }),
    queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.detail(purchaseOrderId) }),
  ]);
}

export function useCreatePurchaseOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: purchaseOrderService.create,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.lists() }),
  });
}

export function useUpdatePurchaseOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ purchaseOrderId, ...changes }) =>
      purchaseOrderService.update(purchaseOrderId, changes),
    onSuccess: (_data, { purchaseOrderId }) => invalidateOrder(queryClient, purchaseOrderId),
  });
}

/** Drafts made when stock ran low and the low products on no order, checked again every minute. */
export function useAutoOrders() {
  return useQuery({
    queryKey: purchaseOrderKeys.auto(),
    queryFn: ({ signal }) => purchaseOrderService.listAuto({ signal }),
    refetchInterval: AUTO_ORDERS_REFRESH_MS,
  });
}

/** How many automatic drafts wait to be checked; undefined while loading. */
export function useAutoOrderCount() {
  return useAutoOrders().data?.purchaseOrders.length;
}

export function useDraftLowStockOrders() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: purchaseOrderService.draftLowStock,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.lists() }),
  });
}

/** The response is the full new settings, so it replaces their cache; the low products refetch. */
export function useUpdateAutoExtraPercent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (extraPercent) =>
      purchaseOrderService.updateExtraPercent(extraPercent).then((data) => data.settings),
    onSuccess: (settings) => {
      queryClient.setQueryData(settingsKey, saveCopy('settings', settings));
      return queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.auto() });
    },
  });
}

export function useOrderPurchaseOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: purchaseOrderService.order,
    onSuccess: (_data, purchaseOrderId) => invalidateOrder(queryClient, purchaseOrderId),
  });
}

export function useCancelPurchaseOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: purchaseOrderService.cancel,
    onSuccess: (_data, purchaseOrderId) => invalidateOrder(queryClient, purchaseOrderId),
  });
}

/** Receiving changes stock, product costs, the supplier balance and the reports. */
export function useReceivePurchaseOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ purchaseOrderId, ...receipt }) =>
      purchaseOrderService.receive(purchaseOrderId, receipt),
    onSuccess: (_data, { purchaseOrderId }) =>
      Promise.all([
        invalidateOrder(queryClient, purchaseOrderId),
        queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.history() }),
        queryClient.invalidateQueries({ queryKey: productKeys.all }),
        queryClient.invalidateQueries({ queryKey: inventoryKeys.all }),
        queryClient.invalidateQueries({ queryKey: supplierKeys.all }),
        queryClient.invalidateQueries({ queryKey: reportKeys.all }),
        // A payment made on receiving comes out of a money account.
        queryClient.invalidateQueries({ queryKey: moneyAccountKeys.all }),
      ]),
  });
}
