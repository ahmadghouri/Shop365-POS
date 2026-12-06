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

/** Finds the sale with this exact invoice number among the user's sales, or null. */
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
        .then(({ sales }) => sales.find((sale) => sale.invoiceNo === invoiceNo) ?? null);
    },
    [queryClient],
  );
}

export function useSale(saleId) {
  return useQuery({
    queryKey: saleKeys.detail(saleId),
    queryFn: ({ signal }) => saleService.get(saleId, { signal }).then((data) => data.sale),
    enabled: Boolean(saleId),
  });
}

/** Void and returns change the sale, shop stock (catalog, product lists, ledger) and the reports. */
function useSaleChange(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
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
