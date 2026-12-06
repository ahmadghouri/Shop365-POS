import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { formatRate } from '@/features/pos/pos-format';
import { formatDateTime, formatMoney, formatQuantity } from '@/lib/format';
import { lineTotal } from '@/lib/pricing';

/** 80 mm debit note of a supplier return (72 mm printable), like the till receipt. */
export function DebitNote({ supplierReturn, settings }) {
  const currencyLabel = settings?.currencyLabel;

  return (
    <div className="mx-auto grid w-[72mm] gap-2 font-mono text-xs text-black">
      <div className="text-center">
        <p className="text-sm font-bold">{settings?.shopName}</p>
        {settings?.address && <p>{settings.address}</p>}
        <p className="font-bold">DEBIT NOTE</p>
      </div>
      <dl className="grid border-y border-dashed py-1">
        {[
          ['Return', supplierReturn.returnNumber],
          ['Date', formatDateTime(supplierReturn.createdAt, settings?.timezone)],
          ['Supplier', supplierReturn.supplier.name],
          ['From', LOCATION_LABELS[supplierReturn.location]],
          ['By', supplierReturn.createdBy.name],
        ].map(([label, value]) => (
          <div key={label} className="flex justify-between gap-2">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <ul className="grid gap-1">
        {supplierReturn.items.map((item) => (
          <li key={item.productId}>
            <p>{item.productName}</p>
            <p className="flex justify-between gap-2 tabular-nums">
              <span>
                {formatQuantity(item.quantity, item.unitType)} ×{' '}
                {formatRate(item.unitCost, item.unitType, currencyLabel)}
              </span>
              <span>
                {formatMoney(lineTotal(item.quantity, item.unitCost, item.unitType), currencyLabel)}
              </span>
            </p>
          </li>
        ))}
      </ul>
      <p className="flex justify-between gap-2 border-t border-dashed pt-1 text-sm font-bold">
        <span>Total</span>
        <span className="tabular-nums">{formatMoney(supplierReturn.total, currencyLabel)}</span>
      </p>
      {supplierReturn.reason && <p>Reason: {supplierReturn.reason}</p>}
      <p className="mt-8 border-t border-black pt-1 text-center">Received by (supplier)</p>
    </div>
  );
}
