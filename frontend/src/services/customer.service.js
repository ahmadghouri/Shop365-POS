import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

const customerPath = (customerId) => `/customers/${encodeURIComponent(customerId)}`;

/** Customers and their khata. Everyone reads; sellers add and take payments; `customers` edits. */
export const customerService = {
  list: ({ page, limit, search, status, hasBalance } = {}, { signal } = {}) =>
    apiRequest(`/customers${toQueryString({ page, limit, search, status, hasBalance })}`, {
      signal,
    }),

  get: (customerId, { signal } = {}) => apiRequest(customerPath(customerId), { signal }),

  create: ({ name, phone, address, notes, creditLimit }) =>
    apiRequest('/customers', {
      method: 'POST',
      body: { name, phone, address, notes, creditLimit },
    }),

  /** `changes` is any of `{ name, phone, address, notes, creditLimit, isActive }`. */
  update: (customerId, changes) =>
    apiRequest(customerPath(customerId), { method: 'PATCH', body: changes }),

  getStatement: (customerId, { dateFrom, dateTo } = {}, { signal } = {}) =>
    apiRequest(`${customerPath(customerId)}/statement${toQueryString({ dateFrom, dateTo })}`, {
      signal,
    }),

  listPayments: (customerId, { page, limit } = {}, { signal } = {}) =>
    apiRequest(`${customerPath(customerId)}/payments${toQueryString({ page, limit })}`, {
      signal,
    }),

  /** `clientRequestId` makes a retried request return the same payment. */
  createPayment: (customerId, { clientRequestId, amount, note }) =>
    apiRequest(`${customerPath(customerId)}/payments`, {
      method: 'POST',
      body: { clientRequestId, amount, note },
    }),

  voidPayment: (customerId, paymentId, reason) =>
    apiRequest(`${customerPath(customerId)}/payments/${encodeURIComponent(paymentId)}/void`, {
      method: 'POST',
      body: { reason },
    }),
};
