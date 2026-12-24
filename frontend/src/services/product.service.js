import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

/** Products with their units and stock. Everything except `catalog` needs manager+. */
export const productService = {
  list: ({ page, limit, search, categoryId, unitType, status, lowStock } = {}, { signal } = {}) =>
    apiRequest(
      `/products${toQueryString({ page, limit, search, categoryId, unitType, status, lowStock })}`,
      { signal },
    ),

  /** One product with stock; `avgCost` only for users who may see costs (`reports`). */
  get: (productId, { signal } = {}) =>
    apiRequest(`/products/${encodeURIComponent(productId)}`, { signal }),

  create: (product) => apiRequest('/products', { method: 'POST', body: product }),

  /** `changes` takes the create fields except `unitType`; `units` replaces the whole list. */
  update: (productId, changes) =>
    apiRequest(`/products/${encodeURIComponent(productId)}`, { method: 'PATCH', body: changes }),

  /** Deletes a product that was never stocked, sold, ordered or counted (else PRODUCT_IN_USE). */
  remove: (productId) =>
    apiRequest(`/products/${encodeURIComponent(productId)}`, { method: 'DELETE' }),

  /** Active products for the POS (all roles, no cost fields). */
  catalog: ({ signal } = {}) => apiRequest('/products/catalog', { signal }),

  /** The POS products without their shop stock; unchanged (304) until a product changes. */
  catalogDetails: ({ signal } = {}) => apiRequest('/products/catalog/details', { signal }),

  /** `{ stock: [{ productId, shopQuantity, heldOnline, hasExpiredStock }] }` of the POS products. */
  catalogStock: ({ signal } = {}) => apiRequest('/products/catalog/stock', { signal }),

  /**
   * Changes many prices at once: `{ clientRequestId, items: [{ productId, unitId, price,
   * expectedPrice }] }`. A null `unitId` is the product's own sale price. 409 PRICES_CHANGED
   * when a price is no longer `expectedPrice`.
   */
  changePrices: (body) => apiRequest('/products/price-changes', { method: 'POST', body }),

  /** A fresh, unused in-store EAN-13 barcode. */
  generateBarcode: () => apiRequest('/products/barcodes', { method: 'POST' }),

  /** `{ packs, shopQuantity, warehouseQuantity }`: bought, sold and returned per pack. */
  packs: (productId, { dateFrom, dateTo }, { signal } = {}) =>
    apiRequest(
      `/products/${encodeURIComponent(productId)}/packs${toQueryString({ dateFrom, dateTo })}`,
      { signal },
    ),
};
