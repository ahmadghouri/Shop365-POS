import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import {
  ADJUSTMENT_REASON_LABELS,
  LOCATION_LABELS,
  MOVEMENT_TYPE_LABELS,
} from '@/features/inventory/inventory-labels';
import { useMovements } from '@/features/inventory/use-inventory';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { useSettings } from '@/features/settings/use-settings';
import { useListParams } from '@/hooks/use-list-params';
import { formatDateTime, formatQuantity } from '@/lib/format';
import { cn } from '@/lib/utils';

const FILTER_DEFAULTS = { productId: '', location: '', type: '', dateFrom: '', dateTo: '' };
const LOCATION_OPTIONS = [
  { value: '', label: 'Both locations' },
  ...Object.entries(LOCATION_LABELS).map(([value, label]) => ({ value, label })),
];
const TYPE_OPTIONS = [
  { value: '', label: 'All types' },
  ...Object.entries(MOVEMENT_TYPE_LABELS).map(([value, label]) => ({ value, label })),
];

/** The stock ledger: every change at each location with the balance after it. */
export function MovementsPage() {
  const { data: settings } = useSettings();
  const { page, filters, setPage, setFilters } = useListParams(FILTER_DEFAULTS);
  const { productId, location, type, dateFrom, dateTo } = filters;
  const movementsQuery = useMovements({ page, productId, location, type, dateFrom, dateTo });
  const movements = movementsQuery.data?.movements;

  const columns = [
    {
      id: 'date',
      header: 'Date',
      className: 'text-muted-foreground',
      cell: (movement) => formatDateTime(movement.createdAt, settings?.timezone),
    },
    {
      id: 'product',
      header: 'Product',
      className: 'min-w-32 font-medium whitespace-normal',
      cell: (movement) => movement.product.name,
    },
    { id: 'location', header: 'Location', cell: (movement) => LOCATION_LABELS[movement.location] },
    {
      id: 'type',
      header: 'Type',
      className: 'min-w-32 whitespace-normal',
      cell: (movement) => {
        const type = MOVEMENT_TYPE_LABELS[movement.type];
        const reason = ADJUSTMENT_REASON_LABELS[movement.reason];
        // "Opening stock" already names its type.
        return reason?.startsWith(type) ? reason : [type, reason].filter(Boolean).join(': ');
      },
    },
    {
      id: 'change',
      header: 'Change',
      className: 'text-right tabular-nums',
      cell: (movement) => (
        <span className={cn(movement.quantity < 0 ? 'text-destructive' : 'text-success')}>
          {movement.quantity > 0 && '+'}
          {formatQuantity(movement.quantity, movement.product.unitType)}
        </span>
      ),
    },
    {
      id: 'balance',
      header: 'Balance',
      className: 'text-right tabular-nums',
      cell: (movement) => formatQuantity(movement.balanceAfter, movement.product.unitType),
    },
    {
      id: 'by',
      header: 'By',
      className: 'hidden pl-6 lg:table-cell',
      cell: (movement) => movement.createdBy.name ?? '-',
    },
    {
      id: 'note',
      header: 'Note',
      className: 'hidden max-w-60 truncate lg:table-cell',
      cell: (movement) => movement.note || '-',
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Stock movements"
        description="Every stock change: purchases, transfers, sales, returns and adjustments."
      />

      <div className="flex flex-wrap items-end gap-3">
        <FilterSelect
          label="Filter by location"
          value={filters.location}
          options={LOCATION_OPTIONS}
          onChange={(location) => setFilters({ location })}
        />
        <FilterSelect
          label="Filter by type"
          value={filters.type}
          options={TYPE_OPTIONS}
          onChange={(type) => setFilters({ type })}
          className="w-44"
        />
        <DateRangeFilter
          dateFrom={filters.dateFrom}
          dateTo={filters.dateTo}
          onChange={setFilters}
        />
        {filters.productId && (
          <Button variant="outline" onClick={() => setFilters({ productId: '' })}>
            <X aria-hidden="true" />
            Show all products
          </Button>
        )}
      </div>

      {filters.productId && movements?.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Showing movements of {movements[0].product.name}.
        </p>
      )}

      <DataTable
        caption="Stock movements"
        columns={columns}
        rows={movements}
        query={movementsQuery}
        pagination={movementsQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="No stock movements match your filters."
      />
    </div>
  );
}
