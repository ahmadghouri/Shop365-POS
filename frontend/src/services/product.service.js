import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

/** Products with their units and stock. Everything except `catalog` needs manager+. */
export const productService = {
  list: ({ page, limit, search, categoryId, unitType, status, lowStock } = {}, { signal } = {}) =>
    apiRequest(
      `/products${toQueryString({ page, limit, search, categoryId, unitType, status, lowStock })}`,
      { signal },
    ),

  create: (product) => apiRequest('/products', { method: 'POST', body: product }),

  /** `changes` takes the create fields except `unitType`; `units` replaces the whole list. */
  update: (productId, changes) =>
    apiRequest(`/products/${encodeURIComponent(productId)}`, { method: 'PATCH', body: changes }),

  /** Active products for the POS (all roles, no cost fields). */
  catalog: ({ signal } = {}) => apiRequest('/products/catalog', { signal }),

  /** A fresh, unused in-store EAN-13 barcode. */
  generateBarcode: () => apiRequest('/products/barcodes', { method: 'POST' }),
};
