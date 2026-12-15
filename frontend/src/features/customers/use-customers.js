import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { customerService } from '@/services/customer.service';

export const customerKeys = {
  all: ['customers'],
  list: (params) => ['customers', 'list', params],
  detail: (customerId) => ['customers', 'detail', customerId],
  statement: (customerId, range) => ['customers', 'detail', customerId, 'statement', range],
  payments: (customerId, params) => ['customers', 'detail', customerId, 'payments', params],
};

/** One page of customers. The previous page stays visible while the next one loads. */
export function useCustomerList(params, { enabled = true } = {}) {
  return useQuery({
    queryKey: customerKeys.list(params),
    queryFn: ({ signal }) => customerService.list(params, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useCustomer(customerId) {
  return useQuery({
    queryKey: customerKeys.detail(customerId),
    queryFn: ({ signal }) =>
      customerService.get(customerId, { signal }).then((data) => data.customer),
    enabled: Boolean(customerId),
  });
}

/** `range` is `{ dateFrom, dateTo }` (YYYY-MM-DD, both optional). */
export function useCustomerStatement(customerId, range) {
  return useQuery({
    queryKey: customerKeys.statement(customerId, range),
    queryFn: ({ signal }) => customerService.getStatement(customerId, range, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useCustomerPayments(customerId, params) {
  return useQuery({
    queryKey: customerKeys.payments(customerId, params),
    queryFn: ({ signal }) => customerService.listPayments(customerId, params, { signal }),
    placeholderData: keepPreviousData,
  });
}

/** A customer change can move the lists and its detail. */
function useCustomerMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: customerKeys.all }),
  });
}

export function useCreateCustomer() {
  return useCustomerMutation(customerService.create);
}

export function useUpdateCustomer() {
  return useCustomerMutation(({ customerId, ...changes }) =>
    customerService.update(customerId, changes),
  );
}

export function useRecordCustomerPayment() {
  return useCustomerMutation(({ customerId, ...payment }) =>
    customerService.createPayment(customerId, payment),
  );
}

export function useVoidCustomerPayment() {
  return useCustomerMutation(({ customerId, paymentId, reason }) =>
    customerService.voidPayment(customerId, paymentId, reason),
  );
}
