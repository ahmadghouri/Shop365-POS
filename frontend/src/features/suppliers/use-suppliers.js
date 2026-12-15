import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supplierService } from '@/services/supplier.service';
import { reportKeys } from '@/features/reports/use-reports';
import { inventoryKeys } from '@/features/inventory/use-inventory';
import { moneyAccountKeys } from '@/features/money-accounts/use-money-accounts';
import { productKeys } from '@/features/products/use-products';

export const supplierKeys = {
  all: ['suppliers'],
  list: (params) => ['suppliers', 'list', params],
  detail: (supplierId) => ['suppliers', 'detail', supplierId],
  statement: (supplierId, range) => ['suppliers', 'detail', supplierId, 'statement', range],
  payments: (supplierId, params) => ['suppliers', 'detail', supplierId, 'payments', params],
  returns: (supplierId, params) => ['suppliers', 'detail', supplierId, 'returns', params],
  allPayments: (params) => ['suppliers', 'payments', params],
};

/** One page of suppliers. The previous page stays visible while the next one loads. */
export function useSupplierList(params) {
  return useQuery({
    queryKey: supplierKeys.list(params),
    queryFn: ({ signal }) => supplierService.list(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useSupplier(supplierId) {
  return useQuery({
    queryKey: supplierKeys.detail(supplierId),
    queryFn: ({ signal }) =>
      supplierService.get(supplierId, { signal }).then((data) => data.supplier),
    enabled: Boolean(supplierId),
  });
}

/** `range` is `{ dateFrom, dateTo }` (YYYY-MM-DD, both optional). */
export function useSupplierStatement(supplierId, range) {
  return useQuery({
    queryKey: supplierKeys.statement(supplierId, range),
    queryFn: ({ signal }) => supplierService.getStatement(supplierId, range, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useSupplierPayments(supplierId, params) {
  return useQuery({
    queryKey: supplierKeys.payments(supplierId, params),
    queryFn: ({ signal }) => supplierService.listPayments(supplierId, params, { signal }),
    placeholderData: keepPreviousData,
  });
}

/** `params`: `{ supplierId, accountId, dateFrom, dateTo, page }`, every supplier's payments. */
export function useAllSupplierPayments(params) {
  return useQuery({
    queryKey: supplierKeys.allPayments(params),
    queryFn: ({ signal }) => supplierService.listAllPayments(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

/**
 * Any supplier change can move the lists, its detail (statement, payments) and the payables
 * report. `otherKeys` are refreshed too.
 */
function useSupplierMutation(mutationFn, otherKeys = []) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all(
        [supplierKeys.all, reportKeys.supplierPayables, ...otherKeys].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });
}

export function useCreateSupplier() {
  return useSupplierMutation(supplierService.create);
}

export function useUpdateSupplier() {
  return useSupplierMutation(({ supplierId, ...changes }) =>
    supplierService.update(supplierId, changes),
  );
}

/** Paying and voiding move a money account balance too. */
export function useRecordSupplierPayment() {
  return useSupplierMutation(
    ({ supplierId, ...payment }) => supplierService.createPayment(supplierId, payment),
    [moneyAccountKeys.all],
  );
}

export function useVoidSupplierPayment() {
  return useSupplierMutation(
    ({ supplierId, paymentId, reason }) => supplierService.voidPayment(supplierId, paymentId, reason),
    [moneyAccountKeys.all],
  );
}

export function useSupplierReturns(supplierId, params) {
  return useQuery({
    queryKey: supplierKeys.returns(supplierId, params),
    queryFn: ({ signal }) => supplierService.listReturns(supplierId, params, { signal }),
    placeholderData: keepPreviousData,
  });
}

/** A return also takes stock out, so product and inventory queries refresh too. */
export function useRecordSupplierReturn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ supplierId, ...supplierReturn }) =>
      supplierService.createReturn(supplierId, supplierReturn),
    onSuccess: () =>
      Promise.all(
        [supplierKeys.all, reportKeys.supplierPayables, productKeys.all, inventoryKeys.all].map(
          (queryKey) => queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });
}
