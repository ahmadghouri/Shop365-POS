import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

const supplierPath = (supplierId) => `/suppliers/${encodeURIComponent(supplierId)}`;

/** Suppliers, their statement and payments. The backend allows these calls for manager+ only. */
export const supplierService = {
  /** `balance`: 'unpaid', 'advance' or 'paid_up'. */
  list: ({ page, limit, search, status, balance } = {}, { signal } = {}) =>
    apiRequest(`/suppliers${toQueryString({ page, limit, search, status, balance })}`, {
      signal,
    }),

  get: (supplierId, { signal } = {}) => apiRequest(supplierPath(supplierId), { signal }),

  /** `bankAccounts` is `[{ bankName, accountTitle, accountNumber }]`, at most 5. */
  create: ({ name, phone, address, notes, bankAccounts, openingBalance }) =>
    apiRequest('/suppliers', {
      method: 'POST',
      body: { name, phone, address, notes, bankAccounts, openingBalance },
    }),

  /** `changes` is any of `{ name, phone, address, notes, bankAccounts, isActive }`. */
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

  /** Every supplier's payments, filtered by supplier, account and days (YYYY-MM-DD). */
  listAllPayments: ({ supplierId, accountId, dateFrom, dateTo, page } = {}, { signal } = {}) =>
    apiRequest(
      `/supplier-payments${toQueryString({ supplierId, accountId, dateFrom, dateTo, page })}`,
      { signal },
    ),

  /** `clientRequestId` makes a retried request return the same payment. */
  createPayment: (
    supplierId,
    {
      clientRequestId,
      accountId,
      amount,
      paidAt,
      paidTo,
      reference,
      purchaseOrderId,
      note,
      attachmentIds,
    },
  ) =>
    apiRequest(`${supplierPath(supplierId)}/payments`, {
      method: 'POST',
      body: {
        clientRequestId,
        accountId,
        amount,
        paidAt,
        paidTo,
        reference,
        purchaseOrderId,
        note,
        attachmentIds,
      },
    }),

  voidPayment: (supplierId, paymentId, reason) =>
    apiRequest(`${supplierPath(supplierId)}/payments/${encodeURIComponent(paymentId)}/void`, {
      method: 'POST',
      body: { reason },
    }),

  listReturns: (supplierId, { page, limit } = {}, { signal } = {}) =>
    apiRequest(`${supplierPath(supplierId)}/returns${toQueryString({ page, limit })}`, { signal }),

  /** Items `[{ productId, quantity, unitCost? }]`; a missing cost uses the last cost from this supplier. */
  createReturn: (supplierId, { clientRequestId, location, items, reason }) =>
    apiRequest(`${supplierPath(supplierId)}/returns`, {
      method: 'POST',
      body: { clientRequestId, location, items, reason },
    }),
};
