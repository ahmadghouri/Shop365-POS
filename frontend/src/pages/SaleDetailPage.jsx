import { useState } from 'react';
import { useParams } from 'react-router';
import { Ban, Undo2 } from 'lucide-react';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table/DataTable';
import { DetailList } from '@/components/DetailList';
import { PageHeader } from '@/components/PageHeader';
import { QueryState } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { billSaving, formatRate, formatSoldAmount } from '@/features/pos/pos-format';
import { PrintReceiptButton } from '@/features/pos/Receipt';
import { CostPendingBadge } from '@/features/reports/CostPending';
import { ReturnSaleDialog } from '@/features/sales/ReturnSaleDialog';
import { formatLineQuantity, returnableQuantity } from '@/features/sales/sale-lines';
import { formatPaidBy, PAYMENT_METHOD_LABELS } from '@/features/sales/payment-methods';
import { useSale } from '@/features/sales/use-sales';
import { VoidSaleDialog } from '@/features/sales/VoidSaleDialog';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime, formatMoney, formatQuantity } from '@/lib/format';

const DIALOGS = { void: VoidSaleDialog, return: ReturnSaleDialog };

// A settled change shows only its source, such as the purchase order.
const COST_CHANGE_NOTES = Object.freeze({
  closed: 'Kept the cost (stock came back)',
  cancelled: 'Cancelled (returned or voided)',
});

