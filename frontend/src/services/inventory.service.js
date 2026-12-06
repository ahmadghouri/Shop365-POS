import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

/** Stock ledger, adjustments, transfers and expiry batches (manager+). */
export const inventoryService = {
  listMovements: (
    { page, limit, productId, location, type, dateFrom, dateTo } = {},
    { signal } = {},
  ) =>
    apiRequest(
      `/inventory/movements${toQueryString({ page, limit, productId, location, type, dateFrom, dateTo })}`,
      { signal },
    ),

  adjust: (adjustment) =>
    apiRequest('/inventory/adjustments', { method: 'POST', body: adjustment }),

  listBatches: ({ page, limit, status, days, location } = {}, { signal } = {}) =>
    apiRequest(`/inventory/batches${toQueryString({ page, limit, status, days, location })}`, {
      signal,
    }),

  listTransfers: ({ page, limit, from, dateFrom, dateTo } = {}, { signal } = {}) =>
    apiRequest(`/inventory/transfers${toQueryString({ page, limit, from, dateFrom, dateTo })}`, {
      signal,
    }),

  createTransfer: (transfer) =>
    apiRequest('/inventory/transfers', { method: 'POST', body: transfer }),

  listCounts: ({ page, limit, status, location } = {}, { signal } = {}) =>
    apiRequest(`/inventory/counts${toQueryString({ page, limit, status, location })}`, { signal }),

  getCount: (countId, { signal } = {}) =>
    apiRequest(`/inventory/counts/${encodeURIComponent(countId)}`, { signal }),

  /** `{ clientRequestId, location, categoryId?, note? }` starts an open count. */
  createCount: (count) => apiRequest('/inventory/counts', { method: 'POST', body: count }),

  /** `items`: `[{ productId, countedQuantity }]`; null clears a line. */
  saveCountLines: (countId, items) =>
    apiRequest(`/inventory/counts/${encodeURIComponent(countId)}/lines`, {
      method: 'PATCH',
      body: { items },
    }),

  completeCount: (countId) =>
    apiRequest(`/inventory/counts/${encodeURIComponent(countId)}/complete`, { method: 'POST' }),

  cancelCount: (countId) =>
    apiRequest(`/inventory/counts/${encodeURIComponent(countId)}/cancel`, { method: 'POST' }),

  listConversions: ({ page, limit, productId } = {}, { signal } = {}) =>
    apiRequest(`/inventory/conversions${toQueryString({ page, limit, productId })}`, { signal }),

  /** `{ clientRequestId, location, from: { productId, quantity }, to: { ... }, note? }`. */
  createConversion: (conversion) =>
    apiRequest('/inventory/conversions', { method: 'POST', body: conversion }),
};
