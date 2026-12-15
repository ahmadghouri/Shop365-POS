import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Boxes, Download, Store, Tags, TrendingUp, Warehouse } from 'lucide-react';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCategories } from '@/features/categories/use-categories';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { formatRate } from '@/features/pos/pos-format';
import { StockLevel } from '@/features/products/StockLevel';
import { CostPendingAlert, CostPendingBadge } from '@/features/reports/CostPending';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { formatMargin } from '@/features/reports/report-format';
import { StatCards } from '@/features/reports/SummaryCards';
import { monthStart, todayIn, useDateRangeParams } from '@/features/reports/use-date-range-params';
import { useFetchStockOverview, useStockOverview } from '@/features/reports/use-reports';
import { useSettings } from '@/features/settings/use-settings';
import { downloadCsv } from '@/lib/csv';
import { formatMoney, formatQuantity } from '@/lib/format';
import { toQueryString } from '@/lib/query-string';

const NUMBER = 'text-right tabular-nums';
// The CSV holds every product of the filters, not just one page.
const EXPORT_LIMIT = 5000;
const LOCATION_OPTIONS = [
  { value: '', label: 'All locations' },
  ...Object.entries(LOCATION_LABELS).map(([value, label]) => ({ value, label })),
];
const SORT_OPTIONS = [
  { value: 'value', label: 'By stock value' },
  { value: 'revenue', label: 'By revenue' },
  { value: 'name', label: 'By name' },
];

/** The totals row after the products: its name and the filtered products' value and sales totals. */
const totalsRow = ({ totals, pagination }) => ({
  ...totals,
  productId: 'totals',
  isTotals: true,
  name: `Total (${pagination.total} products)`,
});

/** On the totals row only the columns marked `totals` show (in bold); the rest stay empty. */
const withTotalsRow = (columns) =>
  columns.map((column) => ({
    ...column,
    cell: (row) =>
      row.isTotals ? column.totals && <strong>{column.cell(row)}</strong> : column.cell(row),
    text: (row) => (row.isTotals && !column.totals ? '' : (column.text ?? column.cell)(row)),
  }));

