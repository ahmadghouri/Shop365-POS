import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { Input } from '@/components/ui/input';
import {
  ACTION_LABELS,
  ENTITY_TYPE_LABELS,
  formatChange,
  humanize,
} from '@/features/audit-log/audit-labels';
import { useAuditLogs } from '@/features/audit-log/use-audit-logs';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { useSettings } from '@/features/settings/use-settings';
import { useStaffList } from '@/features/staff/use-staff';
import { useListParams } from '@/hooks/use-list-params';
import { formatDateTime } from '@/lib/format';

const FILTER_DEFAULTS = { actorId: '', entityType: '', action: '', dateFrom: '', dateTo: '' };
const STAFF_LIMIT = 100;
const ACTION_OPTIONS = [
  { value: '', label: 'All actions' },
  ...Object.entries(ACTION_LABELS).map(([value, label]) => ({ value, label })),
];
const TYPE_OPTIONS = [
  { value: '', label: 'All items' },
  ...Object.entries(ENTITY_TYPE_LABELS).map(([value, label]) => ({ value, label })),
];

/** Who changed what and when: prices, stock, purchasing, sales, staff and settings. */
export function AuditLogPage() {
  const { data: settings } = useSettings();
  const { page, filters, searchInput, setSearchInput, setPage, setFilters } =
    useListParams(FILTER_DEFAULTS);
  const logsQuery = useAuditLogs({ page, ...filters });
  const { data: staff } = useStaffList({ limit: STAFF_LIMIT });
  const actorOptions = [
    { value: '', label: 'All staff' },
    ...(staff?.users ?? []).map((user) => ({ value: user.id, label: user.name })),
  ];

  const columns = [
    {
      id: 'when',
      header: 'When',
      className: 'text-muted-foreground',
      cell: (entry) => formatDateTime(entry.createdAt, settings?.timezone),
    },
    { id: 'who', header: 'Who', className: 'font-medium', cell: (entry) => entry.actor.name },
    { id: 'what', header: 'What', cell: (entry) => ACTION_LABELS[entry.action] ?? entry.action },
    {
      id: 'item',
      header: 'Item',
      className: 'min-w-32 whitespace-normal',
      cell: (entry) => (
        <div className="grid">
          <span>{entry.entityLabel || '-'}</span>
          <span className="text-xs text-muted-foreground">
            {ENTITY_TYPE_LABELS[entry.entityType] ?? humanize(entry.entityType)}
          </span>
        </div>
      ),
    },
    {
      id: 'changes',
      header: 'Changes',
      className: 'min-w-48 whitespace-normal',
      cell: (entry) =>
        entry.changes.length === 0 ? (
          '-'
        ) : (
          <ul className="grid gap-0.5">
            {entry.changes.map((change) => (
              <li key={change.field}>
                {formatChange(change, settings?.currencyLabel, entry.action)}
              </li>
            ))}
          </ul>
        ),
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Audit log"
        description="Every important change in the shop: who made it, what changed and when."
      />

      <div className="flex flex-wrap items-end gap-3">
        <Input
          type="search"
          className="min-w-60 flex-1"
          placeholder="Search by item name or number"
          aria-label="Search the audit log"
          maxLength={80}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <FilterSelect
          label="Filter by staff"
          value={filters.actorId}
          options={actorOptions}
          onChange={(actorId) => setFilters({ actorId })}
        />
        <FilterSelect
          label="Filter by item"
          value={filters.entityType}
          options={TYPE_OPTIONS}
          onChange={(entityType) => setFilters({ entityType })}
        />
        <FilterSelect
          label="Filter by action"
          value={filters.action}
          options={ACTION_OPTIONS}
          onChange={(action) => setFilters({ action })}
          className="w-52"
        />
        <DateRangeFilter dateFrom={filters.dateFrom} dateTo={filters.dateTo} onChange={setFilters} />
      </div>

      <DataTable
        caption="Audit log"
        columns={columns}
        rows={logsQuery.data?.entries}
        query={logsQuery}
        pagination={logsQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="No changes match your filters."
      />
    </div>
  );
}
