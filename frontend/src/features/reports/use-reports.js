import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { reportService } from '@/services/report.service';

/** Every report sits under `reports`, so stock and sale changes can refresh them all. */
export const reportKeys = {
  all: ['reports'],
  salesSummary: (params) => ['reports', 'sales-summary', params],
  salesByDay: (params) => ['reports', 'sales-by-day', params],
  salesByMonth: (params) => ['reports', 'sales-by-month', params],
  topProducts: (params) => ['reports', 'top-products', params],
  deliveryCharges: (params) => ['reports', 'delivery-charges', params],
  kaat: (params) => ['reports', 'kaat', params],
  stockLoss: (params) => ['reports', 'stock-loss', params],
  stockValue: ['reports', 'stock-value'],
  supplierPayables: ['reports', 'supplier-payables'],
  profit: (params) => ['reports', 'profit', params],
  deadStock: (params) => ['reports', 'dead-stock', params],
  reorder: (params) => ['reports', 'reorder', params],
  margins: (params) => ['reports', 'margins', params],
  stockOverview: (params) => ['reports', 'stock-overview', params],
  product: (productId, params) => ['reports', 'products', productId, params],
  productSales: (productId, page) => ['reports', 'products', productId, 'sales', page],
  productPriceChanges: (productId, page) => ['reports', 'products', productId, 'price-changes', page],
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

export function useDeliveryCharges(params) {
  return useQuery({
    queryKey: reportKeys.deliveryCharges(params),
    queryFn: ({ signal }) => reportService.deliveryCharges(params, { signal }),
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

export function useStockLoss(params, { enabled = true } = {}) {
  return useQuery({
    queryKey: reportKeys.stockLoss(params),
    queryFn: ({ signal }) => reportService.stockLoss(params, { signal }),
    placeholderData: keepPreviousData,
    enabled,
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

const stockOverviewQuery = (params) => ({
  queryKey: reportKeys.stockOverview(params),
  queryFn: ({ signal }) => reportService.stockOverview(params, { signal }),
});

export function useStockOverview(params) {
  return useQuery({ ...stockOverviewQuery(params), placeholderData: keepPreviousData });
}

/** Loads the stock overview for `params` on demand (every row, for a CSV export). */
export function useFetchStockOverview() {
  const queryClient = useQueryClient();
  return (params) => queryClient.fetchQuery(stockOverviewQuery(params));
}

export function useProductReport(productId, params) {
  return useQuery({
    queryKey: reportKeys.product(productId, params),
    queryFn: ({ signal }) => reportService.productReport(productId, params, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useProductSales(productId, page) {
  return useQuery({
    queryKey: reportKeys.productSales(productId, page),
    queryFn: ({ signal }) => reportService.productSales(productId, { page }, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useProductPriceChanges(productId, page) {
  return useQuery({
    queryKey: reportKeys.productPriceChanges(productId, page),
    queryFn: ({ signal }) => reportService.productPriceChanges(productId, { page }, { signal }),
    placeholderData: keepPreviousData,
  });
}