/** Stock at both locations with its value at cost and at sale price, and each product's sales. */
export function StockOverviewPage() {
  const { data: settings } = useSettings();
  const categoriesQuery = useCategories();
  const { page, filters, searchInput, setSearchInput, setPage, setFilters } = useDateRangeParams({
    dateFrom: monthStart(todayIn(settings?.timezone)),
    categoryId: '',
    location: '',
    sort: 'value',
  });
  const overview = useStockOverview({ ...filters, page });
  // The product report opens on the same days.
  const range = { dateFrom: filters.dateFrom, dateTo: filters.dateTo };
  const fetchOverview = useFetchStockOverview();
  const [exporting, setExporting] = useState(false);
  const { data } = overview;
  const summary = data?.summary;

  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const rateColumn = (id, header) => ({
    id,
    header,
    className: NUMBER,
    cell: (row) => formatRate(row[id], row.unitType, settings?.currencyLabel),
  });
  const moneyColumn = (id, header, valueOf) => ({
    id,
    header,
    className: NUMBER,
    totals: true,
    cell: (row) => money(valueOf(row)),
  });
  // `key`: a location, or `total` for both.
  const stockColumn = (key) => ({
    id: key,
    header: LOCATION_LABELS[key] ?? 'Total',
    className: 'pl-6',
    cell: (row) => (
      <StockLevel
        level={{ quantity: row.quantity[key], lowStockThreshold: row.lowStockThreshold[key] ?? 0 }}
        product={row}
        totalOnly
      />
    ),
    text: (row) => formatQuantity(row.quantity[key], row.unitType),
  });
  const stockKeys = filters.location
    ? [filters.location]
    : [...Object.keys(LOCATION_LABELS), 'total'];

  const columns = withTotalsRow([
    {
      id: 'name',
      header: 'Product',
      className: 'min-w-40 whitespace-normal',
      totals: true,
      cell: (row) =>
        row.isTotals ? (
          row.name
        ) : (
          <span className="inline-flex flex-wrap items-center gap-2">
            <Link
              to={`/inventory/stock/${row.productId}${toQueryString(range)}`}
              className="font-medium underline-offset-4 hover:underline"
            >
              {row.name}
            </Link>
            {!row.isActive && <StatusBadge status="inactive" />}
          </span>
        ),
      text: (row) => row.name,
    },
    { id: 'category', header: 'Category', cell: (row) => row.category?.name ?? '-' },
    ...stockKeys.map(stockColumn),
    rateColumn('avgCost', 'Avg cost'),
    rateColumn('lastCost', 'Last cost'),
    rateColumn('salePrice', 'Sale price'),
    moneyColumn('stockValue', 'Stock value', (row) => row.stockValue),
    moneyColumn('retailValue', 'Retail value', (row) => row.retailValue),
    moneyColumn('expectedProfit', 'Expected profit', (row) => row.expectedProfit),
    {
      id: 'margin',
      header: 'Margin %',
      className: NUMBER,
      totals: true,
      cell: (row) => formatMargin(row.margin),
    },
    {
      id: 'sold',
      header: 'Sold',
      className: NUMBER,
      cell: (row) => formatQuantity(row.sold.quantity, row.unitType),
    },
    moneyColumn('revenue', 'Revenue', (row) => row.sold.revenue),
    {
      ...moneyColumn('profit', 'Profit earned', (row) => row.sold.grossProfit),
      cell: (row) => (
        <span className="inline-flex items-center gap-2">
          {row.sold.costPending > 0 && (
            <CostPendingBadge quantity={row.sold.costPending} unitType={row.unitType} />
          )}
          {money(row.sold.grossProfit)}
        </span>
      ),
      text: (row) => money(row.sold.grossProfit),
    },
  ]);
  const rows = data && [...data.products, ...(data.products.length > 0 ? [totalsRow(data)] : [])];

  const categoryOptions = [
    { value: '', label: 'All categories' },
    ...(categoriesQuery.data ?? []).map((category) => ({ value: category.id, label: category.name })),
  ];

  async function exportCsv() {
    setExporting(true);
    try {
      const all = await fetchOverview({ ...filters, page: 1, limit: EXPORT_LIMIT });
      downloadCsv('stock-overview', columns, [...all.products, totalsRow(all)]);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Stock overview"
        description="Stock in the warehouse and the shop, what it cost, what it will sell for, and each product's sales in the chosen days."
        actions={
          <DateRangeFilter dateFrom={filters.dateFrom} dateTo={filters.dateTo} onChange={setFilters} />
        }
      />

      <StatCards
        items={[
          { label: 'Warehouse value', icon: Warehouse, value: summary && money(summary.warehouseValue) },
          { label: 'Shop value', icon: Store, value: summary && money(summary.shopValue) },
          { label: 'Total stock value', icon: Boxes, value: summary && money(summary.stockValue) },
          { label: 'Retail value', icon: Tags, value: summary && money(summary.retailValue) },
          {
            label: 'Expected profit',
            icon: TrendingUp,
            value: summary && money(summary.expectedProfit),
            note: summary && `Margin ${formatMargin(summary.margin)}`,
          },
        ]}
      />
      <p className="text-sm text-muted-foreground">
        Stock value is at average cost; retail value is at the sale price per kg, L or piece
        (offer and pack prices are not used). Minus stock counts as 0. The cards cover every
        product; the totals row covers the products in the list.
      </p>
      <CostPendingAlert lines={data?.totals.sold.costPendingLines} />

      <div className="flex flex-wrap items-center gap-3">
        <Input
          type="search"
          className="min-w-60 flex-1"
          placeholder="Search products"
          aria-label="Search products"
          maxLength={80}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <FilterSelect
          label="Filter by category"
          value={filters.categoryId}
          options={categoryOptions}
          onChange={(categoryId) => setFilters({ categoryId })}
        />
        <FilterSelect
          label="Filter by location"
          value={filters.location}
          options={LOCATION_OPTIONS}
          onChange={(location) => setFilters({ location })}
        />
        <FilterSelect
          label="Sort products"
          value={filters.sort}
          options={SORT_OPTIONS}
          onChange={(sort) => setFilters({ sort })}
        />
        <Button
          type="button"
          variant="outline"
          disabled={exporting || !data?.products.length}
          aria-label="Export stock overview as CSV"
          onClick={exportCsv}
        >
          <Download aria-hidden="true" />
          CSV
        </Button>
      </div>

      <DataTable
        caption="Stock overview"
        columns={columns}
        rows={rows}
        getRowId={(row) => row.productId}
        query={overview}
        pagination={data?.pagination}
        onPageChange={setPage}
        emptyMessage="No products match your filters."
      />
    </div>
  );
}
