import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { inventoryService } from '@/services/inventory.service';
import { productKeys } from '@/features/products/use-products';

/** Movements, batches and transfers. Product stock lives under `productKeys`. */
export const inventoryKeys = {
  all: ['inventory'],
  movements: (params) => ['inventory', 'movements', params],
  batches: (params) => ['inventory', 'batches', params],
  transfers: (params) => ['inventory', 'transfers', params],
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
