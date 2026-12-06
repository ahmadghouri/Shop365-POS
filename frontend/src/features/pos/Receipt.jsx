import { useEffect, useRef } from 'react';
import { Printer } from 'lucide-react';
import { Barcode } from '@/components/Barcode';
import { PrintArea } from '@/components/PrintArea';
import { Button } from '@/components/ui/button';
import { formatPaidBy } from '@/features/sales/payment-methods';
import { formatDateTime, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';
import { formatSoldAmount } from './pos-format';

function Row({ label, value, className }) {
  return (
    <div className={cn('flex justify-between gap-2', className)}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** 80 mm till receipt (72 mm printable). Printed text is forced black, also in dark mode. */
export function Receipt({ sale, settings, className }) {
  const currencyLabel = settings?.currencyLabel;
  const money = (paisa) => formatMoney(paisa, currencyLabel);

  return (
    <div className={cn('mx-auto grid w-[72mm] gap-2 font-mono text-xs print:text-black', className)}>
      <div className="text-center">
        <p className="text-sm font-bold">{settings?.shopName}</p>
        {settings?.address && <p>{settings.address}</p>}
        {settings?.phone && <p>Phone: {settings.phone}</p>}
      </div>

      <dl className="border-y border-dashed py-1">
        <Row label="Invoice" value={sale.invoiceNo} />
        <Row label="Date" value={formatDateTime(sale.createdAt, settings?.timezone)} />
        <Row label="Cashier" value={sale.cashier.name} />
        {sale.customer && <Row label="Customer" value={sale.customer.name} />}
      </dl>
      {sale.status === 'voided' && <p className="text-center font-bold">*** VOIDED ***</p>}

      <ul className="grid gap-1">
        {sale.items.map((item) => (
          <li key={item.id}>
            <p>
              {item.name}
              {item.unitLabel && ` (${item.unitLabel})`}
            </p>
            <p className="flex justify-between gap-2 tabular-nums">
              <span>{formatSoldAmount(item, currencyLabel)}</span>
              <span>{money(item.lineTotal)}</span>
            </p>
          </li>
        ))}
      </ul>

      <dl className="border-t border-dashed pt-1">
        <Row label="Subtotal" value={money(sale.subtotal)} />
        {sale.discount > 0 && <Row label="Discount" value={money(-sale.discount)} />}
        {sale.roundOff !== 0 && <Row label="Round off" value={money(sale.roundOff)} />}
        <Row label="Total" value={money(sale.total)} className="text-sm font-bold" />
        {sale.creditAmount > 0 && <Row label="On khata" value={money(sale.creditAmount)} />}
        {sale.paymentMethod === 'cash' ? (
          <>
            <Row label="Cash" value={money(sale.cashReceived)} />
            <Row label="Change" value={money(sale.change)} />
          </>
        ) : (
          <Row label="Paid by" value={formatPaidBy(sale)} />
        )}
        {sale.customer && sale.customerBalance !== null && (
          <Row label="Khata balance" value={money(sale.customerBalance)} className="font-bold" />
        )}
      </dl>

      {settings?.receiptFooter && (
        <p className="border-t border-dashed pt-1 text-center">{settings.receiptFooter}</p>
      )}

      {/* Scanned or typed on the Sales page to open this sale. */}
      <div className="grid justify-items-center gap-0.5 border-t border-dashed pt-2">
        <Barcode code={sale.invoiceNo} height={36} showText={false} />
        <p className="tabular-nums">{sale.invoiceNo}</p>
      </div>
    </div>
  );
}

/**
 * Print button; the receipt sits in the hidden print area while this is mounted.
 * `autoPrint` opens the print dialog once, as soon as the receipt is in the print area.
 */
export function PrintReceiptButton({ sale, settings, variant = 'outline', autoPrint = false }) {
  // StrictMode runs effects twice in development; the ref keeps it to one print dialog.
  const printed = useRef(false);

  useEffect(() => {
    if (autoPrint && !printed.current) {
      printed.current = true;
      window.print();
    }
  }, [autoPrint]);

  return (
    <>
      <Button type="button" variant={variant} onClick={() => window.print()}>
        <Printer aria-hidden="true" />
        Print receipt
      </Button>
      <PrintArea>
        <Receipt sale={sale} settings={settings} />
      </PrintArea>
    </>
  );
}
