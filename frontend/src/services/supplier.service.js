import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

const supplierPath = (supplierId) => `/suppliers/${encodeURIComponent(supplierId)}`;

/** Suppliers, their statement and payments. The backend allows these calls for manager+ only. */
export const supplierService = {
  list: ({ page, limit, search, status, hasBalance } = {}, { signal } = {}) =>
    apiRequest(`/suppliers${toQueryString({ page, limit, search, status, hasBalance })}`, {
      signal,
    }),

  get: (supplierId, { signal } = {}) => apiRequest(supplierPath(supplierId), { signal }),

  create: ({ name, phone, address, notes, openingBalance }) =>
    apiRequest('/suppliers', {
      method: 'POST',
      body: { name, phone, address, notes, openingBalance },
    }),

  /** `changes` is any of `{ name, phone, address, notes, isActive }`. */
  update: (supplierId, changes) =>
    apiRequest(supplierPath(supplierId), { method: 'PATCH', body: changes }),

  getStatement: (supplierId, { dateFrom, dateTo } = {}, { signal } = {}) =>
    apiRequest(`${supplierPath(supplierId)}/statement${toQueryString({ dateFrom, dateTo })}`, {
      signal,
    }),

  listPayments: (supplierId, { page, limit } = {}, { signal } = {}) =>
    apiRequest(`${supplierPath(supplierId)}/payments${toQueryString({ page, limit })}`, {
      signal,
    }),

  /** `clientRequestId` makes a retried request return the same payment. */
  createPayment: (supplierId, { clientRequestId, amount, paidAt, note }) =>
    apiRequest(`${supplierPath(supplierId)}/payments`, {
      method: 'POST',
      body: { clientRequestId, amount, paidAt, note },
    }),

  voidPayment: (supplierId, paymentId, reason) =>
    apiRequest(`${supplierPath(supplierId)}/payments/${encodeURIComponent(paymentId)}/void`, {
      method: 'POST',
      body: { reason },
    }),
};
