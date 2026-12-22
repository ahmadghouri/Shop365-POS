import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { onlineLinkService } from '@/services/online-link.service';
import { onlineStoreKey } from './use-online-store';

export const onlineLinksKeys = {
  shop365Products: ['online-links', 'shop365-products'],
  product: (productId) => ['online-links', 'product', productId],
  catalog: (productId) => ['online-links', 'catalog', productId],
};

/** Whether a product is created and kept up to date on Shop365. Checks again until it is sent. */
export function useProductCatalog(productId) {
  return useQuery({
    queryKey: onlineLinksKeys.catalog(productId),
    queryFn: ({ signal }) => onlineLinkService.getProductCatalog(productId, { signal }),
    select: (data) => data.catalog,
    refetchInterval: (query) => {
      const catalog = query.state.data?.catalog;
      return catalog?.enabled && !catalog.sentAt && !catalog.syncError ? 5000 : false;
    },
  });
}

/** Ticks or unticks products for Shop365; their status and links are asked for again. */
export function useSetCatalog() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: onlineLinkService.setCatalog,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['online-links'] }),
  });
}

/**
 * The shop's Shop365 products and sizes, to link to. Asked again every time the window opens:
 * the catalog sync makes new Shop365 products in the background.
 */
export function useShop365Products() {
  return useQuery({
    queryKey: onlineLinksKeys.shop365Products,
    queryFn: ({ signal }) => onlineLinkService.listShop365Products({ signal }),
    select: (data) => data.products,
    refetchOnMount: 'always',
    retry: false,
  });
}

/** One product's Shop365 links, with the quantity each one sends. */
export function useProductLinks(productId) {
  return useQuery({
    queryKey: onlineLinksKeys.product(productId),
    queryFn: ({ signal }) => onlineLinkService.listProductLinks(productId, { signal }),
    select: (data) => data.links,
  });
}

/** Saving or removing answers with the product's links; Shop365's own list changed too. */
function useLinksMutation(mutationFn, productId) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (data) => {
      queryClient.setQueryData(onlineLinksKeys.product(productId), data);
      queryClient.invalidateQueries({ queryKey: onlineLinksKeys.shop365Products });
    },
  });
}

export const useSaveProductLink = (productId) =>
  useLinksMutation((body) => onlineLinkService.saveProductLink({ productId, ...body }), productId);

export const useRemoveProductLink = (productId) =>
  useLinksMutation(onlineLinkService.removeLink, productId);

/** Sends the stock of every linked item now; the connection shows the result. */
export function usePushOnlineStock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: onlineLinkService.pushStock,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: onlineStoreKey }),
  });
}
