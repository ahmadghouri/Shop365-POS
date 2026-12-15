import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { inventoryKeys } from '@/features/inventory/use-inventory';
import { moneyAccountKeys } from '@/features/money-accounts/use-money-accounts';
import { productKeys } from '@/features/products/use-products';
import { expenseService } from '@/services/expense.service';

export const expenseKeys = {
  all: ['expenses'],
  list: (params) => ['expenses', 'list', params],
  detail: (expenseId) => ['expenses', 'detail', expenseId],
};

/** `params`: `{ page, dateFrom, dateTo, category, accountId, status, search }`. */
export function useExpenses(params) {
  return useQuery({
    queryKey: expenseKeys.list(params),
    queryFn: ({ signal }) => expenseService.list(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useExpense(expenseId) {
  return useQuery({
    queryKey: expenseKeys.detail(expenseId),
    queryFn: ({ signal }) => expenseService.get(expenseId, { signal }).then((data) => data.expense),
  });
}

/** An expense moves account balances, product stock and the stock ledger. */
function useExpenseMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all(
        [expenseKeys.all, moneyAccountKeys.all, productKeys.all, inventoryKeys.all].map(
          (queryKey) => queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });
}

export function useCreateExpense() {
  return useExpenseMutation(expenseService.create);
}

export function useVoidExpense() {
  return useExpenseMutation(({ expenseId, reason }) => expenseService.void(expenseId, reason));
}
