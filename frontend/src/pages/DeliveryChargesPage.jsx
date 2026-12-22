import { Bike, Store, Truck, Wallet } from 'lucide-react';
import { Link } from 'react-router';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { StatCards } from '@/features/reports/SummaryCards';
import { monthStart, todayIn, useDateRangeParams } from '@/features/reports/use-date-range-params';
import { useDeliveryCharges } from '@/features/reports/use-reports';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime, formatMoney } from '@/lib/format';

// Same keys as the backend's sources.
const SOURCES = {
  shopRider: { label: 'Shop365, your rider', icon: Bike },
  shop365Rider: { label: 'Shop365, their rider', icon: Truck },
  till: { label: 'Shop counter', icon: Store },
};
const SOURCE_OPTIONS = [
  { value: '', label: 'All deliveries' },
  ...Object.entries(SOURCES).map(([value, { label }]) => ({ value, label })),
];

const deliveriesText = (count) => `${count} ${count === 1 ? 'delivery' : 'deliveries'}`;

/** What customers paid for delivery: on Shop365 orders, and as an item on a till bill. */
export function DeliveryChargesPage() {
  const { data: settings } = useSettings();
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const { page, filters, setPage, setFilters } = useDateRangeParams({
    dateFrom: monthStart(todayIn(settings?.timezone)),
    source: '',
  });
  const query = useDeliveryCharges({
    page,
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
    source: filters.source || undefined,
  });
  const totals = query.data?.totals;
  const card = (label, icon, total) => ({
    label,
    icon,
    value: total && money(total.amount),
    note: total && deliveriesText(total.count),
  });

  const columns = [
    {
      id: 'date',
      header: 'Date',
      className: 'text-muted-foreground',
      cell: (row) => formatDateTime(row.createdAt, settings?.timezone),
    },
    {
      id: 'bill',
      header: 'Bill',
      className: 'font-medium',
      cell: (row) => (
        <>
          <Link to={`/sales/${row.saleId}`} className="underline-offset-4 hover:underline">
            {row.invoiceNo}
          </Link>
          {row.onlineNumber && (
            <p className="text-xs font-normal text-muted-foreground">{row.onlineNumber}</p>
          )}
        </>
      ),
    },
    {
      id: 'customer',
      header: 'Customer',
      className: 'hidden min-w-32 whitespace-normal sm:table-cell',
      cell: (row) => row.customerName ?? 'Walk in customer',
    },
    {
      id: 'source',
      header: 'From',
      className: 'hidden sm:table-cell',
      cell: (row) => SOURCES[row.source].label,
    },
    {
      id: 'by',
      header: 'Rider or cashier',
      className: 'hidden md:table-cell',
      cell: (row) => row.riderName ?? row.cashierName ?? '-',
    },
    {
      id: 'amount',
      header: 'Charge',
      className: 'text-right font-medium tabular-nums',
      cell: (row) => money(row.amount),
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Delivery charges"
        description="Delivery paid by customers on delivered Shop365 orders and on bills at the counter. Charges on Shop365 orders are not in your sales: your own rider's go into the money account, the rest stays with Shop365."
      />

      <div className="flex flex-wrap items-end gap-3">
        <DateRangeFilter
          dateFrom={filters.dateFrom}
          dateTo={filters.dateTo}
          onChange={setFilters}
        />
        <FilterSelect
          label="Filter by delivery"
          value={filters.source}
          options={SOURCE_OPTIONS}
          onChange={(source) => setFilters({ source })}
          className="w-52"
        />
      </div>

      <StatCards
        items={[
          card('All delivery charges', Wallet, totals?.all),
          ...Object.entries(SOURCES).map(([key, { label, icon }]) =>
            card(label, icon, totals?.[key]),
          ),
        ]}
      />

      <DataTable
        caption="Delivery charges"
        columns={columns}
        rows={query.data?.charges}
        query={query}
        pagination={query.data?.pagination}
        onPageChange={setPage}
        getRowId={(row) => row.saleId}
        getRowHref={(row) => `/sales/${row.saleId}`}
        emptyMessage="No delivery charges on these days."
      />
    </div>
  );
}
