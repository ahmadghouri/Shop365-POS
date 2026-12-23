import { useCallback } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { customerKeys } from '@/features/customers/use-customers';
import { inventoryKeys } from '@/features/inventory/use-inventory';
import { productKeys } from '@/features/products/use-products';
import { reportKeys } from '@/features/reports/use-reports';
import { saleService } from '@/services/sale.service';

export const saleKeys = {
  all: ['sales'],
  list: (params) => ['sales', 'list', params],
  detail: (saleId) => ['sales', 'detail', saleId],
};

/** One page of sales. The previous page stays visible while the next one loads. */
export function useSales(params) {
  return useQuery({
    queryKey: saleKeys.list(params),
    queryFn: ({ signal }) => saleService.list(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

/** Finds the sale with this exact invoice (or offline slip) number among the user's sales, or null. */
export function useFindSaleByInvoice() {
  const queryClient = useQueryClient();
  return useCallback(
    (invoiceNo) => {
      const params = { page: 1, search: invoiceNo };
      return queryClient
        .fetchQuery({
          queryKey: saleKeys.list(params),
          queryFn: ({ signal }) => saleService.list(params, { signal }),
        })
        .then(
          ({ sales }) =>
            sales.find((sale) => sale.invoiceNo === invoiceNo || sale.offlineNo === invoiceNo) ??
            null,
        );
    },
    [queryClient],
  );
}

const saleQuery = (saleId) => ({
  queryKey: saleKeys.detail(saleId),
  queryFn: ({ signal }) => saleService.get(saleId, { signal }).then((data) => data.sale),
});

export function useSale(saleId) {
  return useQuery({ ...saleQuery(saleId), enabled: Boolean(saleId) });
}

/** Loads the user's newest till sale (null if none), fresh from the server, for Ctrl+P. */
export function useFetchLastSale() {
  const queryClient = useQueryClient();
  return useCallback(
    async (cashierId) => {
      const params = { page: 1, limit: 1, cashierId, channel: 'till' };
      const { sales } = await queryClient.fetchQuery({
        queryKey: saleKeys.list(params),
        queryFn: ({ signal }) => saleService.list(params, { signal }),
      });
      return sales[0] ? queryClient.fetchQuery(saleQuery(sales[0].id)) : null;
    },
    [queryClient],
  );
}

/** Loads one sale outside render (after a receipt scan), through the same cache. */
export function useFetchSale() {
  const queryClient = useQueryClient();
  return useCallback((saleId) => queryClient.fetchQuery(saleQuery(saleId)), [queryClient]);
}

/** Void and returns change the sale, shop stock (catalog, product lists, ledger) and the reports. */
function useSaleChange(mutationFn, { onError } = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onError,
    onSuccess: () =>
      Promise.all(
        [
          saleKeys.all,
          reportKeys.all,
          productKeys.all,
          inventoryKeys.all,
          customerKeys.all,
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ),
  });
}

export function useVoidSale() {
  return useSaleChange(({ saleId, reason }) => saleService.void(saleId, reason));
}

export function useCreateSaleReturn() {
  return useSaleChange(({ saleId, ...body }) => saleService.createReturn(saleId, body));
}

/** A return without a receipt is priced from the till catalog, so a failure refetches it. */
export function useCreateReturnWithoutReceipt() {
  const queryClient = useQueryClient();
  return useSaleChange(saleService.createReturnWithoutReceipt, {
    onError: () => queryClient.invalidateQueries({ queryKey: productKeys.all }),
  });
}
