import { useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { TransferFormDialog } from '@/features/inventory/TransferFormDialog';
import { useTransfers } from '@/features/inventory/use-inventory';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { useSettings } from '@/features/settings/use-settings';
import { useListParams } from '@/hooks/use-list-params';
import { formatDateTime, formatQuantity } from '@/lib/format';

const FILTER_DEFAULTS = { from: '', dateFrom: '', dateTo: '' };
const DIRECTION_OPTIONS = [
  { value: '', label: 'Both directions' },
  { value: 'warehouse', label: 'Warehouse to shop' },
  { value: 'shop', label: 'Shop to warehouse' },
];

/** Stock moved between the warehouse and the shop, and a form to move more. */
export function TransfersPage() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const { page, filters, setPage, setFilters } = useListParams(FILTER_DEFAULTS);
  const { from, dateFrom, dateTo } = filters;
  const transfersQuery = useTransfers({ page, from, dateFrom, dateTo });
  const [creating, setCreating] = useState(false);

  const columns = [
    {
      id: 'number',
      header: 'Transfer',
      className: 'font-medium',
      cell: (transfer) => transfer.transferNumber,
    },
    {
      id: 'date',
      header: 'Date',
      className: 'text-muted-foreground',
      cell: (transfer) => formatDateTime(transfer.createdAt, settings?.timezone),
    },
    {
      id: 'direction',
      header: 'Direction',
      cell: (transfer) => `${LOCATION_LABELS[transfer.from]} → ${LOCATION_LABELS[transfer.to]}`,
    },
    {
      id: 'items',
      header: 'Items',
      className: 'min-w-60 whitespace-normal',
      cell: (transfer) =>
        transfer.items
          .map((item) => `${item.productName} ${formatQuantity(item.quantity, item.unitType)}`)
          .join(', '),
    },
    {
      id: 'by',
      header: 'By',
      className: 'hidden md:table-cell',
      cell: (transfer) => transfer.createdBy.name,
    },
    {
      id: 'note',
      header: 'Note',
      className: 'hidden max-w-60 truncate lg:table-cell',
      cell: (transfer) => transfer.note || '-',
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Transfers"
        description="Move stock between the warehouse and the shop."
        actions={
          can(user, 'transfers') && (
            <Button onClick={() => setCreating(true)}>
              <ArrowRightLeft aria-hidden="true" />
              New transfer
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-end gap-3">
        <FilterSelect
          label="Filter by direction"
          value={filters.from}
          options={DIRECTION_OPTIONS}
          onChange={(value) => setFilters({ from: value })}
          className="w-48"
        />
        <DateRangeFilter dateFrom={dateFrom} dateTo={dateTo} onChange={setFilters} />
      </div>

      <DataTable
        caption="Transfers"
        columns={columns}
        rows={transfersQuery.data?.transfers}
        query={transfersQuery}
        pagination={transfersQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="No transfers match your filters."
      />

      {creating && <TransferFormDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
