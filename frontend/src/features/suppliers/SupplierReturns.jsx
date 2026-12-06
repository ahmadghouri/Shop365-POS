import { useEffect, useRef, useState } from 'react';
import { PackageMinus, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table/DataTable';
import { PrintArea } from '@/components/PrintArea';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime, formatMoney, formatQuantity } from '@/lib/format';
import { DebitNote } from './DebitNote';
import { ReturnItemsDialog } from './ReturnItemsDialog';
import { useSupplierReturns } from './use-suppliers';

/** Puts the debit note in the print area and opens the print dialog once. */
function PrintDebitNote({ supplierReturn, settings }) {
  // StrictMode runs effects twice in development; the ref keeps it to one print dialog.
  const printed = useRef(false);

  useEffect(() => {
    if (!printed.current) {
      printed.current = true;
      window.print();
    }
  }, []);

  return (
    <PrintArea>
      <DebitNote supplierReturn={supplierReturn} settings={settings} />
    </PrintArea>
  );
}

/** Goods returned to `supplier`, with "Return items" and a printable debit note per return. */
export function SupplierReturns({ supplier }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const [page, setPage] = useState(1);
  const returnsQuery = useSupplierReturns(supplier.id, { page });
  const [recording, setRecording] = useState(false);
  // `{ supplierReturn, key }`; a new key prints again.
  const [printing, setPrinting] = useState(null);

  const columns = [
    { id: 'number', header: 'Return', className: 'font-medium', cell: (row) => row.returnNumber },
    {
      id: 'date',
      header: 'Date',
      className: 'text-muted-foreground',
      cell: (row) => formatDateTime(row.createdAt, settings?.timezone),
    },
    { id: 'from', header: 'From', cell: (row) => LOCATION_LABELS[row.location] },
    {
      id: 'items',
      header: 'Items',
      className: 'min-w-60 whitespace-normal',
      cell: (row) =>
        row.items
          // A no-break space keeps "2 pcs" on one line when the cell wraps.
          .map(
            (item) =>
              `${item.productName} ${formatQuantity(item.quantity, item.unitType).replaceAll(' ', ' ')}`,
          )
          .join(', '),
    },
    {
      id: 'total',
      header: 'Total',
      className: 'text-right tabular-nums',
      cell: (row) => formatMoney(row.total, settings?.currencyLabel),
    },
    {
      id: 'reason',
      header: 'Reason',
      className: 'hidden max-w-60 truncate pl-6 lg:table-cell',
      // The title shows a long reason that the cell cuts off.
      cell: (row) => <span title={row.reason || undefined}>{row.reason || '-'}</span>,
    },
    {
      id: 'print',
      header: <span className="sr-only">Print</span>,
      className: 'text-right',
      cell: (row) => (
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Print debit note ${row.returnNumber}`}
          onClick={() => setPrinting({ supplierReturn: row, key: Date.now() })}
        >
          <Printer aria-hidden="true" />
          Print
        </Button>
      ),
    },
  ];

  return (
    <div className="grid gap-4">
      {/* A return lowers what we owe, so it needs the payments switch too. */}
      {can(user, 'purchaseOrders') && can(user, 'supplierPayments') && (
        <Button className="w-fit" onClick={() => setRecording(true)}>
          <PackageMinus aria-hidden="true" />
          Return items
        </Button>
      )}
      <DataTable
        caption="Returns"
        columns={columns}
        rows={returnsQuery.data?.returns}
        query={returnsQuery}
        pagination={returnsQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="No returns to this supplier yet."
      />
      {recording && <ReturnItemsDialog supplier={supplier} onClose={() => setRecording(false)} />}
      {printing && (
        <PrintDebitNote
          key={printing.key}
          supplierReturn={printing.supplierReturn}
          settings={settings}
        />
      )}
    </div>
  );
}
