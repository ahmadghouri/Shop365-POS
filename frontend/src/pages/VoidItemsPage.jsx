import { Link } from 'react-router';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { useDateRangeParams } from '@/features/reports/use-date-range-params';
import { useSettings } from '@/features/settings/use-settings';
import { useVoidItems } from '@/features/void-items/use-void-items';
import { formatDateTime, formatMoney, formatQuantity } from '@/lib/format';

const KIND_LABELS = {
  removed: 'Item removed',
  reduced: 'Quantity lowered',
  cleared: 'Bill cleared',
  heldDeleted: 'Held bill deleted',
};

const itemsText = (count) => `${count} ${count === 1 ? 'item' : 'items'}`;

/** "2 × 500 g (1 kg)" for units, "750 g" or "3 pcs" for the rest. */
function quantityText(item) {
  const total = formatQuantity(item.quantity, item.unitType);
  return item.count ? `${item.count} × ${item.unitLabel ?? 'unit'} (${total})` : total;
}

/**
 * Items taken off bills at the till before payment, for spotting a cashier who scans an item,
 * takes the money and removes it. A void on a bill that was still sold is the one to check.
 */
export function VoidItemsPage() {
  const { data: settings } = useSettings();
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const { page, filters, setPage, setFilters } = useDateRangeParams({ cashierId: '' });
  const voidsQuery = useVoidItems({
    page,
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
    cashierId: filters.cashierId || undefined,
  });
  const byCashier = voidsQuery.data?.byCashier ?? [];
  const cashierOptions = [
    { value: '', label: 'All cashiers' },
    ...byCashier.map((row) => ({ value: row.cashier.id, label: row.cashier.name })),
  ];

  const columns = [
    {
      id: 'time',
      header: 'Time',
      className: 'text-muted-foreground',
      cell: (item) => formatDateTime(item.voidedAt, settings?.timezone),
    },
    {
      id: 'cashier',
      header: 'Cashier',
      className: 'font-medium',
      cell: (item) => item.cashier.name,
    },
    {
      id: 'item',
      header: 'Item',
      className: 'min-w-40 whitespace-normal',
      cell: (item) => item.productName,
    },
    {
      id: 'quantity',
      header: 'Quantity',
      className: 'tabular-nums',
      cell: quantityText,
    },
    {
      id: 'amount',
      header: 'Value',
      className: 'text-right tabular-nums',
      cell: (item) => money(item.amount),
    },
    { id: 'kind', header: 'How', cell: (item) => KIND_LABELS[item.kind] },
    {
      id: 'bill',
      header: 'Bill',
      className: 'whitespace-normal',
      cell: (item) =>
        item.invoiceNo ? (
          <span className="text-destructive">
            Still sold as{' '}
            <Link
              to={`/sales?search=${encodeURIComponent(item.invoiceNo)}`}
              className="font-medium underline-offset-4 hover:underline"
            >
              {item.invoiceNo}
            </Link>
          </span>
        ) : (
          <span className="text-muted-foreground">Not sold</span>
        ),
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Void items"
        description="Items taken off a bill at the till before payment: removed, quantity lowered, bill cleared or a held bill deleted. Many voids, or a void on a bill that was still sold, are worth a look."
      />

      <div className="flex flex-wrap items-end gap-3">
        <DateRangeFilter
          dateFrom={filters.dateFrom}
          dateTo={filters.dateTo}
          onChange={setFilters}
        />
        <FilterSelect
          label="Filter by cashier"
          value={filters.cashierId}
          options={cashierOptions}
          onChange={(cashierId) => setFilters({ cashierId })}
          className="w-48"
        />
      </div>

      {byCashier.length > 0 && (
        <section aria-label="Voids by cashier" className="flex flex-wrap gap-3">
          {byCashier.map((row) => (
            <div
              key={row.cashier.id}
              className="grid gap-1 rounded-lg border bg-background px-4 py-3"
            >
              <span className="text-sm text-muted-foreground">{row.cashier.name}</span>
              <span className="font-semibold tabular-nums">{money(row.amount)}</span>
              <span className="text-xs text-muted-foreground">{itemsText(row.count)}</span>
            </div>
          ))}
        </section>
      )}

      <DataTable
        caption="Void items"
        columns={columns}
        rows={voidsQuery.data?.voidItems}
        query={voidsQuery}
        pagination={voidsQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="No items were voided on these days."
      />
    </div>
  );
}
