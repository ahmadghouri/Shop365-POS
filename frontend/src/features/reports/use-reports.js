import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { reportService } from '@/services/report.service';

/** Every report sits under `reports`, so stock and sale changes can refresh them all. */
export const reportKeys = {
  all: ['reports'],
  salesSummary: (params) => ['reports', 'sales-summary', params],
  topProducts: (params) => ['reports', 'top-products', params],
  stockValue: ['reports', 'stock-value'],
  supplierPayables: ['reports', 'supplier-payables'],
};

export function useSalesSummary(params, { enabled = true } = {}) {
  return useQuery({
    queryKey: reportKeys.salesSummary(params),
    queryFn: ({ signal }) => reportService.salesSummary(params, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useTopProducts(params) {
  return useQuery({
    queryKey: reportKeys.topProducts(params),
    queryFn: ({ signal }) =>
      reportService.topProducts(params, { signal }).then((data) => data.products),
    placeholderData: keepPreviousData,
  });
}

export function useStockValue() {
  return useQuery({
    queryKey: reportKeys.stockValue,
    queryFn: ({ signal }) => reportService.stockValue({ signal }),
  });
}

export function useSupplierPayables() {
  return useQuery({
    queryKey: reportKeys.supplierPayables,
    queryFn: ({ signal }) => reportService.supplierPayables({ signal }),
  });
}
