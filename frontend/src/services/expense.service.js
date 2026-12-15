import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

const expensePath = (expenseId) => `/expenses/${encodeURIComponent(expenseId)}`;

/** Money paid out and products given from stock (office, staff, bills). */
export const expenseService = {
  list: (
    { page, dateFrom, dateTo, category, accountId, status, search } = {},
    { signal } = {},
  ) =>
    apiRequest(
      `/expenses${toQueryString({ page, dateFrom, dateTo, category, accountId, status, search })}`,
      { signal },
    ),

  get: (expenseId, { signal } = {}) => apiRequest(expensePath(expenseId), { signal }),

  /** `clientRequestId` makes a retried request return the same expense. */
  create: (expense) => apiRequest('/expenses', { method: 'POST', body: expense }),

  void: (expenseId, reason) =>
    apiRequest(`${expensePath(expenseId)}/void`, { method: 'POST', body: { reason } }),
};
