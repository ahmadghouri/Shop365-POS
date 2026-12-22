import { apiRequest } from '@/lib/api-client';

/** Products sold on Shop365. Open to the owner and to managers with the online store switch. */
export const onlineLinkService = {
  listShop365Products: ({ signal } = {}) =>
    apiRequest('/online-links/shop365-products', { signal }),

  listProductLinks: (productId, { signal } = {}) =>
    apiRequest(`/online-links/products/${productId}`, { signal }),

  saveProductLink: ({ productId, ...body }) =>
    apiRequest(`/online-links/products/${productId}`, { method: 'PUT', body }),

  removeLink: (linkId) => apiRequest(`/online-links/${linkId}`, { method: 'DELETE' }),

  pushStock: () => apiRequest('/online-links/push', { method: 'POST' }),

  getProductCatalog: (productId, { signal } = {}) =>
    apiRequest(`/online-links/catalog/products/${productId}`, { signal }),

  /** Ticks (or unticks) products to be created and kept up to date on Shop365. */
  setCatalog: ({ productIds, enabled }) =>
    apiRequest('/online-links/catalog', { method: 'PUT', body: { productIds, enabled } }),
};
