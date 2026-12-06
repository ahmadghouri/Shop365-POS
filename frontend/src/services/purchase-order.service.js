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

  /**
   * `items` is `[{ productId, quantity, unitCost }]`, `taxes` is `[{ name, type, value }]`;
   * the order starts as a draft.
   */
  create: ({ supplierId, items, taxes, expectedDate, notes }) =>
    apiRequest('/purchase-orders', {
      method: 'POST',
      body: { supplierId, items, taxes, expectedDate, notes },
    }),

  /** Drafts only. `changes` takes the same fields as `create`. */
  update: (purchaseOrderId, changes) =>
    apiRequest(orderPath(purchaseOrderId), { method: 'PATCH', body: changes }),

  order: (purchaseOrderId) => apiRequest(`${orderPath(purchaseOrderId)}/order`, { method: 'POST' }),

  cancel: (purchaseOrderId) =>
    apiRequest(`${orderPath(purchaseOrderId)}/cancel`, { method: 'POST' }),

  /** Lines left out of `items` are received as ordered; `taxes` is `[{ name, type, value }]`. */
  receive: (purchaseOrderId, { items, supplierInvoiceNo, paidAmount, taxes } = {}) =>
    apiRequest(`${orderPath(purchaseOrderId)}/receive`, {
      method: 'POST',
      body: { items, supplierInvoiceNo, paidAmount, taxes },
    }),
};
