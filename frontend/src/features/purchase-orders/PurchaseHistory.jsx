import { useState } from 'react';
import { History } from 'lucide-react';
import { DataTable } from '@/components/data-table/DataTable';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatRate } from '@/features/pos/pos-format';
import { useSettings } from '@/features/settings/use-settings';
import { formatDate, formatMoney, formatQuantity } from '@/lib/format';
import { usePurchaseHistory } from './use-purchase-orders';

function historyColumns(currencyLabel, timeZone) {
  return [
    {
      id: 'date',
      header: 'Received',
      cell: (purchase) => formatDate(purchase.receivedAt, timeZone),
    },
    {
      id: 'supplier',
      header: 'Supplier',
      cell: (purchase) => (
        <>
          <span className="block font-medium">{purchase.supplier.name}</span>
          <span className="text-xs text-muted-foreground">{purchase.poNumber}</span>
        </>
      ),
    },
    {
      id: 'quantity',
      header: 'Bought',
      className: 'text-right',
      cell: (purchase) => (
        <>
          <span className="block">{formatQuantity(purchase.quantity, purchase.unitType)}</span>
          {purchase.unitLabel && (
            <span className="block text-xs text-muted-foreground">{purchase.unitLabel}</span>
          )}
          {purchase.kaatQuantity > 0 && (
            <span className="text-xs text-muted-foreground">
              Kaat {formatQuantity(purchase.kaatQuantity, purchase.unitType)}
            </span>
          )}
        </>
      ),
    },
    {
      id: 'cost',
      header: 'Cost',
      className: 'text-right',
      cell: (purchase) => (
        <span className="font-medium">
          {formatRate(purchase.unitCost, purchase.unitType, currencyLabel)}
        </span>
      ),
    },
    {
      id: 'total',
      header: 'Total',
      className: 'text-right',
      cell: (purchase) => (
        <>
          <span className="block">{formatMoney(purchase.total, currencyLabel)}</span>
          {purchase.taxAmount > 0 && (
            <span className="text-xs text-muted-foreground">
              + {formatMoney(purchase.taxAmount, currencyLabel)} tax
            </span>
          )}
          {purchase.discountAmount > 0 && (
            <span className="text-xs text-muted-foreground">
              - {formatMoney(purchase.discountAmount, currencyLabel)} discount
            </span>
          )}
        </>
      ),
    },
  ];
}

/** Every delivered purchase of one product, newest first, as the supplier billed it. */
function PurchaseHistoryDialog({ product, onClose }) {
  const { data: settings } = useSettings();
  const [page, setPage] = useState(1);
  const query = usePurchaseHistory(product.id, page);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader className="pr-6">
          <DialogTitle>Purchase history: {product.name}</DialogTitle>
          <DialogDescription>
            What each supplier billed, newest first. Cost is before tax.
          </DialogDescription>
        </DialogHeader>
        <DataTable
          columns={historyColumns(settings?.currencyLabel, settings?.timezone)}
          rows={query.data?.purchases}
          getRowId={(purchase) => purchase.lineId}
          query={query}
          pagination={query.data?.pagination}
          onPageChange={setPage}
          emptyMessage="Not bought yet."
        />
      </DialogContent>
    </Dialog>
  );
}

/**
 * The "Last cost" cell: the newest purchase's cost and date, and a History button for every
 * purchase. `purchase` is undefined while unknown and null when the product was never bought.
 */
export function LastPurchase({ product, purchase }) {
  const { data: settings } = useSettings();
  const [open, setOpen] = useState(false);

  if (purchase === undefined) {
    return null;
  }
  if (purchase === null) {
    return <span className="text-xs text-muted-foreground">Not bought before</span>;
  }
  return (
    <>
      <span className="block font-medium tabular-nums">
        {formatRate(purchase.unitCost, purchase.unitType, settings?.currencyLabel)}
      </span>
      <span className="block text-xs text-muted-foreground">
        {formatDate(purchase.receivedAt, settings?.timezone)}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-2 h-7 text-xs"
        aria-label={`Purchase history of ${product.name}`}
        onClick={() => setOpen(true)}
      >
        <History aria-hidden="true" className="size-3.5" />
        History
      </Button>
      {open && <PurchaseHistoryDialog product={product} onClose={() => setOpen(false)} />}
    </>
  );
}