function SaleDetail({ sale }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const signedMoney = (paisa) => `${paisa > 0 ? '+' : ''}${money(paisa)}`;
  const [dialog, setDialog] = useState(null);
  const Dialog = dialog && DIALOGS[dialog];
  // Shop365 owns an online order: it is never voided or returned at the till.
  const isOnline = sale.channel === 'online';
  const canVoid = can(user, 'voidsAndReturns') && !isOnline;
  // Cost follows the reports permission, as on the server.
  const showCost = can(user, 'reports');
  const isCompleted = sale.status === 'completed';
  // A return without a receipt: its lines came back and its total went out as a cash refund.
  const isReturn = sale.status === 'return';
  const saved = billSaving(sale);
  const itemsById = new Map(sale.items.map((item) => [item.id, item]));
  const isCash = sale.paymentMethod === 'cash';
  const refundBy = isCash ? 'in cash' : `by ${PAYMENT_METHOD_LABELS[sale.paymentMethod]}`;
  // The khata part of a refund comes off the khata; the rest goes back by the payment method.
  const refundText = (amount, offKhata) =>
    [
      (amount > offKhata || offKhata === 0) && `${money(amount - offKhata)} ${refundBy}`,
      offKhata > 0 && `${money(offKhata)} off the khata`,
    ]
      .filter(Boolean)
      .join(', ');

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
      className: 'text-right tabular-nums',
      cell: (item) => formatSoldAmount(item, settings?.currencyLabel),
    },
    {
      id: 'returned',
      header: 'Returned',
      className: 'pl-6 tabular-nums',
      cell: (item) =>
        item.returnedQuantity ? formatLineQuantity(item, item.returnedQuantity) : '-',
    },
    {
      id: 'total',
      header: 'Total',
      className: 'text-right tabular-nums',
      cell: (item) =>
        item.discount > 0 ? (
          <div className="grid justify-items-end gap-1">
            {money(item.lineTotal)}
            <span className="text-xs text-muted-foreground">{`(${money(item.discount)} discount)`}</span>
          </div>
        ) : (
          money(item.lineTotal)
        ),
    },
    ...(showCost
      ? [
          {
            id: 'cost',
            header: 'Cost',
            className: 'text-right tabular-nums',
            cell: (item) => (
              <div className="grid justify-items-end gap-1">
                {money(item.lineCost + item.costAdjustment)}
                {item.costAdjustment !== 0 && (
                  <span className="text-xs text-muted-foreground">
                    {`(${signedMoney(item.costAdjustment)} settled later)`}
                  </span>
                )}
                {item.costPending > 0 && (
                  <CostPendingBadge quantity={item.costPending} unitType={item.unitType} />
                )}
              </div>
            ),
          },
        ]
      : []),
  ];

  const unitTypeOf = (change) => itemsById.get(change.lineId).unitType;
  const rate = (paisa, change) => formatRate(paisa, unitTypeOf(change), settings?.currencyLabel);
  const costChangeColumns = [
    {
      id: 'date',
      header: 'Date',
      cell: (change) => formatDateTime(change.createdAt, settings?.timezone),
    },
    {
      id: 'item',
      header: 'Item',
      className: 'font-medium whitespace-normal',
      cell: (change) => change.productName,
    },
    {
      id: 'quantity',
      header: 'Quantity',
      className: 'text-right tabular-nums',
      cell: (change) => formatQuantity(change.quantity, unitTypeOf(change)),
    },
    {
      id: 'unitCost',
      header: 'Cost per unit',
      className: 'text-right tabular-nums',
      cell: (change) => `${rate(change.fromUnitCost, change)} → ${rate(change.toUnitCost, change)}`,
    },
    {
      id: 'amount',
      header: 'Amount',
      className: 'text-right tabular-nums',
      cell: (change) => signedMoney(change.amount),
    },
    {
      id: 'source',
      header: 'Source',
      className: 'whitespace-normal',
      cell: (change) =>
        [COST_CHANGE_NOTES[change.kind], change.source.label].filter(Boolean).join(' · '),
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
            {canVoid && isCompleted && sale.returns.length === 0 && (
              <Button variant="outline" onClick={() => setDialog('void')}>
                <Ban aria-hidden="true" />
                Void sale
              </Button>
            )}
            {canVoid &&
              isCompleted &&
              sale.items.some((item) => returnableQuantity(item) > 0) && (
              <Button variant="outline" onClick={() => setDialog('return')}>
                <Undo2 aria-hidden="true" />
                Return items
              </Button>
            )}
            {!isReturn && (
              <PrintReceiptButton sale={sale} settings={settings} variant="default" duplicate />
            )}
          </>
        }
      />

      <DetailList
        items={[
          ['Date', formatDateTime(sale.createdAt, settings?.timezone)],
          ['Offline slip', sale.offlineNo],
          ['Shop365 order', sale.online?.number],
          ['Cashier', !isOnline && sale.cashier.name],
          ['Customer', sale.customer?.name],
          ['On khata', sale.creditAmount > 0 && money(sale.creditAmount)],
          ['Subtotal', money(sale.subtotal)],
          ['Discount', sale.discount > 0 && money(sale.discount)],
          ['Round off', sale.roundOff !== 0 && money(sale.roundOff)],
          [isReturn ? 'Refund' : 'Total', money(sale.total)],
          ['Customer saved', !isReturn && saved > 0 && money(saved)],
          ['Payment', !isReturn && formatPaidBy(sale)],
          ['Cash received', isCash && !isReturn && money(sale.cashReceived)],
          ['Change', isCash && !isReturn && money(sale.change)],
          ['Money account', sale.online?.accountName],
          [
            'Delivery fee',
            sale.online?.deliveryFee > 0 &&
              `${money(sale.online.deliveryFee)} (${
                sale.online.deliveryIncome > 0
                  ? 'your rider, added to the account'
                  : 'stays with Shop365'
              }, not in this sale)`,
          ],
          [
            'Voided',
            sale.void &&
              `${formatDateTime(sale.void.at, settings?.timezone)} by ${sale.void.by.name}: ` +
                sale.void.reason,
          ],
          ['Refunded', sale.void && refundText(sale.total, sale.void.creditReversed)],
        ]}
      />

      <DataTable
        caption={isReturn ? 'Returned items' : 'Sold items'}
        columns={columns}
        rows={sale.items}
      />

      {sale.online?.otherItems.length > 0 && (
        <section className="grid gap-2" aria-labelledby="sale-other-items">
          <h2 id="sale-other-items" className="text-lg font-semibold">
            Items not linked to a POS product
          </h2>
          <p className="text-sm text-muted-foreground">
            Their money is in the total; they took no stock.
          </p>
          <ul className="grid gap-1 text-sm">
            {sale.online.otherItems.map((item, index) => (
              <li key={index}>
                {item.title || 'Item'} × {item.quantity}: {money(item.lineTotal)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {sale.returns.length > 0 && (
        <section className="grid gap-3" aria-labelledby="sale-returns">
          <h2 id="sale-returns" className="text-lg font-semibold">
            Returns
          </h2>
          <ul className="grid gap-3">
            {sale.returns.map((saleReturn) => (
              <li key={saleReturn.id} className="grid gap-1 rounded-md border p-3">
                <span className="font-medium">
                  Refund {refundText(saleReturn.refundTotal, saleReturn.creditRefund)} ·{' '}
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

      {showCost && sale.costAdjustments?.length > 0 && (
        <section className="grid gap-3" aria-labelledby="sale-cost-changes">
          <h2 id="sale-cost-changes" className="text-lg font-semibold">
            Cost changes
          </h2>
          <DataTable caption="Cost changes" columns={costChangeColumns} rows={sale.costAdjustments} />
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

  return (
    <div className="grid gap-6">
      <BackLink to="/sales">All sales</BackLink>
      <QueryState query={saleQuery}>{(sale) => <SaleDetail sale={sale} />}</QueryState>
    </div>
  );
}
