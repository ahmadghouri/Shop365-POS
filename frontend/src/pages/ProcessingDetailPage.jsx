import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, PackageCheck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table/DataTable';
import { DetailList } from '@/components/DetailList';
import { PageHeader } from '@/components/PageHeader';
import { QueryState } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { CancelProcessingDialog } from '@/features/inventory/CancelProcessingDialog';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { kaatLabel } from '@/features/inventory/processing-format';
import { ReceiveProcessingDialog } from '@/features/inventory/ReceiveProcessingDialog';
import { useProcessingOrder } from '@/features/inventory/use-inventory';
import { formatRate } from '@/features/pos/pos-format';
import { useSettings } from '@/features/settings/use-settings';
import { formatDate, formatDateTime, formatMoney, formatQuantity } from '@/lib/format';
import { lineTotal } from '@/lib/pricing';

function ProcessingDetail({ order }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const currencyLabel = settings?.currencyLabel;
  const timeZone = settings?.timezone;
  const money = (paisa) => (Number.isInteger(paisa) ? formatMoney(paisa, currencyLabel) : null);
  const rate = (paisa, unitType) =>
    Number.isInteger(paisa) ? formatRate(paisa, unitType, currencyLabel) : null;
  // `'receive' | 'cancel'` while a dialog is open.
  const [dialog, setDialog] = useState(null);
  const { output, received, cancelled } = order;
  const canAct = can(user, 'stock') && order.status === 'in_process';

  const columns = [
    { id: 'product', header: 'Product', className: 'font-medium', cell: (item) => item.productName },
    {
      id: 'quantity',
      header: 'Quantity',
      className: 'text-right tabular-nums',
      cell: (item) => formatQuantity(item.quantity, item.unitType),
    },
    // Costs only reach staff who may see them.
    ...(Number.isInteger(order.inputValue)
      ? [
          {
            id: 'cost',
            header: 'Cost when sent',
            className: 'text-right tabular-nums',
            cell: (item) => rate(item.unitCost, item.unitType),
          },
          {
            id: 'value',
            header: 'Value',
            className: 'text-right tabular-nums',
            cell: (item) => money(lineTotal(item.quantity, item.unitCost, item.unitType)),
          },
        ]
      : []),
  ];

  return (
    <div className="grid gap-6">
      <Button variant="ghost" className="justify-self-start" asChild>
        <Link to="/inventory/processing">
          <ArrowLeft aria-hidden="true" />
          All processing
        </Link>
      </Button>
      <PageHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {order.processingNumber}
            <StatusBadge status={order.status} />
          </span>
        }
        description={`Made into ${output.productName}.`}
        actions={
          canAct && (
            <>
              <Button variant="outline" onClick={() => setDialog('cancel')}>
                <X aria-hidden="true" />
                Cancel
              </Button>
              <Button onClick={() => setDialog('receive')}>
                <PackageCheck aria-hidden="true" />
                Receive
              </Button>
            </>
          )
        }
      />
      <DetailList
        items={[
          ['Kind', order.kind === 'mix' ? 'Mix of items' : 'One item'],
          [
            'To make',
            order.plannedQuantity &&
              `${output.productName} ${formatQuantity(order.plannedQuantity, output.unitType)}`,
          ],
          ['Sent from', LOCATION_LABELS[order.fromLocation]],
          ['Mill', order.processor],
          ['Sent', `${formatDateTime(order.createdAt, timeZone)} by ${order.createdBy?.name ?? '-'}`],
          ['Value sent', money(order.inputValue)],
          [
            'Received',
            received &&
              `${output.productName} ${formatQuantity(received.quantity, output.unitType)} to ${LOCATION_LABELS[received.toLocation].toLowerCase()}`,
          ],
          ['Kaat', received && kaatLabel(order)],
          ['Processing charge', received && money(received.processingCost)],
          ['Paid from', received?.account?.name],
          [
            'Total cost',
            received &&
              Number.isInteger(order.inputValue) &&
              Number.isInteger(received.processingCost) &&
              money(order.inputValue + received.processingCost),
          ],
          ['New cost', received && rate(received.unitCost, output.unitType)],
          [
            'Sale price',
            received?.salePrice &&
              `${rate(received.salePrice.from, output.unitType)} → ${rate(received.salePrice.to, output.unitType)}`,
          ],
          ['Expiry', received && formatDate(received.expiryDate, 'UTC')],
          [
            'Received on',
            received &&
              `${formatDateTime(received.receivedAt, timeZone)} by ${received.receivedBy?.name ?? '-'}`,
          ],
          [
            'Cancelled',
            cancelled &&
              `${formatDateTime(cancelled.cancelledAt, timeZone)} by ${cancelled.cancelledBy?.name ?? '-'}`,
          ],
          ['Cancel reason', cancelled?.reason],
          ['Note', order.note],
          ['Receive note', received?.note],
        ]}
      />
      <DataTable caption="Items sent" columns={columns} rows={order.inputs} />

      {dialog === 'receive' && (
        <ReceiveProcessingDialog order={order} onClose={() => setDialog(null)} />
      )}
      {dialog === 'cancel' && (
        <CancelProcessingDialog order={order} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

/** One processing order: what was sent, what came back, its kaat and its costs. */
export function ProcessingDetailPage() {
  const { processingId } = useParams();
  const orderQuery = useProcessingOrder(processingId);

  return <QueryState query={orderQuery}>{(order) => <ProcessingDetail order={order} />}</QueryState>;
}
