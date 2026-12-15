import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { financeService } from '@/services/finance.service';

/** `{ accounts, suppliers, supplierPayments, expenses }`; payments and expenses cover the range. */
export function useFinanceSummary(params, options) {
  return useQuery({
    queryKey: ['finance', 'summary', params],
    queryFn: ({ signal }) =>
      financeService.summary(params, { signal }).then((data) => data.summary),
    placeholderData: keepPreviousData,
    ...options,
  });
}
