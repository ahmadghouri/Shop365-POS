import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { productService } from '@/services/product.service';

/** Every product query (lists, the POS catalog) sits under `products`. */
export const productKeys = {
  all: ['products'],
  list: (params) => ['products', 'list', params],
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

/** Reserves a new barcode; nothing is cached until the product is saved. */
export function useGenerateBarcode() {
  return useMutation({
    mutationFn: () => productService.generateBarcode().then((data) => data.barcode),
  });
}
