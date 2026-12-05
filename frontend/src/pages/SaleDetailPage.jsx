import { useState } from 'react';
import { useParams } from 'react-router';
import { Ban, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table/DataTable';
import { DetailList } from '@/components/DetailList';
import { PageHeader } from '@/components/PageHeader';
import { QueryState } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { MANAGEMENT_ROLES } from '@/features/auth/roles';
import { formatSoldAmount } from '@/features/pos/pos-format';
import { PrintReceiptButton } from '@/features/pos/Receipt';
import { ReturnSaleDialog } from '@/features/sales/ReturnSaleDialog';
import { formatLineQuantity, returnableQuantity } from '@/features/sales/sale-lines';
import { useSale } from '@/features/sales/use-sales';
import { VoidSaleDialog } from '@/features/sales/VoidSaleDialog';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime, formatMoney } from '@/lib/format';

const DIALOGS = { void: VoidSaleDialog, return: ReturnSaleDialog };

function SaleDetail({ sale }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const [dialog, setDialog] = useState(null);
  const Dialog = dialog && DIALOGS[dialog];
  const isManager = MANAGEMENT_ROLES.includes(user.role);
  const isCompleted = sale.status === 'completed';
  const itemsById = new Map(sale.items.map((item) => [item.id, item]));

  const columns = [
    {
      id: 'item',
      header: 'Item',
      className: 'font-medium whitespace-normal',
      cell: (item) => [item.name, item.unitLabel].filter(Boolean).join(' '),
    },
    {
      id: 'amount',
      header: 'Amount',
      className: 'tabular-nums',
      cell: (item) => formatSoldAmount(item, settings?.currencyLabel),
    },
    {
      id: 'returned',
      header: 'Returned',
      className: 'tabular-nums',
      cell: (item) =>
        item.returnedQuantity ? formatLineQuantity(item, item.returnedQuantity) : '-',
    },
    {
      id: 'total',
      header: 'Total',
      className: 'text-right tabular-nums',
      cell: (item) => money(item.lineTotal),
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {sale.invoiceNo}
            <StatusBadge status={sale.status} />
          </span>
        }
        actions={
          <>
            {isManager && isCompleted && sale.returns.length === 0 && (
              <Button variant="outline" onClick={() => setDialog('void')}>
                <Ban aria-hidden="true" />
                Void sale
              </Button>
            )}
            {isManager &&
              isCompleted &&
              sale.items.some((item) => returnableQuantity(item) > 0) && (
              <Button variant="outline" onClick={() => setDialog('return')}>
                <Undo2 aria-hidden="true" />
                Return items
              </Button>
            )}
            <PrintReceiptButton sale={sale} settings={settings} variant="default" />
          </>
        }
      />

      <DetailList
        items={[
          ['Date', formatDateTime(sale.createdAt, settings?.timezone)],
          ['Cashier', sale.cashier.name],
          ['Subtotal', money(sale.subtotal)],
          ['Discount', sale.discount > 0 && money(sale.discount)],
          ['Round off', sale.roundOff !== 0 && money(sale.roundOff)],
          ['Total', money(sale.total)],
          ['Cash received', money(sale.cashReceived)],
          ['Change', money(sale.change)],
          [
            'Voided',
            sale.void &&
              `${formatDateTime(sale.void.at, settings?.timezone)} by ${sale.void.by.name}: ` +
                sale.void.reason,
          ],
        ]}
      />

      <DataTable caption="Sold items" columns={columns} rows={sale.items} />

      {sale.returns.length > 0 && (
        <section className="grid gap-3" aria-labelledby="sale-returns">
          <h2 id="sale-returns" className="text-lg font-semibold">
            Returns
          </h2>
          <ul className="grid gap-3">
            {sale.returns.map((saleReturn) => (
              <li key={saleReturn.id} className="grid gap-1 rounded-md border p-3">
                <span className="font-medium">
                  Refund {money(saleReturn.refundTotal)} ·{' '}
                  {formatDateTime(saleReturn.createdAt, settings?.timezone)} by{' '}
                  {saleReturn.createdBy.name}
                </span>
                <span className="text-sm text-muted-foreground">{saleReturn.reason}</span>
                <span className="text-sm">
                  {saleReturn.items
                    .map((item) => {
                      const line = itemsById.get(item.lineId);
                      const restock = item.restock ? '' : ' (not restocked)';
                      const quantity = formatLineQuantity(line, item.quantity);
                      return `${line.name} ${quantity}${restock}`;
                    })
                    .join(', ')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {Dialog && <Dialog sale={sale} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** One sale with its receipt; managers can void it or record a return. */
export function SaleDetailPage() {
  const { saleId } = useParams();
  const saleQuery = useSale(saleId);

  return <QueryState query={saleQuery}>{(sale) => <SaleDetail sale={sale} />}</QueryState>;
}
