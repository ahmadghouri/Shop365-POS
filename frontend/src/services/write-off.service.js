import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

const writeOffPath = (id) => `/write-offs/${encodeURIComponent(id)}`;

/**
 * Wastage, damage and expiry write-offs. Anyone asks; a manager or the owner approves (a manager
 * never their own) and only then does the stock go out. The owner's own is approved at once.
 */
export const writeOffService = {
  /**
   * `{ writeOffs, pagination }`, newest first; management sees all, others their own.
   * `toReview` keeps only those the signed-in user may approve or reject now.
   */
  list: ({ page, limit, status, toReview } = {}, { signal } = {}) =>
    apiRequest(`/write-offs${toQueryString({ page, limit, status, toReview })}`, { signal }),

  get: (id, { signal } = {}) => apiRequest(writeOffPath(id), { signal }),

  /**
   * `items`: `[{ productId, location, quantity, reason, batchId? }]`. `clientRequestId` makes a
   * retry return the same write-off.
   */
  create: ({ clientRequestId, items, note }) =>
    apiRequest('/write-offs', { method: 'POST', body: { clientRequestId, items, note } }),

  approve: (id) => apiRequest(`${writeOffPath(id)}/approve`, { method: 'POST', body: {} }),

  reject: (id, { note }) =>
    apiRequest(`${writeOffPath(id)}/reject`, { method: 'POST', body: { note } }),

  /** Owner only: undoes an approval and puts the stock back. */
  reverse: (id, { note }) =>
    apiRequest(`${writeOffPath(id)}/reverse`, { method: 'POST', body: { note } }),

  cancel: (id) => apiRequest(`${writeOffPath(id)}/cancel`, { method: 'POST', body: {} }),
};
