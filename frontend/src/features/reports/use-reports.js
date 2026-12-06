import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { reportService } from '@/services/report.service';

/** Every report sits under `reports`, so stock and sale changes can refresh them all. */
export const reportKeys = {
  all: ['reports'],
  salesSummary: (params) => ['reports', 'sales-summary', params],
  salesByDay: (params) => ['reports', 'sales-by-day', params],
  salesByMonth: (params) => ['reports', 'sales-by-month', params],
  topProducts: (params) => ['reports', 'top-products', params],
  kaat: (params) => ['reports', 'kaat', params],
  stockValue: ['reports', 'stock-value'],
  supplierPayables: ['reports', 'supplier-payables'],
  profit: (params) => ['reports', 'profit', params],
  deadStock: (params) => ['reports', 'dead-stock', params],
  reorder: (params) => ['reports', 'reorder', params],
  margins: (params) => ['reports', 'margins', params],
};

export function useSalesSummary(params, { enabled = true } = {}) {
  return useQuery({
    queryKey: reportKeys.salesSummary(params),
    queryFn: ({ signal }) => reportService.salesSummary(params, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useSalesByDay(params, { enabled = true } = {}) {
  return useQuery({
    queryKey: reportKeys.salesByDay(params),
    queryFn: ({ signal }) => reportService.salesByDay(params, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useSalesByMonth(params) {
  return useQuery({
    queryKey: reportKeys.salesByMonth(params),
    queryFn: ({ signal }) => reportService.salesByMonth(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useTopProducts(params, { enabled = true } = {}) {
  return useQuery({
    queryKey: reportKeys.topProducts(params),
    queryFn: ({ signal }) =>
      reportService.topProducts(params, { signal }).then((data) => data.products),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useKaat(params) {
  return useQuery({
    queryKey: reportKeys.kaat(params),
    queryFn: ({ signal }) => reportService.kaat(params, { signal }),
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

export function useProfit(params, { enabled = true } = {}) {
  return useQuery({
    queryKey: reportKeys.profit(params),
    queryFn: ({ signal }) => reportService.profit(params, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useDeadStock(params) {
  return useQuery({
    queryKey: reportKeys.deadStock(params),
    queryFn: ({ signal }) => reportService.deadStock(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useReorder(params) {
  return useQuery({
    queryKey: reportKeys.reorder(params),
    queryFn: ({ signal }) => reportService.reorder(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useMargins(params) {
  return useQuery({
    queryKey: reportKeys.margins(params),
    queryFn: ({ signal }) => reportService.margins(params, { signal }),
    placeholderData: keepPreviousData,
  });
}
