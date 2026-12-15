import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

const orderPath = (purchaseOrderId) => `/purchase-orders/${encodeURIComponent(purchaseOrderId)}`;

/** Purchase orders and their status changes. The backend allows these calls for manager+ only. */
export const purchaseOrderService = {
  list: ({ page, limit, status, supplierId, search } = {}, { signal } = {}) =>
    apiRequest(
      `/purchase-orders${toQueryString({ page, limit, status, supplierId, search })}`,
      { signal },
    ),

  get: (purchaseOrderId, { signal } = {}) => apiRequest(orderPath(purchaseOrderId), { signal }),

  /** Drafts made when stock ran low: `{ salesDays, extraPercent, purchaseOrders, lowProducts }`. */
  listAuto: ({ signal } = {}) => apiRequest('/purchase-orders/auto', { signal }),

  /** Drafts every low product that is on no order yet: `{ drafted }`. */
  draftLowStock: () => apiRequest('/purchase-orders/auto/check', { method: 'POST' }),

  /** Sets the percent new drafts add on top of the sales: `{ settings }`. */
  updateExtraPercent: (extraPercent) =>
    apiRequest('/purchase-orders/auto/extra-percent', { method: 'PUT', body: { extraPercent } }),

  /** Past purchases of one product as billed, newest first. */
  purchaseHistory: ({ productId, page, limit }, { signal } = {}) =>
    apiRequest(`/purchase-orders/purchase-history${toQueryString({ productId, page, limit })}`, {
      signal,
    }),

  /** `{ lastPurchases: { [productId]: purchase } }`; never-bought products are left out. */
  lastPurchases: (productIds, { signal } = {}) =>
    apiRequest(`/purchase-orders/last-purchases${toQueryString({ productIds: productIds.join(',') })}`, {
      signal,
    }),

  /**
   * `items` is `[{ productId, unitId?, quantity, unitCost }]` (`unitId` for a pack line),
   * `taxes` is `[{ name, type, value }]`, `discount` is `{ type, value }` or null; the order
   * starts as a draft.
   */
  create: ({ supplierId, items, taxes, discount, expectedDate, notes }) =>
    apiRequest('/purchase-orders', {
      method: 'POST',
      body: { supplierId, items, taxes, discount, expectedDate, notes },
    }),

  /** Drafts only. `changes` takes the same fields as `create`. */
  update: (purchaseOrderId, changes) =>
    apiRequest(orderPath(purchaseOrderId), { method: 'PATCH', body: changes }),

  order: (purchaseOrderId) => apiRequest(`${orderPath(purchaseOrderId)}/order`, { method: 'POST' }),

  cancel: (purchaseOrderId) =>
    apiRequest(`${orderPath(purchaseOrderId)}/cancel`, { method: 'POST' }),

  /**
   * Lines left out of `items` are received as ordered; `taxes` is `[{ name, type, value }]` and
   * `discount` is `{ type, value }` or null.
   * A `paidAmount` above 0 comes out of `accountId`, with `paidTo`, `reference` and photos.
   */
  receive: (
    purchaseOrderId,
    {
      items,
      supplierInvoiceNo,
      paidAmount,
      accountId,
      paidTo,
      reference,
      attachmentIds,
      taxes,
      discount,
    } = {},
  ) =>
    apiRequest(`${orderPath(purchaseOrderId)}/receive`, {
      method: 'POST',
      body: {
        items,
        supplierInvoiceNo,
        paidAmount,
        accountId,
        paidTo,
        reference,
        attachmentIds,
        taxes,
        discount,
      },
    }),
};
