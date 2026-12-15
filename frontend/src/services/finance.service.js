import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

/** Finance at a glance: account balances, supplier balances, payments and expenses. */
export const financeService = {
  summary: ({ dateFrom, dateTo } = {}, { signal } = {}) =>
    apiRequest(`/finance/summary${toQueryString({ dateFrom, dateTo })}`, { signal }),
};
