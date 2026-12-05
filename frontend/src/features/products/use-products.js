import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { productService } from '@/services/product.service';

/** Every product query (lists, the POS catalog) sits under `products`. */
export const productKeys = {
  all: ['products'],
  list: (params) => ['products', 'list', params],
};

/** One page of products with stock. The previous page stays visible while the next one loads. */
export function useProducts(params) {
  return useQuery({
    queryKey: productKeys.list(params),
    queryFn: ({ signal }) => productService.list(params, { signal }),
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

/** Reserves a new barcode; nothing is cached until the product is saved. */
export function useGenerateBarcode() {
  return useMutation({
    mutationFn: () => productService.generateBarcode().then((data) => data.barcode),
  });
}
