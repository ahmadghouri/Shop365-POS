import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

/** The audit log. The backend allows it for super_admin only. */
export const auditLogService = {
  list: (
    { page, limit, dateFrom, dateTo, actorId, entityType, action, search } = {},
    { signal } = {},
  ) =>
    apiRequest(
      `/audit-logs${toQueryString({ page, limit, dateFrom, dateTo, actorId, entityType, action, search })}`,
      { signal },
    ),
};
