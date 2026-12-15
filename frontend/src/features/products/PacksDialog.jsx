import { useState } from 'react';
import { DataTable } from '@/components/data-table/DataTable';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { monthStart, todayIn } from '@/features/reports/use-date-range-params';
import { useSettings } from '@/features/settings/use-settings';
import { formatQuantity } from '@/lib/format';
import { useProductPacks } from './use-products';

// A pack bought in a part quantity (18 pcs of a "Carton of 12") counts as 1.5 packs.
const countFormatter = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 2 });

function packColumns(unitType) {
  // Packs count in packs; the "No pack" row (no `unitId`) counts in kg, L or pieces.
  const count = (field) => (row) =>
    row.unitId ? countFormatter.format(row[field]) : formatQuantity(row[field], unitType);
  return [
    { id: 'pack', header: 'Pack', className: 'font-medium', cell: (row) => row.label },
    { id: 'barcode', header: 'Barcode', cell: (row) => row.barcode ?? '-' },
    { id: 'bought', header: 'Bought', className: 'text-right tabular-nums', cell: count('bought') },
    { id: 'sold', header: 'Sold', className: 'text-right tabular-nums', cell: count('sold') },
    {
      id: 'returned',
      header: 'Returned',
      className: 'text-right tabular-nums',
      cell: count('returned'),
    },
    {
      id: 'left',
      header: 'Left (estimate)',
      className: 'text-right font-medium tabular-nums',
      cell: count('left'),
    },
  ];
}

/** Bought, sold, returned and left per pack of one product, this month by default. */
export function PacksDialog({ product, onClose }) {
  const { data: settings } = useSettings();
  const [range, setRange] = useState(() => {
    const today = todayIn(settings?.timezone);
    return { dateFrom: monthStart(today), dateTo: today };
  });
  const query = useProductPacks(product.id, range);
  const { data } = query;
  const quantity = (base) => formatQuantity(base, product.unitType);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader className="pr-6">
          <DialogTitle>Packs: {product.name}</DialogTitle>
          <DialogDescription>
            How many of each pack came in, were sold and came back in the chosen dates. All packs
            share one stock and one cost.
          </DialogDescription>
        </DialogHeader>
        <DateRangeFilter
          dateFrom={range.dateFrom}
          dateTo={range.dateTo}
          onChange={(changes) => setRange((current) => ({ ...current, ...changes }))}
        />
        <DataTable
          caption={`Packs of ${product.name}`}
          columns={packColumns(product.unitType)}
          rows={data?.packs}
          getRowId={(row) => row.unitId ?? 'no-pack'}
          query={query}
        />
        {data && (
          <p className="text-sm">
            Total stock now: {quantity(data.shopQuantity)} in the shop +{' '}
            {quantity(data.warehouseQuantity)} in the warehouse ={' '}
            <span className="font-medium">
              {quantity(data.shopQuantity + data.warehouseQuantity)}
            </span>
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          &quot;Left&quot; is bought - sold + returned for the chosen dates, so damage, stock counts
          and adjustments only show in the total stock.
        </p>
      </DialogContent>
    </Dialog>
  );
}
