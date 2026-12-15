import { useState } from 'react';
import { Link } from 'react-router';
import { ListChecks } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { NewCountDialog } from '@/features/inventory/NewCountDialog';
import { useStockCounts } from '@/features/inventory/use-inventory';
import { useSettings } from '@/features/settings/use-settings';
import { useListParams } from '@/hooks/use-list-params';
import { formatDateTime, formatMoney } from '@/lib/format';

const FILTER_DEFAULTS = { status: '' };
const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'open', label: 'Open' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

/** Stock count sessions: open counts to continue and completed counts with their variance. */
export function StockCountsPage() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const { page, filters, setPage, setFilters } = useListParams(FILTER_DEFAULTS);
  const countsQuery = useStockCounts({ page, status: filters.status });
  const [creating, setCreating] = useState(false);

  const columns = [
    {
      id: 'number',
      header: 'Count',
      className: 'font-medium',
      cell: (count) => <Link to={`/inventory/counts/${count.id}`}>{count.countNumber}</Link>,
    },
    {
      id: 'date',
      header: 'Started',
      className: 'text-muted-foreground',
      cell: (count) => formatDateTime(count.createdAt, settings?.timezone),
    },
    {
      id: 'location',
      header: 'Location',
      cell: (count) =>
        [LOCATION_LABELS[count.location], count.category?.name].filter(Boolean).join(' · '),
    },
    {
      id: 'counted',
      header: 'Counted',
      className: 'tabular-nums',
      cell: (count) => `${count.summary.countedCount} of ${count.summary.itemCount}`,
    },
    ...(can(user, 'reports')
      ? [
          {
            id: 'variance',
            header: 'Variance',
            className: 'text-right tabular-nums',
            cell: (count) =>
              count.status === 'completed'
                ? `${count.summary.netValue > 0 ? '+' : ''}${formatMoney(count.summary.netValue, settings?.currencyLabel)}`
                : '-',
          },
        ]
      : []),
    {
      id: 'status',
      header: 'Status',
      className: 'pl-6',
      cell: (count) => <StatusBadge status={count.status} />,
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Stock counts"
        description="Count the shelves, then correct stock to what is really there."
        actions={
          can(user, 'stock') && (
            <Button onClick={() => setCreating(true)}>
              <ListChecks aria-hidden="true" />
              New count
            </Button>
          )
        }
      />

      <FilterSelect
        label="Filter by status"
        value={filters.status}
        options={STATUS_OPTIONS}
        onChange={(status) => setFilters({ status })}
      />

      <DataTable
        caption="Stock counts"
        columns={columns}
        rows={countsQuery.data?.counts}
        getRowHref={(count) => `/inventory/counts/${count.id}`}
        query={countsQuery}
        pagination={countsQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="No stock counts yet."
      />

      {creating && <NewCountDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
