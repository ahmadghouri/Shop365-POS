import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

const countPath = (id) => `/cash-counts/${encodeURIComponent(id)}`;

/**
 * Drawer counts. Each count closes the cashier's open period and waits until a super admin or
 * manager approves it (its money goes to the money accounts) or rejects it (the period reopens).
 */
export const cashCountService = {
  /** The cashier's open period, the count waiting for approval and their counts of today. */
  today: ({ signal } = {}) => apiRequest('/cash-counts/today', { signal }),

  /**
   * `notes` maps a note value in rupees to how many; `retained` is the cash kept in the drawer.
   * `clientRequestId` makes a retry return the same count.
   */
  create: ({ clientRequestId, notes, coins, retained, note }) =>
    apiRequest('/cash-counts', {
      method: 'POST',
      body: { clientRequestId, notes, coins, retained, note },
    }),

  /** `status` 'pending' without dates lists the counts waiting for approval of every day. */
  list: ({ page, limit, dateFrom, dateTo, status } = {}, { signal } = {}) =>
    apiRequest(`/cash-counts${toQueryString({ page, limit, dateFrom, dateTo, status })}`, {
      signal,
    }),

  approve: (id) => apiRequest(`${countPath(id)}/approve`, { method: 'POST', body: {} }),

  reject: (id, { note } = {}) =>
    apiRequest(`${countPath(id)}/reject`, { method: 'POST', body: { note } }),
};
