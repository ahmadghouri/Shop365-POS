import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { inventoryService } from '@/services/inventory.service';
import { moneyAccountKeys } from '@/features/money-accounts/use-money-accounts';
import { productKeys } from '@/features/products/use-products';
import { reportKeys } from '@/features/reports/use-reports';

/**
 * Movements, batches, transfers, counts, conversions and processing. Product stock lives under
 * `productKeys`.
 */
export const inventoryKeys = {
  all: ['inventory'],
  movements: (params) => ['inventory', 'movements', params],
  batches: (params) => ['inventory', 'batches', params],
  transfers: (params) => ['inventory', 'transfers', params],
  counts: (params) => ['inventory', 'counts', 'list', params],
  count: (countId) => ['inventory', 'counts', 'detail', countId],
  conversions: (params) => ['inventory', 'conversions', params],
  processing: (params) => ['inventory', 'processing', params],
  processingOrder: (processingId) => ['inventory', 'processing-order', processingId],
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

/**
 * A stock change moves product stock (lists, catalog) and the ledger, batches and transfers;
 * `alsoChanges` lists any other query keys it moves.
 */
function useStockMutation(mutationFn, alsoChanges = []) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all(
        [productKeys.all, inventoryKeys.all, ...alsoChanges].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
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

export function useProcessingOrders(params) {
  return useQuery({
    queryKey: inventoryKeys.processing(params),
    queryFn: ({ signal }) => inventoryService.listProcessing(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useProcessingOrder(processingId) {
  return useQuery({
    queryKey: inventoryKeys.processingOrder(processingId),
    queryFn: ({ signal }) =>
      inventoryService
        .getProcessing(processingId, { signal })
        .then((data) => data.processingOrder),
  });
}

export function useCreateProcessing() {
  return useStockMutation(inventoryService.createProcessing);
}

/** Receiving also sets the output's cost and maybe its price, and may pay the mill from an account. */
export function useReceiveProcessing() {
  return useStockMutation(
    ({ processingId, ...receipt }) => inventoryService.receiveProcessing(processingId, receipt),
    [reportKeys.all, moneyAccountKeys.all],
  );
}

export function useCancelProcessing() {
  return useStockMutation(inventoryService.cancelProcessing);
}
