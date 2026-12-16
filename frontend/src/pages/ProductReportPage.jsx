import { Link, useParams } from 'react-router';
import {
  ArrowLeft,
  Banknote,
  Boxes,
  Calculator,
  Coins,
  ReceiptText,
  ShoppingBasket,
  Store,
  Tag,
  Tags,
  TrendingUp,
  Truck,
  Undo2,
  Warehouse,
} from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { QueryState } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { formatRate } from '@/features/pos/pos-format';
import { UNIT_TYPE_LABELS } from '@/features/products/product-labels';
import { CostPendingAlert } from '@/features/reports/CostPending';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { SalesBarChart } from '@/features/reports/LazyCharts';
import { ProductHistoryTabs } from '@/features/reports/ProductHistoryTabs';
import { formatMargin } from '@/features/reports/report-format';
import { ReportSection, ReportTable } from '@/features/reports/ReportTable';
import { StatCards } from '@/features/reports/SummaryCards';
import { monthStart, todayIn, useDateRangeParams } from '@/features/reports/use-date-range-params';
import { useProductReport } from '@/features/reports/use-reports';
import { useSettings } from '@/features/settings/use-settings';
import { formatDate, formatMoney, formatMonth, formatStockInUnits } from '@/lib/format';

const NUMBER = 'text-right tabular-nums';

function ProductReport({ report, range, onRangeChange }) {
  const { data: settings } = useSettings();
  const { product, period, months } = report;
  const currencyLabel = settings?.currencyLabel;
  const money = (paisa) => formatMoney(paisa, currencyLabel);
  const rate = (paisa) => formatRate(paisa, product.unitType, currencyLabel);
  const stock = (quantity) => formatStockInUnits(quantity, product);
  const minus = (quantity) => (quantity < 0 ? 'Minus stock' : undefined);

  const monthTable = {
    caption: 'By month',
    filename: 'product-by-month',
    rows: months,
    getRowId: (row) => row.month,
    columns: [
      { id: 'month', header: 'Month', cell: (row) => formatMonth(row.month) },
      { id: 'sold', header: 'Sold', className: NUMBER, cell: (row) => stock(row.quantity) },
      { id: 'revenue', header: 'Revenue', className: NUMBER, cell: (row) => money(row.revenue) },
      { id: 'profit', header: 'Profit', className: NUMBER, cell: (row) => money(row.grossProfit) },
      {
        id: 'bought',
        header: 'Bought',
        className: NUMBER,
        cell: (row) => stock(row.purchasedQuantity),
      },
    ],
  };

  return (
    <>
      <PageHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {product.name}
            <StatusBadge status={product.isActive ? 'active' : 'inactive'} />
          </span>
        }
        description={[product.category?.name, UNIT_TYPE_LABELS[product.unitType]]
          .filter(Boolean)
          .join(' · ')}
      />

      <StatCards
        className="md:grid-cols-3"
        items={[
          {
            label: 'Warehouse stock',
            icon: Warehouse,
            value: stock(product.quantity.warehouse),
            note: minus(product.quantity.warehouse),
          },
          {
            label: 'Shop stock',
            icon: Store,
            value: stock(product.quantity.shop),
            note: minus(product.quantity.shop),
          },
          {
            label: 'Total stock',
            icon: Boxes,
            value: stock(product.quantity.total),
            note: minus(product.quantity.total),
          },
          { label: 'Avg cost', icon: Calculator, value: rate(product.avgCost) },
          { label: 'Last cost', icon: ReceiptText, value: rate(product.lastCost) },
          { label: 'Sale price', icon: Tag, value: rate(product.salePrice) },
          { label: 'Stock value', icon: Banknote, value: money(product.stockValue) },
          { label: 'Retail value', icon: Tags, value: money(product.retailValue) },
          {
            label: 'Expected profit',
            icon: TrendingUp,
            value: product.noCost ? '-' : money(product.expectedProfit),
            note: product.noCost ? 'No cost yet' : `Margin ${formatMargin(product.margin)}`,
          },
        ]}
      />

      <ReportSection
        title="Sales and purchases"
        description={`${formatDate(range.dateFrom)} to ${formatDate(range.dateTo)}. Revenue is after bill discounts and returns, the same as the profit report.`}
        actions={
          <DateRangeFilter dateFrom={range.dateFrom} dateTo={range.dateTo} onChange={onRangeChange} />
        }
      >
        <div className="grid gap-4">
          <CostPendingAlert quantity={period.costPending} unitType={product.unitType} />
          <StatCards
            className="md:grid-cols-3"
            items={[
              { label: 'Sold', icon: ShoppingBasket, value: stock(period.quantity) },
              { label: 'Revenue', icon: Banknote, value: money(period.revenue) },
              { label: 'Cost of goods sold', icon: Coins, value: money(period.cost) },
              {
                label: 'Profit',
                icon: TrendingUp,
                value: money(period.grossProfit),
                note: `Margin ${formatMargin(period.margin)}`,
              },
              {
                label: 'Refunds',
                icon: Undo2,
                value: money(period.refunds),
                note: `${stock(period.returnedQuantity)} returned`,
              },
              {
                label: 'Bought',
                icon: Truck,
                value: stock(period.purchased.quantity),
                note: `${money(period.purchased.amount)} with tax`,
              },
            ]}
          />
        </div>
      </ReportSection>

      <ReportSection title="By month" description="Sold, revenue, profit and bought in the last 12 months.">
        <div className="grid gap-6">
          <SalesBarChart
            title="Revenue and profit by month"
            data={months}
            xKey="month"
            formatX={(month) => formatMonth(month, { withYear: false })}
            formatLabel={formatMonth}
            series={['revenue', 'grossProfit']}
            currencyLabel={currencyLabel}
          />
          <ReportTable table={monthTable} />
        </div>
      </ReportSection>

      <ProductHistoryTabs product={product} />
    </>
  );
}

/** One product's stock, value, sales, purchases and history, from the stock overview. */
export function ProductReportPage() {
  const { productId } = useParams();
  const { data: settings } = useSettings();
  const { filters, setFilters } = useDateRangeParams({
    dateFrom: monthStart(todayIn(settings?.timezone)),
  });
  const range = { dateFrom: filters.dateFrom, dateTo: filters.dateTo };
  const reportQuery = useProductReport(productId, range);

  return (
    <div className="grid gap-6">
      <Button asChild variant="ghost" className="w-fit">
        <Link to="/inventory/stock">
          <ArrowLeft aria-hidden="true" />
          Stock overview
        </Link>
      </Button>
      <QueryState query={reportQuery}>
        {(report) => <ProductReport report={report} range={range} onRangeChange={setFilters} />}
      </QueryState>
    </div>
  );
}
