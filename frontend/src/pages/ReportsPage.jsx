import { useState } from 'react';
import { Link } from 'react-router';
import { FormAlert } from '@/components/form/FormAlert';
import { FormField } from '@/components/form/FormField';
import { PageHeader } from '@/components/PageHeader';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CostPendingAlert, CostPendingBadge } from '@/features/reports/CostPending';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { MarginsReport } from '@/features/reports/MarginsReport';
import { PrintReportButton, ReportSection, ReportTable } from '@/features/reports/ReportTable';
import { SalesBarChart } from '@/features/reports/LazyCharts';
import { ChannelSplit } from '@/features/reports/ChannelSplit';
import { SummaryCards } from '@/features/reports/SummaryCards';
import { monthStart, todayIn, useDateRangeParams } from '@/features/reports/use-date-range-params';
import { useDaysInput } from '@/features/reports/use-days-input';
import {
  useDeadStock,
  useKaat,
  useProfit,
  useSalesByDay,
  useSalesByMonth,
  useSalesSummary,
  useStockLoss,
  useStockValue,
  useSupplierPayables,
  useTopProducts,
} from '@/features/reports/use-reports';
import { PAYMENT_METHOD_LABELS } from '@/features/sales/payment-methods';
import { useSettings } from '@/features/settings/use-settings';
import { WRITE_OFF_REASON_LABELS } from '@/features/write-offs/write-off-labels';
import { formatDate, formatMoney, formatMonth, formatStockInUnits } from '@/lib/format';

const NUMBER = 'text-right tabular-nums';
const MAX_DEAD_STOCK_DAYS = 365;
const LAST_12_MONTHS = 'last-12';
const YEARS_BACK = 5;

const formatHour = (hour) => `${String(hour).padStart(2, '0')}:00`;
const formatDay = (date) => String(Number(date.slice(8)));

const formatMargin = (margin) => (margin === null ? '-' : `${margin}%`);

