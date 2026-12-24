import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { customerKeys } from '@/features/customers/use-customers';
import { inventoryKeys } from '@/features/inventory/use-inventory';
import { loadWithCopy, saveCopy } from '@/features/offline/offline-store';
import { productKeys } from '@/features/products/use-products';
import { reportKeys } from '@/features/reports/use-reports';
import { saleKeys } from '@/features/sales/use-sales';
import { isServerReachable } from '@/lib/api-client';
import { productService } from '@/services/product.service';
import { saleService } from '@/services/sale.service';

const CATALOG_STALE_TIME = 2 * 60 * 1000;
/** Offline, the till asks the server for the catalog this often, so it sees when the server is back. */
const OFFLINE_RETRY_INTERVAL = 30 * 1000;

/** Errors that mean the cached catalog no longer matches the server. */
const CATALOG_OUTDATED_CODES = new Set([
  'PRICE_CHANGED',
  'INSUFFICIENT_STOCK',
  'PRODUCT_UNAVAILABLE',
  'UNIT_NOT_FOUND',
]);

// Costs stay off the device: the saved copy opens the till offline for whoever signs in next.
const withoutCost = (products) => products.map(({ avgCost: _avgCost, ...product }) => product);

/** Under `products`, so product and stock changes refresh the till too. */
const catalogKey = [...productKeys.all, 'catalog'];

// A product added between the two requests has no stock row yet.
const NO_STOCK = Object.freeze({ shopQuantity: 0, heldOnline: 0, hasExpiredStock: false });

/**
 * The till products with their shop stock. The details (megabytes for thousands of products)
 * and the stock come apart: a sale changes only the stock, so the browser keeps its copy of the
 * details (the server answers 304) and only the small stock list travels again.
 */
async function fetchCatalog({ signal }) {
  const [details, { stock }] = await Promise.all([
    productService.catalogDetails({ signal }),
    productService.catalogStock({ signal }),
  ]);
  const stockById = new Map(stock.map(({ productId, ...row }) => [productId, row]));
  return details.products.map((product) => ({
    ...product,
    ...(stockById.get(product.id) ?? NO_STOCK),
  }));
}

// Data is `{ value: products, savedAt, offline }`: offline, the copy downloaded at `savedAt`.
const catalogQuery = {
  queryKey: catalogKey,
  queryFn: ({ signal }) => loadWithCopy('catalog', () => fetchCatalog({ signal }), withoutCost),
  // The saved copy is stale at once, so the till takes the server's prices as soon as it can.
  staleTime: (query) => (query.state.data?.offline ? 0 : CATALOG_STALE_TIME),
  refetchInterval: (query) =>
    query.state.data?.offline || !isServerReachable() ? OFFLINE_RETRY_INTERVAL : false,
  // Offline too: the query falls back to the saved copy.
  networkMode: 'always',
};

const selectProducts = (data) => data.value;
const selectSavedAt = (data) => data.savedAt;

/** Active products for the till: search and barcode lookups run on this cache. */
export function usePosCatalog() {
  return useQuery({ ...catalogQuery, select: selectProducts });
}

/** When the till's catalog was downloaded; offline, its prices are from then. */
export function useCatalogSavedAt() {
  return useQuery({ ...catalogQuery, select: selectSavedAt }).data ?? null;
}

/** Sets each product's shop quantity to `quantityOf(product)`, in the cache and the saved copy. */
function setShopQuantities(queryClient, quantityOf) {
  const data = queryClient.setQueryData(
    catalogKey,
    (current) =>
      current && {
        ...current,
        value: current.value.map((product) => {
          const shopQuantity = quantityOf(product);
          return shopQuantity === product.shopQuantity ? product : { ...product, shopQuantity };
        }),
      },
  );
  if (data) {
    saveCopy('catalog', data.value, data.savedAt, withoutCost);
  }
}

/** Moves the till's shop quantities by `changes` (product id → base units), as an offline bill does. */
export function useChangeShopStock() {
  const queryClient = useQueryClient();
  return useCallback(
    (changes) =>
      setShopQuantities(
        queryClient,
        (product) => product.shopQuantity + (changes.get(product.id) ?? 0),
      ),
    [queryClient],
  );
}

/** Sends the cart. On success the catalog takes the new shop quantities from the response. */
export function useCompleteSale() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saleService.create,
    onSuccess: ({ stock }) => {
      const shopQuantities = new Map(stock.map((row) => [row.productId, row.shopQuantity]));
      setShopQuantities(
        queryClient,
        (product) => shopQuantities.get(product.id) ?? product.shopQuantity,
      );
      // Not returned: the sale is done, so the till does not wait for these to reload.
      for (const queryKey of [saleKeys.all, reportKeys.all, inventoryKeys.all, customerKeys.all]) {
        queryClient.invalidateQueries({ queryKey });
      }
    },
    onError: (error) => {
      if (CATALOG_OUTDATED_CODES.has(error.code)) {
        return queryClient.invalidateQueries({ queryKey: catalogKey });
      }
      return undefined;
    },
  });
}
