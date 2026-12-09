import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { moneyAccountKeys, useMoneyAccounts } from '@/features/money-accounts/use-money-accounts';
import { useSettings } from '@/features/settings/use-settings';
import { cashCountService } from '@/services/cash-count.service';

export const cashCountKeys = {
  all: ['cash-counts'],
  today: ['cash-counts', 'today'],
  list: (params) => ['cash-counts', 'list', params],
};

/**
 * The signed-in cashier's open period: `{ period: { since }, expected, salesMoney, pending,
 * cashCounts }`. `since` is null before their first count; `expected` is the kept float plus the
 * period's cash; `salesMoney`: `[{ method, takings, account }]`, the period's money per method and
 * the account Settings maps it to (or null). While `pending` waits for approval, no new count.
 */
export function useCashToday() {
  return useQuery({
    queryKey: cashCountKeys.today,
    queryFn: ({ signal }) => cashCountService.today({ signal }),
  });
}

export function useCreateCashCount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: cashCountService.create,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: cashCountKeys.all }),
  });
}

/** One page of counts on the chosen days. The previous page stays visible while the next one loads. */
export function useCashCounts(params) {
  return useQuery({
    queryKey: cashCountKeys.list(params),
    queryFn: ({ signal }) => cashCountService.list(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

/**
 * The methods among `methods` with no active finance account in Settings > Sales money, or null
 * while loading. A count with money of such a method cannot be approved. Management only.
 */
export function useMissingSalesAccounts(methods) {
  const { data: settings } = useSettings();
  const { data: accounts } = useMoneyAccounts({ status: 'active' });
  if (!settings?.salesAccounts || !accounts) {
    return null;
  }
  return methods.filter(
    (method) => !accounts.some((account) => account.id === settings.salesAccounts[method]),
  );
}

/** Approving sends the count's money to the money accounts, so balances and the finance overview move. */
export function useApproveCashCount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: cashCountService.approve,
    onSuccess: () =>
      Promise.all(
        [cashCountKeys.all, moneyAccountKeys.all, ['finance']].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });
}

/** `{ id, note? }`; the note is the reason the cashier sees. */
export function useRejectCashCount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }) => cashCountService.reject(id, { note }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: cashCountKeys.all }),
  });
}