/** Manager reports: sales and profit for a date range, plus current stock and supplier balances. */
export function ReportsPage() {
  const { data: settings } = useSettings();
  const today = todayIn(settings?.timezone);
  const { filters, setFilters } = useDateRangeParams({ dateFrom: monthStart(today) });
  const range = { dateFrom: filters.dateFrom, dateTo: filters.dateTo };
  const [monthsOf, setMonthsOf] = useState(LAST_12_MONTHS);
  const [topSort, setTopSort] = useState('revenue');
  const deadDays = useDaysInput(30, MAX_DEAD_STOCK_DAYS);
  const summary = useSalesSummary(range);
  const profit = useProfit(range);
  const topProducts = useTopProducts({ ...range, sort: topSort });
  const salesByDay = useSalesByDay(range);
  const salesByMonth = useSalesByMonth({
    year: monthsOf === LAST_12_MONTHS ? undefined : Number(monthsOf),
  });
  const thisYear = Number(today.slice(0, 4));
  const yearOptions = Array.from({ length: YEARS_BACK }, (_, index) => String(thisYear - index));
  const kaat = useKaat(range);
  const stockLoss = useStockLoss(range);
  const deadStock = useDeadStock({ days: deadDays.days });
  const stockValue = useStockValue();
  const payables = useSupplierPayables();

  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const moneyColumn = (id, header, field) => ({
    id,
    header,
    className: NUMBER,
    cell: (row) => money(row[field]),
  });
  const quantityColumn = (header) => ({
    id: 'quantity',
    header,
    className: NUMBER,
    cell: (row) => formatStockInUnits(row.quantity, row),
  });
  const salesColumns = (first) => [
    first,
    { id: 'count', header: 'Sales', className: NUMBER, cell: (row) => row.saleCount },
    moneyColumn('net', 'Net sales', 'netSales'),
  ];
  const profitColumns = [
    moneyColumn('revenue', 'Revenue', 'revenue'),
    moneyColumn('cost', 'Cost', 'cost'),
    moneyColumn('profit', 'Gross profit', 'grossProfit'),
    { id: 'margin', header: 'Margin', className: NUMBER, cell: (row) => formatMargin(row.margin) },
  ];
  const productColumn = { id: 'name', header: 'Product', cell: (row) => row.name };
  // A profit row's name with its "Cost pending" badge, if any; CSV and print keep only the name.
  const profitNameColumn = (header, badge) => ({
    id: 'name',
    header,
    className: 'min-w-40 whitespace-normal',
    cell: (row) => (
      <span className="inline-flex flex-wrap items-center gap-2">
        {row.name}
        {badge(row)}
      </span>
    ),
    text: (row) => row.name,
  });
  const periodColumns = (first) => [
    first,
    { id: 'count', header: 'Bills', className: NUMBER, cell: (row) => row.saleCount },
    moneyColumn('net', 'Net sales', 'netSales'),
    moneyColumn('refunds', 'Refunds', 'refunds'),
    moneyColumn('revenue', 'Revenue', 'revenue'),
    moneyColumn('profit', 'Gross profit', 'grossProfit'),
  ];
  const chartProps = { currencyLabel: settings?.currencyLabel };

  const stock = stockValue.data;
  const stockRows = stock
    ? [
        { id: 'warehouse', label: 'Warehouse', value: stock.warehouse, low: stock.lowStock.warehouse },
        { id: 'shop', label: 'Shop', value: stock.shop, low: stock.lowStock.shop },
        {
          id: 'total',
          label: 'Total',
          value: stock.total,
          low: stock.lowStock.warehouse + stock.lowStock.shop,
        },
      ]
    : [];

  const noSales = 'No sales in these days.';
  const noLoss = 'No approved write-offs in these days.';
  const tables = {
    byPaymentMethod: {
      caption: 'Sales by payment method',
      filename: 'sales-by-payment-method',
      query: summary,
      rows: summary.data?.byPaymentMethod,
      getRowId: (row) => row.method,
      columns: [
        { id: 'method', header: 'Payment', cell: (row) => PAYMENT_METHOD_LABELS[row.method] },
        { id: 'count', header: 'Bills', className: NUMBER, cell: (row) => row.saleCount },
        moneyColumn('received', 'Received', 'received'),
        moneyColumn('refunds', 'Refunds', 'refunds'),
        moneyColumn('net', 'Net', 'net'),
      ],
    },
    byCashier: {
      caption: 'Sales by cashier',
      filename: 'sales-by-cashier',
      query: summary,
      rows: summary.data?.byCashier,
      getRowId: (row) => row.cashier.id,
      columns: salesColumns({ id: 'cashier', header: 'Cashier', cell: (row) => row.cashier.name }),
      emptyMessage: noSales,
    },
    byDay: {
      caption: 'Sales by day',
      filename: 'sales-by-day',
      query: salesByDay,
      rows: salesByDay.data?.days,
      getRowId: (row) => row.date,
      columns: periodColumns({ id: 'date', header: 'Day', cell: (row) => formatDate(row.date) }),
      emptyMessage: noSales,
    },
    byMonth: {
      caption: 'Sales by month',
      filename: 'sales-by-month',
      query: salesByMonth,
      rows: salesByMonth.data?.months,
      getRowId: (row) => row.month,
      columns: periodColumns({ id: 'month', header: 'Month', cell: (row) => formatMonth(row.month) }),
    },
    byHour: {
      caption: 'Sales by hour',
      filename: 'sales-by-hour',
      query: salesByDay,
      rows: salesByDay.data?.hours.filter((row) => row.saleCount > 0),
      getRowId: (row) => row.hour,
      columns: salesColumns({
        id: 'hour',
        header: 'Hour',
        cell: (row) => `${formatHour(row.hour)} to ${formatHour(row.hour + 1)}`,
      }),
      emptyMessage: noSales,
    },
    profitByCategory: {
      caption: 'Profit by category',
      filename: 'profit-by-category',
      query: profit,
      rows: profit.data?.categories,
      columns: [
        profitNameColumn('Category', (row) => row.costPendingLines > 0 && <CostPendingBadge />),
        ...profitColumns,
      ],
      emptyMessage: noSales,
    },
    profitByProduct: {
      caption: 'Profit by product',
      filename: 'profit-by-product',
      query: profit,
      rows: profit.data?.products,
      getRowId: (row) => row.productId,
      columns: [
        profitNameColumn(
          'Product',
          (row) =>
            row.costPending > 0 && (
              <CostPendingBadge quantity={row.costPending} unitType={row.unitType} />
            ),
        ),
        { id: 'category', header: 'Category', cell: (row) => row.category ?? '-' },
        quantityColumn('Sold'),
        ...profitColumns,
      ],
      emptyMessage: noSales,
    },
    topProducts: {
      caption: 'Top products',
      filename: 'top-products',
      query: topProducts,
      rows: topProducts.data,
      getRowId: (row) => row.productId,
      columns: [productColumn, quantityColumn('Sold'), moneyColumn('revenue', 'Revenue', 'revenue')],
      emptyMessage: noSales,
    },
    kaatByProduct: {
      caption: 'Kaat by product',
      filename: 'kaat-by-product',
      query: kaat,
      rows: kaat.data?.products,
      columns: [productColumn, quantityColumn('Kaat'), moneyColumn('value', 'Value', 'value')],
      emptyMessage: 'No kaat in these days.',
    },
    kaatBySupplier: {
      caption: 'Kaat by supplier',
      filename: 'kaat-by-supplier',
      query: kaat,
      rows: kaat.data?.suppliers,
      columns: [
        { id: 'name', header: 'Supplier', cell: (row) => row.name },
        moneyColumn('value', 'Value', 'value'),
      ],
      emptyMessage: 'No kaat in these days.',
    },
    stockLossByReason: {
      caption: 'Stock loss by reason',
      filename: 'stock-loss-by-reason',
      query: stockLoss,
      rows: stockLoss.data?.reasons,
      getRowId: (row) => row.reason,
      columns: [
        {
          id: 'reason',
          header: 'Reason',
          cell: (row) => WRITE_OFF_REASON_LABELS[row.reason] ?? row.reason,
        },
        moneyColumn('value', 'Loss at cost', 'value'),
      ],
      emptyMessage: noLoss,
    },
    stockLossByProduct: {
      caption: 'Stock loss by product',
      filename: 'stock-loss-by-product',
      query: stockLoss,
      rows: stockLoss.data?.products,
      columns: [
        productColumn,
        quantityColumn('Written off'),
        moneyColumn('value', 'Loss at cost', 'value'),
      ],
      emptyMessage: noLoss,
    },
    stockLossByPerson: {
      caption: 'Stock loss by person who asked',
      filename: 'stock-loss-by-person',
      query: stockLoss,
      rows: stockLoss.data?.people,
      columns: [
        { id: 'name', header: 'Asked by', cell: (row) => row.name },
        { id: 'count', header: 'Write-offs', className: NUMBER, cell: (row) => row.count },
        moneyColumn('value', 'Loss at cost', 'value'),
      ],
      emptyMessage: noLoss,
    },
    deadStock: {
      caption: 'Dead stock',
      filename: 'dead-stock',
      query: deadStock,
      rows: deadStock.data?.products,
      getRowId: (row) => row.productId,
      columns: [
        productColumn,
        { id: 'category', header: 'Category', cell: (row) => row.category ?? '-' },
        {
          id: 'quantity',
          header: 'In stock',
          className: NUMBER,
          cell: (row) => formatStockInUnits(row.quantity.total, row),
        },
        moneyColumn('value', 'Value', 'value'),
      ],
      emptyMessage: 'Every product in stock sold in these days.',
    },
    stockValue: {
      caption: 'Stock value',
      filename: 'stock-value',
      query: stockValue,
      rows: stockRows,
      columns: [
        { id: 'location', header: 'Location', cell: (row) => row.label },
        moneyColumn('value', 'Value', 'value'),
        { id: 'low', header: 'Low stock items', className: NUMBER, cell: (row) => row.low },
      ],
    },
    payables: {
      caption: 'Supplier payables',
      filename: 'supplier-payables',
      query: payables,
      rows: payables.data?.suppliers,
      columns: [
        {
          id: 'name',
          header: 'Supplier',
          cell: (row) => (
            <Link to={`/suppliers/${row.id}`} className="font-medium hover:underline">
              {row.name}
            </Link>
          ),
          text: (row) => row.name,
        },
        moneyColumn('balance', 'Balance', 'balance'),
      ],
      emptyMessage: 'Nothing is owed to suppliers.',
    },
  };

  const totals = profit.data?.totals;
  const loss = stockLoss.data?.total;

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Reports"
        description="Completed sales in the chosen days, and stock and supplier balances right now."
        actions={
          <>
            <DateRangeFilter dateFrom={filters.dateFrom} dateTo={filters.dateTo} onChange={setFilters} />
            <PrintReportButton
              title={`Reports: ${settings?.shopName ?? ''}`}
              subtitle={`${formatDate(filters.dateFrom)} to ${formatDate(filters.dateTo)}`}
              tables={Object.values(tables)}
            />
          </>
        }
      />

      {summary.isError && <FormAlert message={summary.error.message} />}
      <SummaryCards summary={summary.data?.summary} currencyLabel={settings?.currencyLabel} />
      <CostPendingAlert lines={totals?.costPendingLines} />
      <ChannelSplit rows={summary.data?.byChannel} currencyLabel={settings?.currencyLabel} />

      <ReportSection
        title="Sales by day"
        description="Every day of the chosen range (up to 366 days). Refunds count on the day they were given; revenue is net sales less refunds."
      >
        <div className="grid gap-6">
          {salesByDay.data && (
            <SalesBarChart
              title="Revenue by day"
              data={salesByDay.data.days}
              xKey="date"
              formatX={formatDay}
              formatLabel={formatDate}
              series={['revenue']}
              {...chartProps}
            />
          )}
          <ReportTable table={tables.byDay} />
        </div>
      </ReportSection>

      <div className="grid gap-6 lg:grid-cols-2">
        <ReportSection
          title="Sales by month"
          description="Revenue and gross profit per month."
          actions={
            <Select value={monthsOf} onValueChange={setMonthsOf}>
              <SelectTrigger className="w-40" aria-label="Months">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={LAST_12_MONTHS}>Last 12 months</SelectItem>
                {yearOptions.map((year) => (
                  <SelectItem key={year} value={year}>
                    {year}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        >
          <div className="grid gap-6">
            {salesByMonth.data && (
              <SalesBarChart
                title="Revenue and gross profit by month"
                data={salesByMonth.data.months}
                xKey="month"
                formatX={(month) => formatMonth(month, { withYear: false })}
                formatLabel={formatMonth}
                series={['revenue', 'grossProfit']}
                {...chartProps}
              />
            )}
            <ReportTable table={tables.byMonth} />
          </div>
        </ReportSection>
        <ReportSection title="Sales by hour" description="Busiest hours of the day in the chosen range.">
          <div className="grid gap-6">
            {salesByDay.data && (
              <SalesBarChart
                title="Net sales by hour of the day"
                data={salesByDay.data.hours}
                xKey="hour"
                formatX={String}
                formatLabel={(hour) => `${formatHour(hour)} to ${formatHour(hour + 1)}`}
                series={['netSales']}
                {...chartProps}
              />
            )}
            <ReportTable table={tables.byHour} />
          </div>
        </ReportSection>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ReportSection
          title="Top products"
          description="Line sales before bill discounts and returns. By quantity compares kg, L and pieces."
          actions={
            <Select value={topSort} onValueChange={setTopSort}>
              <SelectTrigger className="w-36" aria-label="Rank top products">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="revenue">By sales</SelectItem>
                <SelectItem value="quantity">By quantity</SelectItem>
              </SelectContent>
            </Select>
          }
        >
          <ReportTable table={tables.topProducts} />
        </ReportSection>
        <ReportSection title="Sales by cashier">
          <ReportTable table={tables.byCashier} />
        </ReportSection>
      </div>

      <ReportSection
        title="Payments"
        description="What came in by each payment method, less refunds given back that way. Khata parts of bills and refunds are left out."
      >
        <ReportTable table={tables.byPaymentMethod} />
      </ReportSection>

      <ReportSection
        title="Profit"
        description={
          totals &&
          `Revenue ${money(totals.revenue)}, cost ${money(totals.cost)}, gross profit ` +
            `${money(totals.grossProfit)} (margin ${formatMargin(totals.margin)}). ` +
            'Revenue is after bill discounts and returns.'
        }
      >
        <div className="grid gap-6">
          {totals && loss !== undefined && (
            <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
              Gross profit {money(totals.grossProfit)} − stock loss {money(loss)} ={' '}
              <span className="font-semibold">profit after losses {money(totals.grossProfit - loss)}</span>
            </p>
          )}
          <ReportTable title="By category" table={tables.profitByCategory} />
          <ReportTable title="By product" table={tables.profitByProduct} />
        </div>
      </ReportSection>


      <ReportSection
        title="Kaat"
        description={
          kaat.data &&
          `Short on delivery but billed by suppliers, at cost. Total: ${money(kaat.data.total)}.`
        }
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <ReportTable table={tables.kaatByProduct} />
          <ReportTable table={tables.kaatBySupplier} />
        </div>
      </ReportSection>

      <ReportSection
        title="Stock loss"
        description={
          stockLoss.data && (
            <>
              Dead, damaged and expired stock taken out on{' '}
              <Link to="/inventory/write-offs" className="underline underline-offset-4">
                write-offs
              </Link>{' '}
              approved in these days, at average cost. Total: {money(stockLoss.data.total)} on{' '}
              {stockLoss.data.count} write-off{stockLoss.data.count === 1 ? '' : 's'}.
              {stockLoss.data.noCostItems > 0 &&
                ` ${stockLoss.data.noCostItems} ${stockLoss.data.noCostItems === 1 ? 'item' : 'items'} approved without a cost counted as ${money(0)}, so the real loss is higher.`}
            </>
          )
        }
      >
        <div className="grid gap-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <ReportTable table={tables.stockLossByReason} />
            <ReportTable table={tables.stockLossByPerson} />
          </div>
          <ReportTable table={tables.stockLossByProduct} />
        </div>
      </ReportSection>

      <ReportSection
        title="Dead stock"
        description={
          deadStock.data &&
          `Active products in stock with no sales in the last ${deadStock.data.days} days, at ` +
            `average cost. Total: ${money(deadStock.data.total)}.`
        }
        actions={
          <FormField label="Days" error={deadDays.error} className="w-28">
            <Input
              type="number"
              min={1}
              max={MAX_DEAD_STOCK_DAYS}
              value={deadDays.input}
              onChange={(event) => deadDays.setInput(event.target.value)}
            />
          </FormField>
        }
      >
        <ReportTable table={tables.deadStock} />
      </ReportSection>

      <MarginsReport currencyLabel={settings?.currencyLabel} />

      <div className="grid gap-6 lg:grid-cols-2">
        <ReportSection
          title="Stock value"
          description={
            stock &&
            `At average cost. Expired batches still in stock: ${stock.expiredBatches}.`
          }
        >
          <ReportTable table={tables.stockValue} />
        </ReportSection>
        <ReportSection
          title="Supplier payables"
          description={payables.data && `Total owed: ${money(payables.data.total)}. Largest balances:`}
        >
          <ReportTable table={tables.payables} />
        </ReportSection>
      </div>
    </div>
  );
}
