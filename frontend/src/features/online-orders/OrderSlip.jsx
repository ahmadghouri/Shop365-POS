import {
  NUMBER,
  SLIP,
  STRONG_TOTAL,
  lineAmount,
  slipTime,
  total,
} from '@/features/pos/receipt-format';
import { Row, SlipFooter, SlipHeader, SlipItemsHead, TotalRow } from '@/features/pos/receipt-parts';
import { cn } from '@/lib/utils';
import { paymentLabel } from './payment-labels';

const sum = (items, key) => items.reduce((result, item) => result + item[key], 0);

/** Slip of a Shop365 order for packing and the rider, laid out like the till receipt. */
export function OrderSlip({ order, settings, className }) {
  const { customer } = order;
  const payOnDelivery = order.paymentMethod === 'cash_on_delivery';

  return (
    <div className={cn(SLIP, className)}>
      <SlipHeader settings={settings} />

      <dl>
        <div className="flex items-baseline justify-between gap-2 border-y border-current py-0.5">
          <Row
            label="ID"
            value={order.number}
            className="justify-start text-base leading-tight font-bold whitespace-nowrap"
          />
          <Row label="Units" value={sum(order.items, 'quantity')} className="font-semibold" />
        </div>
        <div className="grid gap-0.5 py-1">
          <Row
            label="Date"
            value={slipTime(order.placedAt, settings?.timezone)}
            className="justify-start"
          />
          {order.rider?.name && (
            <Row label="Rider" value={order.rider.name} className="justify-start" />
          )}
        </div>
      </dl>
      <p className="border-y-2 border-current py-0.5 text-center font-semibold uppercase">
        Shop365 online order
      </p>
      {order.status === 'cancelled' && (
        <p className="border-2 border-current text-center text-sm font-bold">*** CANCELLED ***</p>
      )}

      {/* Larger than the rest: the rider reads it on the way. */}
      <div className="py-1 text-sm leading-tight [overflow-wrap:anywhere]">
        <p className="text-[11px] uppercase">Deliver to:</p>
        <p className="font-bold">{customer?.name}</p>
        {customer?.phone && <p className="font-bold tabular-nums">{customer.phone}</p>}
        {customer?.address && <p>{customer.address}</p>}
      </div>

      <table className="w-full border-t border-current">
        <SlipItemsHead />
        <tbody>
          {order.items.map((item, index) => (
            <tr key={index} className="break-inside-avoid border-b border-dotted border-current">
              <td className="py-1 pr-1 align-top tabular-nums">{index + 1}</td>
              <td className="py-1 align-top [overflow-wrap:anywhere]">
                {item.title}
                {item.sizeName && ` (${item.sizeName})`}
                {item.extras.length > 0 && (
                  <p className="text-[11px]">
                    + {item.extras.map((extra) => extra.name).join(', ')}
                  </p>
                )}
              </td>
              <td className={NUMBER}>{item.quantity}</td>
              <td className={NUMBER}>{lineAmount(item.unitPrice)}</td>
              <td className={NUMBER}>{lineAmount(item.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="grid gap-1">
        <TotalRow
          label="Sub-total"
          value={total(sum(order.items, 'lineTotal'))}
          className="font-semibold"
        />
        {order.deliveryFee > 0 && <TotalRow label="Delivery" value={total(order.deliveryFee)} />}
        {order.voucherDiscount > 0 && (
          <TotalRow label="Voucher" value={total(-order.voucherDiscount)} />
        )}
        <TotalRow
          label={payOnDelivery ? 'Amount due' : 'Total'}
          value={total(order.total)}
          className={cn('mt-1', STRONG_TOTAL)}
        />
        <TotalRow label="Payment" value={paymentLabel(order.paymentMethod)} />
      </dl>

      <SlipFooter code={order.number} settings={settings} />
    </div>
  );
}
