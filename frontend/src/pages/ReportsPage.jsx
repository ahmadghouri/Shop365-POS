import { Link } from 'react-router';
import { DataTable } from '@/components/data-table/DataTable';
import { FormAlert } from '@/components/form/FormAlert';
import { PageHeader } from '@/components/PageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { SummaryCards } from '@/features/reports/SummaryCards';
import { useDateRangeParams } from '@/features/reports/use-date-range-params';
import {
  useSalesSummary,
  useStockValue,
  useSupplierPayables,
  useTopProducts,
} from '@/features/reports/use-reports';
import { useSettings } from '@/features/settings/use-settings';
import { formatDate, formatMoney, formatQuantity } from '@/lib/format';

const NUMBER = 'text-right tabular-nums';

function ReportSection({ title, description, children }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          {title}
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** Manager reports: sales for a date range, plus current stock value and supplier balances. */
export function ReportsPage() {
  const { data: settings } = useSettings();
  const { filters, setFilters } = useDateRangeParams();
  const range = { dateFrom: filters.dateFrom, dateTo: filters.dateTo };
  const summary = useSalesSummary(range);
  const topProducts = useTopProducts(range);
  const stockValue = useStockValue();
  const payables = useSupplierPayables();

  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const salesColumns = (first) => [
    first,
    { id: 'count', header: 'Sales', className: NUMBER, cell: (row) => row.saleCount },
    { id: 'net', header: 'Net sales', className: NUMBER, cell: (row) => money(row.netSales) },
  ];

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

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Reports"
        description="Completed sales in the chosen days, and stock and supplier balances right now."
        actions={<DateRangeFilter dateFrom={filters.dateFrom} dateTo={filters.dateTo} onChange={setFilters} />}
      />

      {summary.isError && <FormAlert message={summary.error.message} />}
      <SummaryCards summary={summary.data?.summary} currencyLabel={settings?.currencyLabel} />

      <div className="grid gap-6 lg:grid-cols-2">
        <ReportSection title="Sales by cashier">
          <DataTable
            caption="Sales by cashier"
            query={summary}
            rows={summary.data?.byCashier}
            getRowId={(row) => row.cashier.id}
            columns={salesColumns({ id: 'cashier', header: 'Cashier', cell: (row) => row.cashier.name })}
            emptyMessage="No sales in these days."
          />
        </ReportSection>
        <ReportSection title="Sales by day">
          <DataTable
            caption="Sales by day"
            query={summary}
            rows={summary.data?.byDay}
            getRowId={(row) => row.date}
            columns={salesColumns({ id: 'date', header: 'Day', cell: (row) => formatDate(row.date) })}
            emptyMessage="No sales in these days."
          />
        </ReportSection>
      </div>

      <ReportSection title="Top products" description="By line revenue, before bill discounts and returns.">
        <DataTable
          caption="Top products"
          query={topProducts}
          rows={topProducts.data}
          getRowId={(row) => row.productId}
          columns={[
            { id: 'name', header: 'Product', cell: (row) => row.name },
            {
              id: 'quantity',
              header: 'Sold',
              className: NUMBER,
              cell: (row) => formatQuantity(row.quantity, row.unitType),
            },
            { id: 'revenue', header: 'Revenue', className: NUMBER, cell: (row) => money(row.revenue) },
          ]}
          emptyMessage="No sales in these days."
        />
      </ReportSection>

      <div className="grid gap-6 lg:grid-cols-2">
        <ReportSection
          title="Stock value"
          description={
            stock &&
            `At average cost. Expired batches still in stock: ${stock.expiredBatches}.`
          }
        >
          <DataTable
            caption="Stock value"
            query={stockValue}
            rows={stockRows}
            columns={[
              { id: 'location', header: 'Location', cell: (row) => row.label },
              { id: 'value', header: 'Value', className: NUMBER, cell: (row) => money(row.value) },
              { id: 'low', header: 'Low stock items', className: NUMBER, cell: (row) => row.low },
            ]}
          />
        </ReportSection>
        <ReportSection
          title="Supplier payables"
          description={payables.data && `Total owed: ${money(payables.data.total)}. Largest balances:`}
        >
          <DataTable
            caption="Supplier payables"
            query={payables}
            rows={payables.data?.suppliers}
            columns={[
              {
                id: 'name',
                header: 'Supplier',
                cell: (row) => (
                  <Link to={`/suppliers/${row.id}`} className="font-medium hover:underline">
                    {row.name}
                  </Link>
                ),
              },
              { id: 'balance', header: 'Balance', className: NUMBER, cell: (row) => money(row.balance) },
            ]}
            emptyMessage="Nothing is owed to suppliers."
          />
        </ReportSection>
      </div>
    </div>
  );
}
