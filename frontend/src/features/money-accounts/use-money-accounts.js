import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { moneyAccountService } from '@/services/money-account.service';

export const moneyAccountKeys = {
  all: ['money-accounts'],
  list: (params) => ['money-accounts', 'list', params],
  ledger: (accountId, params) => ['money-accounts', 'ledger', accountId, params],
};

/** `params`: `{ status }` ('active' by default, or 'all'). Resolves to the accounts array. */
export function useMoneyAccounts(params = {}) {
  return useQuery({
    queryKey: moneyAccountKeys.list(params),
    queryFn: ({ signal }) =>
      moneyAccountService.list(params, { signal }).then((data) => data.accounts),
  });
}

/** `params`: `{ dateFrom, dateTo, page }`. The previous page stays visible while the next loads. */
export function useAccountLedger(accountId, params) {
  return useQuery({
    queryKey: moneyAccountKeys.ledger(accountId, params),
    queryFn: ({ signal }) => moneyAccountService.getLedger(accountId, params, { signal }),
    placeholderData: keepPreviousData,
  });
}

/** Any money change can move every balance and ledger. */
function useMoneyAccountMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: moneyAccountKeys.all }),
  });
}

export function useCreateMoneyAccount() {
  return useMoneyAccountMutation(moneyAccountService.create);
}

export function useUpdateMoneyAccount() {
  return useMoneyAccountMutation(({ accountId, ...changes }) =>
    moneyAccountService.update(accountId, changes),
  );
}

export function useAddMoneyIn() {
  return useMoneyAccountMutation(({ accountId, ...moneyIn }) =>
    moneyAccountService.addMoneyIn(accountId, moneyIn),
  );
}

export function useTransferMoney() {
  return useMoneyAccountMutation(moneyAccountService.transfer);
}

export function useVoidAccountEntry() {
  return useMoneyAccountMutation(({ entryId, reason }) =>
    moneyAccountService.voidEntry(entryId, reason),
  );
}
