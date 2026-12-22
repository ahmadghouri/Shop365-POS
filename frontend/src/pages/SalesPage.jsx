import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { env } from '@/config/env';
import { Input } from '@/components/ui/input';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { MANAGEMENT_ROLES, can, hasAccess } from '@/features/auth/roles';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { PrintDayReportButton } from '@/features/reports/DayReport';
import { PrintXReportButton } from '@/features/reports/XReport';
import { useDateRangeParams } from '@/features/reports/use-date-range-params';
import { toInvoiceNo } from '@/features/sales/invoice-number';
import { PAYMENT_METHOD_LABELS, salePaymentLabel } from '@/features/sales/payment-methods';
import { useFindSaleByInvoice, useSales } from '@/features/sales/use-sales';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime, formatMoney } from '@/lib/format';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'completed', label: 'Completed' },
  { value: 'voided', label: 'Voided' },
  { value: 'return', label: 'Returns (no receipt)' },
];

const CHANNEL_OPTIONS = [
  { value: '', label: 'Shop and online' },
  { value: 'till', label: 'Shop (till)' },
  { value: 'online', label: 'Online (Shop365)' },
];

const PAYMENT_OPTIONS = [
  { value: '', label: 'All payments' },
  ...Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => ({ value, label })),
];

/** Sales by day (today by default). A cashier without refunds or reports sees only their own today. */
export function SalesPage() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const { page, filters, searchInput, setSearchInput, setPage, setFilters } = useDateRangeParams({
    status: '',
    paymentMethod: '',
    channel: '',
  });
  const ownToday = !hasAccess(user, ['voidsAndReturns', 'reports']);
  // An invoice search covers every day, so an older sale can still be found for a return.
  const searching = filters.search !== '';
  const { dateFrom, dateTo, ...withoutDates } = filters;
  // The server shows such a cashier only today, so no dates are sent.
  const salesQuery = useSales(
    searching || ownToday ? { page, ...withoutDates } : { page, dateFrom, dateTo, ...withoutDates },
  );
  const navigate = useNavigate();
  const findSale = useFindSaleByInvoice();

  // A receipt scanner types the invoice number, then Enter; that opens the sale at once.
  async function handleSearchKeyDown(event) {
    const invoiceNo = event.key === 'Enter' ? toInvoiceNo(event.currentTarget.value) : null;
    if (!invoiceNo) {
      return;
    }
    event.preventDefault();
    try {
      const sale = await findSale(invoiceNo);
      if (sale) {
        navigate(`/sales/${sale.id}`);
      } else {
        toast.error(`No sale found for ${invoiceNo}.`);
      }
    } catch (error) {
      toast.error(error.message);
    }
  }

  const columns = [
    {
      id: 'invoice',
      header: 'Invoice',
      cell: (sale) => (
        <>
          <Link to={`/sales/${sale.id}`} className="font-medium underline-offset-4 hover:underline">
            {sale.invoiceNo}
          </Link>
          {/* A sale made offline keeps the number of its temporary slip. */}
          {sale.offlineNo && (
            <span className="block text-xs text-muted-foreground">{sale.offlineNo}</span>
          )}
          {/* An online sale shows the Shop365 order it came from. */}
          {sale.onlineNumber && (
            <span className="block text-xs text-muted-foreground">
              Online {sale.onlineNumber}
            </span>
          )}
        </>
      ),
    },
    {
      id: 'date',
      header: 'Date',
      className: 'text-muted-foreground',
      cell: (sale) => formatDateTime(sale.createdAt, settings?.timezone),
    },
    {
      id: 'cashier',
      header: 'Cashier',
      className: 'hidden md:table-cell',
      cell: (sale) => sale.cashier.name,
    },
    {
      id: 'items',
      header: 'Items',
      className: 'hidden text-right tabular-nums sm:table-cell',
      cell: (sale) => sale.itemCount,
    },
    {
      id: 'total',
      header: 'Total',
      className: 'text-right tabular-nums',
      cell: (sale) => formatMoney(sale.total, settings?.currencyLabel),
    },
    {
      id: 'payment',
      header: 'Payment',
      className: 'hidden sm:table-cell',
      cell: (sale) => salePaymentLabel(sale.paymentMethod),
    },
    {
      id: 'status',
      header: 'Status',
      className: 'pl-6',
      cell: (sale) => <StatusBadge status={sale.status} />,
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Sales"
        description={
          ownToday
            ? 'Your sales today. Open one to print its receipt again.'
            : 'Every sale. Open one to reprint, void or take a return.'
        }
        actions={
          // Without reports a manager's sales summary is only their own, not the shop's day.
          MANAGEMENT_ROLES.includes(user.role) &&
          can(user, 'reports') && (
            <>
              <PrintXReportButton
                range={{ dateFrom, dateTo }}
                settings={settings}
                printedBy={user.name}
              />
              <PrintDayReportButton
                range={{ dateFrom, dateTo }}
                settings={settings}
                printedBy={user.name}
              />
            </>
          )
        }
      />

      <div className="flex flex-wrap items-end gap-3">
        <Input
          type="search"
          className="min-w-48 flex-1"
          placeholder="Scan a receipt or type its invoice, slip or Shop365 order number"
          aria-label="Search sales"
          maxLength={40}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          onKeyDown={handleSearchKeyDown}
        />
        <FilterSelect
          label="Filter by status"
          value={filters.status}
          options={STATUS_OPTIONS}
          onChange={(status) => setFilters({ status })}
        />
        {!ownToday && env.onlineStoreEnabled && (
          <FilterSelect
            label="Filter by channel"
            value={filters.channel}
            options={CHANNEL_OPTIONS}
            onChange={(channel) => setFilters({ channel })}
          />
        )}
        <FilterSelect
          label="Filter by payment"
          value={filters.paymentMethod}
          options={PAYMENT_OPTIONS}
          onChange={(paymentMethod) => setFilters({ paymentMethod })}
        />
        {!ownToday &&
          (searching ? (
            <p className="py-2 text-sm text-muted-foreground">Searching sales from all dates.</p>
          ) : (
            <DateRangeFilter dateFrom={dateFrom} dateTo={dateTo} onChange={setFilters} />
          ))}
      </div>

      <DataTable
        caption="Sales"
        columns={columns}
        rows={salesQuery.data?.sales}
        getRowHref={(sale) => `/sales/${sale.id}`}
        query={salesQuery}
        pagination={salesQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage={ownToday ? 'No sales today.' : 'No sales match your filters.'}
      />
    </div>
  );
}
