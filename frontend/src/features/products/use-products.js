import {
  keepPreviousData,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { reportKeys } from '@/features/reports/use-reports';
import { productService } from '@/services/product.service';

/** Every product query (lists, the POS catalog) sits under `products`. */
export const productKeys = {
  all: ['products'],
  list: (params) => ['products', 'list', params],
  detail: (productId) => ['products', 'detail', productId],
  packs: (productId, range) => ['products', 'packs', productId, range],
};

/** One page of products with stock. The previous page stays visible while the next one loads. */
export function useProducts(params) {
  return useQuery({
    queryKey: productKeys.list(params),
    queryFn: ({ signal }) => productService.list(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

/**
 * Each product's average cost per price unit by id, for users who may see costs (`enabled`).
 * A product still loading, or with its cost hidden, is not in the map.
 */
export function useProductCosts(productIds, { enabled = true } = {}) {
  return useQueries({
    queries: productIds.map((productId) => ({
      queryKey: productKeys.detail(productId),
      queryFn: ({ signal }) => productService.get(productId, { signal }),
      enabled,
    })),
    combine: (results) =>
      new Map(
        results.flatMap(({ data }) =>
          Number.isInteger(data?.product.avgCost) ? [[data.product.id, data.product.avgCost]] : [],
        ),
      ),
  });
}

/** Bought, sold, returned and left per pack of one product in `{ dateFrom, dateTo }`. */
export function useProductPacks(productId, range) {
  return useQuery({
    queryKey: productKeys.packs(productId, range),
    queryFn: ({ signal }) => productService.packs(productId, range, { signal }),
    placeholderData: keepPreviousData,
  });
}

function useProductMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: productKeys.all }),
  });
}

export function useCreateProduct() {
  return useProductMutation(productService.create);
}

export function useUpdateProduct() {
  return useProductMutation(({ productId, ...changes }) => productService.update(productId, changes));
}

export function useDeleteProduct() {
  return useProductMutation(productService.remove);
}

/**
 * Changes many prices in one request. Product lists, the till's catalog and the product reports
 * refetch; on PRICES_CHANGED the catalog does, since its prices are out of date.
 */
export function useChangePrices() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: productService.changePrices,
    onSuccess: () =>
      Promise.all(
        [productKeys.all, [...reportKeys.all, 'products']].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
    onError: (error) =>
      error.code === 'PRICES_CHANGED'
        ? queryClient.invalidateQueries({ queryKey: productKeys.all })
        : undefined,
  });
}

/** Reserves a new barcode; nothing is cached until the product is saved. */
export function useGenerateBarcode() {
  return useMutation({
    mutationFn: () => productService.generateBarcode().then((data) => data.barcode),
  });
}
