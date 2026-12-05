import { Link, useParams, useSearchParams } from 'react-router';
import { PackageCheck, Pencil, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/data-table/DataTable';
import { DetailList } from '@/components/DetailList';
import { PageHeader } from '@/components/PageHeader';
import { QueryState } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { formatRate } from '@/features/pos/pos-format';
import { ReceiveDialog } from '@/features/purchase-orders/ReceiveDialog';
import { usePurchaseOrder } from '@/features/purchase-orders/use-purchase-orders';
import { RECEIVABLE_STATUSES, useStatusChange } from '@/features/purchase-orders/use-status-change';
import { useSettings } from '@/features/settings/use-settings';
import { formatDate, formatDateTime, formatMoney, formatQuantity } from '@/lib/format';
import { lineTotal } from '@/lib/pricing';

function PurchaseOrderDetail({ order }) {
  const { data: settings } = useSettings();
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const timeZone = settings?.timezone;
  const [searchParams, setSearchParams] = useSearchParams();
  const statusChange = useStatusChange();
  const changing = statusChange.pendingId === order.id;
  const isReceived = order.status === 'received';
  const canReceive = RECEIVABLE_STATUSES.includes(order.status);
  // `?receive=1` opens the receive dialog, so direct stock-in lands here ready to receive.
  const receiving = canReceive && searchParams.get('receive') === '1';
  const setReceiving = (open) => setSearchParams(open ? { receive: '1' } : {}, { replace: true });

  const columns = [
    {
      id: 'product',
      header: 'Product',
      className: 'min-w-40 font-medium whitespace-normal',
      cell: (item) => item.productName,
    },
    { id: 'to', header: 'To', cell: (item) => LOCATION_LABELS[item.location] },
    {
      id: 'ordered',
      header: 'Ordered',
      className: 'text-right tabular-nums',
      cell: (item) => formatQuantity(item.quantity, item.unitType),
    },
    {
      id: 'cost',
      header: 'Cost',
      className: 'text-right tabular-nums',
      cell: (item) =>
        formatRate(
          isReceived ? item.receivedUnitCost : item.unitCost,
          item.unitType,
          settings?.currencyLabel,
        ),
    },
    ...(isReceived
      ? [
          {
            id: 'received',
            header: 'Received',
            className: 'text-right tabular-nums',
            cell: (item) => formatQuantity(item.receivedQuantity, item.unitType),
          },
          {
            id: 'expiry',
            header: 'Expiry',
            cell: (item) => formatDate(item.expiryDate, 'UTC') || '-',
          },
        ]
      : []),
    {
      id: 'total',
      header: 'Total',
      className: 'text-right tabular-nums',
      cell: (item) =>
        money(
          isReceived
            ? lineTotal(item.receivedQuantity, item.receivedUnitCost, item.unitType)
            : lineTotal(item.quantity, item.unitCost, item.unitType),
        ),
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {order.poNumber}
            <StatusBadge status={order.status} />
          </span>
        }
        actions={
          <>
            {order.status === 'draft' && (
              <Button variant="outline" asChild>
                <Link to={`/purchase-orders/${order.id}/edit`}>
                  <Pencil aria-hidden="true" />
                  Edit
                </Link>
              </Button>
            )}
            {order.status === 'draft' && (
              <Button
                variant="outline"
                disabled={changing}
                onClick={() => statusChange.confirm('order', order)}
              >
                <Send aria-hidden="true" />
                Mark as ordered
              </Button>
            )}
            {canReceive && (
              <Button
                variant="outline"
                disabled={changing}
                onClick={() => statusChange.confirm('cancel', order)}
              >
                <X aria-hidden="true" />
                Cancel order
              </Button>
            )}
            {canReceive && (
              <Button onClick={() => setReceiving(true)}>
                <PackageCheck aria-hidden="true" />
                Receive
              </Button>
            )}
          </>
        }
      />

      <DetailList
        items={[
          [
            'Supplier',
            <Link
              key="supplier"
              to={`/suppliers/${order.supplier.id}`}
              className="underline-offset-4 hover:underline"
            >
              {order.supplier.name}
            </Link>,
          ],
          ['Order total', money(order.orderTotal)],
          ['Received total', isReceived && money(order.receivedTotal)],
          ['Supplier invoice', order.supplierInvoiceNo],
          ['Expected', formatDate(order.expectedDate, 'UTC')],
          [
            'Created',
            `${formatDateTime(order.createdAt, timeZone)} by ${order.createdBy?.name ?? '-'}`,
          ],
          ['Ordered', formatDateTime(order.orderedAt, timeZone)],
          [
            'Received',
            order.receivedAt &&
              `${formatDateTime(order.receivedAt, timeZone)} by ${order.receivedBy?.name ?? '-'}`,
          ],
          ['Cancelled', formatDateTime(order.cancelledAt, timeZone)],
        ]}
      />
      {order.notes && (
        <p className="text-sm whitespace-pre-line text-muted-foreground">{order.notes}</p>
      )}

      <DataTable caption="Order lines" columns={columns} rows={order.items} />

      {receiving && <ReceiveDialog order={order} onClose={() => setReceiving(false)} />}
      <ConfirmDialog {...statusChange.dialogProps} />
    </div>
  );
}

/** One purchase order with its lines and the actions its status allows. */
export function PurchaseOrderDetailPage() {
  const { purchaseOrderId } = useParams();
  const orderQuery = usePurchaseOrder(purchaseOrderId);

  return (
    <QueryState query={orderQuery}>{(order) => <PurchaseOrderDetail order={order} />}</QueryState>
  );
}
