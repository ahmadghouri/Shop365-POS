import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { inventoryService } from '@/services/inventory.service';
import { productKeys } from '@/features/products/use-products';

/** Movements, batches, transfers, counts and conversions. Product stock lives under `productKeys`. */
export const inventoryKeys = {
  all: ['inventory'],
  movements: (params) => ['inventory', 'movements', params],
  batches: (params) => ['inventory', 'batches', params],
  transfers: (params) => ['inventory', 'transfers', params],
  counts: (params) => ['inventory', 'counts', 'list', params],
  count: (countId) => ['inventory', 'counts', 'detail', countId],
  conversions: (params) => ['inventory', 'conversions', params],
};

export function useMovements(params) {
  return useQuery({
    queryKey: inventoryKeys.movements(params),
    queryFn: ({ signal }) => inventoryService.listMovements(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useBatches(params) {
  return useQuery({
    queryKey: inventoryKeys.batches(params),
    queryFn: ({ signal }) => inventoryService.listBatches(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useTransfers(params) {
  return useQuery({
    queryKey: inventoryKeys.transfers(params),
    queryFn: ({ signal }) => inventoryService.listTransfers(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

/** A stock change moves product stock (lists, catalog) and the ledger, batches and transfers. */
function useStockMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: productKeys.all }),
        queryClient.invalidateQueries({ queryKey: inventoryKeys.all }),
      ]),
  });
}

export function useAdjustStock() {
  return useStockMutation(inventoryService.adjust);
}

export function useCreateTransfer() {
  return useStockMutation(inventoryService.createTransfer);
}

export function useStockCounts(params) {
  return useQuery({
    queryKey: inventoryKeys.counts(params),
    queryFn: ({ signal }) => inventoryService.listCounts(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useStockCount(countId) {
  return useQuery({
    queryKey: inventoryKeys.count(countId),
    queryFn: ({ signal }) => inventoryService.getCount(countId, { signal }).then((data) => data.count),
  });
}

export function useCreateStockCount() {
  return useStockMutation(inventoryService.createCount);
}

/** The saved count is authoritative, so it replaces the cached one without a refetch. */
export function useSaveCountLines(countId) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (items) => inventoryService.saveCountLines(countId, items),
    onSuccess: ({ count }) => queryClient.setQueryData(inventoryKeys.count(countId), count),
  });
}

export function useCompleteStockCount() {
  return useStockMutation(inventoryService.completeCount);
}

export function useCancelStockCount() {
  return useStockMutation(inventoryService.cancelCount);
}

export function useConversions(params) {
  return useQuery({
    queryKey: inventoryKeys.conversions(params),
    queryFn: ({ signal }) => inventoryService.listConversions(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useConvertStock() {
  return useStockMutation(inventoryService.createConversion);
}
