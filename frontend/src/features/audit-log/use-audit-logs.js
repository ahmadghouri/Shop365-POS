import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { auditLogService } from '@/services/audit-log.service';

const auditLogKeys = {
  list: (params) => ['audit-logs', 'list', params],
};

/** One page of audit entries. The previous page stays visible while the next one loads. */
export function useAuditLogs(params) {
  return useQuery({
    queryKey: auditLogKeys.list(params),
    queryFn: ({ signal }) => auditLogService.list(params, { signal }),
    placeholderData: keepPreviousData,
  });
}
