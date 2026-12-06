import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { customerKeys } from '@/features/customers/use-customers';
import { inventoryKeys } from '@/features/inventory/use-inventory';
import { productKeys } from '@/features/products/use-products';
import { reportKeys } from '@/features/reports/use-reports';
import { saleKeys } from '@/features/sales/use-sales';
import { productService } from '@/services/product.service';
import { saleService } from '@/services/sale.service';

const CATALOG_STALE_TIME = 2 * 60 * 1000;

/** Errors that mean the cached catalog no longer matches the server. */
const CATALOG_OUTDATED_CODES = new Set([
  'PRICE_CHANGED',
  'INSUFFICIENT_STOCK',
  'PRODUCT_UNAVAILABLE',
  'UNIT_NOT_FOUND',
]);

/** Under `products`, so product and stock changes refresh the till too. */
const catalogKey = [...productKeys.all, 'catalog'];

/** Active products for the till: search and barcode lookups run on this cache. */
export function usePosCatalog() {
  return useQuery({
    queryKey: catalogKey,
    queryFn: ({ signal }) => productService.catalog({ signal }).then((data) => data.products),
    staleTime: CATALOG_STALE_TIME,
  });
}

/** Sends the cart. On success the catalog takes the new shop quantities from the response. */
export function useCompleteSale() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saleService.create,
    onSuccess: ({ stock }) => {
      const shopQuantities = new Map(stock.map((row) => [row.productId, row.shopQuantity]));
      queryClient.setQueryData(catalogKey, (products) =>
        products?.map((product) =>
          shopQuantities.has(product.id)
            ? { ...product, shopQuantity: shopQuantities.get(product.id) }
            : product,
        ),
      );
      return Promise.all(
        [saleKeys.all, reportKeys.all, inventoryKeys.all, customerKeys.all].map(
          (queryKey) => queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
    onError: (error) => {
      if (CATALOG_OUTDATED_CODES.has(error.code)) {
        return queryClient.invalidateQueries({ queryKey: catalogKey });
      }
      return undefined;
    },
  });
}
