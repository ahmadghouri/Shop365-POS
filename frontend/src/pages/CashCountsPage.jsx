import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { useAuth } from '@/features/auth/auth-context';
import { MANAGEMENT_ROLES } from '@/features/auth/roles';
import { CashCountActions } from '@/features/cash-counts/CashCountActions';
import { CashCountStatus, CashPostings } from '@/features/cash-counts/CashCountReview';
import { CashDifference } from '@/features/cash-counts/CashDifference';
import { expectedParts } from '@/features/cash-counts/expected-cash';
import { MissingSalesAccounts } from '@/features/cash-counts/MissingSalesAccounts';
import { useCashCounts } from '@/features/cash-counts/use-cash-counts';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { useDateRangeParams } from '@/features/reports/use-date-range-params';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime, formatMoney } from '@/lib/format';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'pending', label: 'Waiting for approval' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

/** Every cashier's drawer counts against the cash the system expected; management reviews them. */
export function CashCountsPage() {
  const { user } = useAuth();
  const canReview = MANAGEMENT_ROLES.includes(user?.role);
  const { data: settings } = useSettings();
  const { page, filters, setPage, setFilters } = useDateRangeParams({ status: '' });
  // Waiting counts of every day, so yesterday's close can still be approved this morning.
  const waiting = filters.status === 'pending';
  const countsQuery = useCashCounts(
    waiting
      ? { page, status: filters.status }
      : { page, dateFrom: filters.dateFrom, dateTo: filters.dateTo, status: filters.status },
  );
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);

  const columns = [
    {
      id: 'period',
      header: 'Period',
      className: 'min-w-40 whitespace-normal text-muted-foreground',
      cell: ({ period }) => (
        <div className="grid">
          <span>{period.since ? formatDateTime(period.since, settings?.timezone) : 'First count'}</span>
          <span>to {formatDateTime(period.until, settings?.timezone)}</span>
        </div>
      ),
    },
    { id: 'cashier', header: 'Cashier', className: 'font-medium', cell: (count) => count.cashier.name },
    {
      id: 'expected',
      header: 'Expected',
      className: 'min-w-36 text-right tabular-nums',
      cell: ({ expected }) => (
        <div className="grid justify-items-end">
          <span>{money(expected.total)}</span>
          {expectedParts(expected)
            .filter(([, amount]) => amount !== 0)
            .map(([label, amount]) => (
              <span key={label} className="text-xs text-muted-foreground">
                {label} {money(amount)}
              </span>
            ))}
        </div>
      ),
    },
    {
      id: 'counted',
      header: 'Counted',
      className: 'min-w-32 text-right tabular-nums',
      cell: (count) => (
        <div className="grid justify-items-end">
          <span>{money(count.counted)}</span>
          {count.notes
            .filter((row) => row.count > 0)
            .map((row) => (
              <span key={row.value} className="text-xs text-muted-foreground">
                {row.count} × {money(row.value * 100)}
              </span>
            ))}
          {count.coins > 0 && (
            <span className="text-xs text-muted-foreground">Coins {money(count.coins)}</span>
          )}
        </div>
      ),
    },
    {
      id: 'difference',
      header: 'Short/Over',
      className: 'text-right font-medium tabular-nums',
      cell: (count) => (
        <CashDifference difference={count.difference} currencyLabel={settings?.currencyLabel} />
      ),
    },
    {
      id: 'retained',
      header: 'Kept in drawer',
      className: 'text-right tabular-nums',
      cell: (count) => money(count.retained),
    },
    {
      id: 'handedOver',
      header: 'Handed over',
      className: 'text-right tabular-nums',
      cell: (count) => money(count.handedOver),
    },
    {
      id: 'note',
      header: 'Note',
      className: 'min-w-32 whitespace-normal text-muted-foreground',
      cell: (count) => count.note || '-',
    },
    {
      id: 'status',
      header: 'Status',
      className: 'min-w-40 whitespace-normal',
      cell: (count) => <CashCountStatus count={count} />,
    },
    {
      id: 'sent',
      header: 'Sent to accounts',
      className: 'min-w-56 whitespace-normal',
      cell: (count) =>
        count.status === 'approved' ? (
          <CashPostings postings={count.postings} currencyLabel={settings?.currencyLabel} />
        ) : (
          '-'
        ),
    },
  ];
  if (canReview) {
    columns.push({
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (count) => {
        if (count.status !== 'pending') {
          return null;
        }
        // A manager's own count is reviewed by another manager or the owner.
        if (user.role !== 'super_admin' && count.cashier.id === user.id) {
          return <span className="text-sm text-muted-foreground">Your own count</span>;
        }
        return <CashCountActions count={count} currencyLabel={settings?.currencyLabel} />;
      },
    });
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Cash counts"
        description="Each count closes a cashier's period: what they counted against the float, cash sales, refunds and khata since their last count. Approving a count sends the handed-over cash and other takings to the money accounts."
      />
      {canReview && <MissingSalesAccounts methods={['cash']} />}

      <div className="flex flex-wrap items-end gap-3">
        {!waiting && (
          <DateRangeFilter dateFrom={filters.dateFrom} dateTo={filters.dateTo} onChange={setFilters} />
        )}
        <FilterSelect
          label="Filter by status"
          value={filters.status}
          options={STATUS_OPTIONS}
          onChange={(status) => setFilters({ status })}
          className="w-48"
        />
      </div>

      <DataTable
        caption="Cash counts"
        columns={columns}
        rows={countsQuery.data?.cashCounts}
        query={countsQuery}
        pagination={countsQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage={waiting ? 'No cash counts are waiting for approval.' : 'No cash counts on these days.'}
      />
    </div>
  );
}
