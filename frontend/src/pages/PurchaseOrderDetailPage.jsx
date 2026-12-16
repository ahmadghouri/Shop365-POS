import { Link, useParams, useSearchParams } from 'react-router';
import { PackageCheck, Pencil, Send, X } from 'lucide-react';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/data-table/DataTable';
import { DetailList } from '@/components/DetailList';
import { PageHeader } from '@/components/PageHeader';
import { QueryState } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { formatRate } from '@/features/pos/pos-format';
import { lineLabel } from '@/features/products/product-labels';
import {
  costsWithTax,
  formatTaxRate,
  landedCostLabel,
  totalsWithTax,
} from '@/features/purchase-orders/purchase-taxes';
import { ReceiveDialog } from '@/features/purchase-orders/ReceiveDialog';
import { TaxSummary } from '@/features/purchase-orders/TaxSummary';
import { usePurchaseOrder } from '@/features/purchase-orders/use-purchase-orders';
import { RECEIVABLE_STATUSES, useStatusChange } from '@/features/purchase-orders/use-status-change';
import { useSettings } from '@/features/settings/use-settings';
import { formatDate, formatDateTime, formatMoney, formatQuantity } from '@/lib/format';
import { lineTotal } from '@/lib/pricing';

function PurchaseOrderDetail({ order }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const timeZone = settings?.timezone;
  const [searchParams, setSearchParams] = useSearchParams();
  const statusChange = useStatusChange();
  const changing = statusChange.pendingId === order.id;
  const isReceived = order.status === 'received';
  const isOpen = RECEIVABLE_STATUSES.includes(order.status);
  const canChange = can(user, 'purchaseOrders');
  const isEditable = canChange && order.status === 'draft';
  const canReceive = isOpen && can(user, 'receivePurchaseOrders');
  // `?receive=1` opens the receive dialog, so direct stock-in lands here ready to receive.
  const receiving = canReceive && searchParams.get('receive') === '1';
  const setReceiving = (open) => setSearchParams(open ? { receive: '1' } : {}, { replace: true });
  // Taxes are entered on receiving, so their amounts are on the received subtotal.
  const total = isReceived ? order.receivedTotal : order.orderTotal;
  const taxTotal = order.taxes.reduce((sum, tax) => sum + tax.amount, 0);
  const discountAmount = order.discount?.amount ?? 0;
  const showBill = order.taxes.length > 0 || discountAmount > 0;
  const billLines = order.items.map((item) =>
    isReceived
      ? {
          quantity: item.receivedQuantity,
          unitCost: item.receivedUnitCost,
          unitType: item.unitType,
          kaatQuantity: item.kaatQuantity,
        }
      : item,
  );
  const unitCosts = costsWithTax(billLines, taxTotal, discountAmount);
  const lineTotals = totalsWithTax(billLines, taxTotal, discountAmount);
  const costById = new Map(order.items.map((item, index) => [item.id, unitCosts[index]]));
  const totalById = new Map(order.items.map((item, index) => [item.id, lineTotals[index]]));
  const billLabel = landedCostLabel(order.taxes.length > 0, discountAmount > 0);

  const columns = [
    {
      id: 'product',
      header: 'Product',
      className: 'min-w-40 font-medium whitespace-normal',
      cell: lineLabel,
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
    ...(showBill
      ? [
          {
            id: 'costWithTax',
            header:
              discountAmount > 0
                ? `Cost ${landedCostLabel(order.taxes.length > 0, true)}`
                : 'Cost incl. tax',
            className: 'text-right tabular-nums',
            cell: (item) =>
              costById.get(item.id) === null
                ? '-'
                : formatRate(costById.get(item.id), item.unitType, settings?.currencyLabel),
          },
        ]
      : []),
    ...(isReceived
      ? [
          {
            id: 'received',
            header: 'Received',
            className: 'text-right tabular-nums',
            cell: (item) => formatQuantity(item.receivedQuantity, item.unitType),
          },
        ]
      : []),
    ...(isReceived && order.items.some((item) => item.kaatQuantity > 0)
      ? [
          {
            id: 'kaat',
            header: 'Kaat',
            className: 'text-right tabular-nums',
            cell: (item) =>
              item.kaatQuantity ? formatQuantity(item.kaatQuantity, item.unitType) : '-',
          },
        ]
      : []),
    ...(isReceived
      ? [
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
    ...(showBill
      ? [
          {
            id: 'totalWithBill',
            header: billLabel === 'with tax' ? 'Total incl. tax' : `Total ${billLabel}`,
            className: 'text-right font-medium tabular-nums',
            cell: (item) => (totalById.get(item.id) === null ? '-' : money(totalById.get(item.id))),
          },
        ]
      : []),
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
            {isEditable && (
              <Button variant="outline" asChild>
                <Link to={`/purchase-orders/${order.id}/edit`}>
                  <Pencil aria-hidden="true" />
                  Edit
                </Link>
              </Button>
            )}
            {isEditable && (
              <Button
                variant="outline"
                disabled={changing}
                onClick={() => statusChange.confirm('order', order)}
              >
                <Send aria-hidden="true" />
                Mark as ordered
              </Button>
            )}
            {isOpen && canChange && (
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
          [
            'Discount',
            discountAmount > 0 &&
              (order.discount.type === 'percent'
                ? `${money(discountAmount)} (${formatTaxRate(order.discount)})`
                : money(discountAmount)),
          ],
          ['Received total', isReceived && money(order.receivedTotal)],
          ['Supplier invoice', order.supplierInvoiceNo],
          ['Expected', formatDate(order.expectedDate, 'UTC')],
          [
            'Created',
            order.source === 'auto'
              ? `${formatDateTime(order.createdAt, timeZone)}, automatically when stock ran low`
              : `${formatDateTime(order.createdAt, timeZone)} by ${order.createdBy?.name ?? '-'}`,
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
      {showBill && (
        <TaxSummary
          subtotal={total - taxTotal + discountAmount}
          discount={order.discount}
          taxes={order.taxes}
          total={total}
          currencyLabel={settings?.currencyLabel}
        />
      )}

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
    <div className="grid gap-6">
      <BackLink to="/purchase-orders">All purchase orders</BackLink>
      <QueryState query={orderQuery}>{(order) => <PurchaseOrderDetail order={order} />}</QueryState>
    </div>
  );
}
