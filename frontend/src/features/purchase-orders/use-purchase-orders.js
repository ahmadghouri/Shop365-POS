import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { purchaseOrderService } from '@/services/purchase-order.service';
import { inventoryKeys } from '@/features/inventory/use-inventory';
import { productKeys } from '@/features/products/use-products';
import { reportKeys } from '@/features/reports/use-reports';
import { supplierKeys } from '@/features/suppliers/use-suppliers';

const purchaseOrderKeys = {
  lists: () => ['purchase-orders', 'list'],
  list: (params) => ['purchase-orders', 'list', params],
  detail: (purchaseOrderId) => ['purchase-orders', 'detail', purchaseOrderId],
};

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
        queryClient.invalidateQueries({ queryKey: productKeys.all }),
        queryClient.invalidateQueries({ queryKey: inventoryKeys.all }),
        queryClient.invalidateQueries({ queryKey: supplierKeys.all }),
        queryClient.invalidateQueries({ queryKey: reportKeys.all }),
      ]),
  });
}
