import { useState } from 'react';
import { Link } from 'react-router';
import { PackageX } from 'lucide-react';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/auth-context';
import { MANAGEMENT_ROLES, can } from '@/features/auth/roles';
import { useSettings } from '@/features/settings/use-settings';
import { useWriteOffs } from '@/features/write-offs/use-write-offs';
import { WriteOffFormDialog } from '@/features/write-offs/WriteOffFormDialog';
import { WRITE_OFF_REASON_LABELS, writeOffBadge } from '@/features/write-offs/write-off-labels';
import { useListParams } from '@/hooks/use-list-params';
import { formatDateTime, formatMoney, formatQuantity } from '@/lib/format';

const FILTER_DEFAULTS = { status: '' };
const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'pending', label: 'Waiting for approval' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'reversed', label: 'Reversed' },
];

/** "Daal Mash 500 g, Soap 2 pcs" for the first items, with how many more. */
function itemsSummary(items) {
  const shown = items
    .slice(0, 2)
    .map((item) => `${item.productName} ${formatQuantity(item.quantity, item.unitType)}`);
  const more = items.length - shown.length;
  return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(', ');
}

/** Distinct reasons of a write-off's items, such as "Damage, Expired". */
const reasonsOf = (items) =>
  [...new Set(items.map((item) => WRITE_OFF_REASON_LABELS[item.reason]))].join(', ');

/** Dead, damaged and expired stock: requests waiting for approval and the ones decided. */
export function WriteOffsPage() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const { page, filters, setPage, setFilters } = useListParams(FILTER_DEFAULTS);
  const writeOffsQuery = useWriteOffs({ page, status: filters.status });
  const [creating, setCreating] = useState(false);
  const isManagement = MANAGEMENT_ROLES.includes(user.role);

  const columns = [
    {
      id: 'number',
      header: 'Write-off',
      className: 'font-medium',
      cell: (writeOff) => (
        <Link to={`/inventory/write-offs/${writeOff.id}`}>{writeOff.writeOffNumber}</Link>
      ),
    },
    {
      id: 'date',
      header: 'Asked',
      className: 'text-muted-foreground',
      cell: (writeOff) => formatDateTime(writeOff.createdAt, settings?.timezone),
    },
    ...(isManagement
      ? [{ id: 'by', header: 'By', cell: (writeOff) => writeOff.createdBy.name }]
      : []),
    { id: 'reason', header: 'Reason', cell: (writeOff) => reasonsOf(writeOff.items) },
    {
      id: 'items',
      header: 'Items',
      className: 'min-w-48 whitespace-normal',
      cell: (writeOff) => itemsSummary(writeOff.items),
    },
    ...(can(user, 'reports')
      ? [
          {
            id: 'loss',
            header: 'Loss at cost',
            className: 'text-right tabular-nums',
            // A reversed write-off is no longer a loss.
            cell: (writeOff) =>
              Number.isFinite(writeOff.totalCost) && writeOff.status !== 'reversed'
                ? formatMoney(writeOff.totalCost, settings?.currencyLabel)
                : '-',
          },
        ]
      : []),
    {
      id: 'status',
      header: 'Status',
      className: 'pl-6',
      cell: (writeOff) => <StatusBadge status={writeOffBadge(writeOff.status)} />,
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Write-offs"
        description={
          isManagement
            ? 'Dead, damaged and expired stock. Stock goes out only when a manager or the owner approves; a manager never approves their own.'
            : 'Report dead, damaged or expired stock. A manager or the owner approves it before the stock changes.'
        }
        actions={
          <Button onClick={() => setCreating(true)}>
            <PackageX aria-hidden="true" />
            New write-off
          </Button>
        }
      />

      <FilterSelect
        label="Filter by status"
        value={filters.status}
        options={STATUS_OPTIONS}
        onChange={(status) => setFilters({ status })}
      />

      <DataTable
        caption="Write-offs"
        columns={columns}
        rows={writeOffsQuery.data?.writeOffs}
        getRowHref={(writeOff) => `/inventory/write-offs/${writeOff.id}`}
        query={writeOffsQuery}
        pagination={writeOffsQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="No write-offs yet."
      />

      {creating && <WriteOffFormDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
