import { useEffect, useRef } from 'react';
import { Printer } from 'lucide-react';
import { Barcode } from '@/components/Barcode';
import { PrintArea } from '@/components/PrintArea';
import { Button } from '@/components/ui/button';
import { formatPaidBy } from '@/features/sales/payment-methods';
import { formatMoney, formatQuantity } from '@/lib/format';
import { cn } from '@/lib/utils';
// Inlined, so it is there offline and as soon as the print dialog opens.
import shop365Logo from '@/assets/shop365-receipt-logo.png?inline';
import { billSaving, lineSaving } from './pos-format';

// The logo prints only for the shop it belongs to; any other shop name prints as text.
const SHOP365_NAME = /^shop\s*365$/i;

const totalFormat = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const lineFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
/** Paisa without the currency, as the slip's columns are narrow: `1,800.00`, or `1,800` on a line. */
const total = (paisa) => totalFormat.format(paisa / 100);
const lineAmount = (paisa) => lineFormat.format(paisa / 100);

/** `19/12/2026 21:47:02` in the shop's time zone. */
const slipTime = (date, timeZone) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'short', timeStyle: 'medium', timeZone })
    .format(new Date(date))
    .replace(',', '');

/** Pieces and packs on the bill; something weighed or poured counts as one. */
const unitCount = (items) =>
  items.reduce(
    (sum, item) => sum + (item.count ?? (item.unitType === 'piece' ? item.quantity : 1)),
    0,
  );

/** What the Qty column says: packs or pieces as a number, a weight or volume with its unit. */
const lineQuantity = (item) =>
  item.unitId || item.unitType === 'piece'
    ? lineFormat.format(item.count ?? item.quantity)
    : formatQuantity(item.quantity, item.unitType);

function Row({ label, value, className }) {
  return (
    <div className={cn('flex justify-between gap-2', className)}>
      <dt className="uppercase after:content-[':']">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** A row of the totals, set in from the left like the columns above it. */
function TotalRow({ className, ...props }) {
  return <Row className={cn('pl-[18mm]', className)} {...props} />;
}

const STRONG_TOTAL = 'border-y border-current py-0.5 text-base leading-tight font-bold';
const NUMBER = 'py-1 pl-1 text-right align-top whitespace-nowrap tabular-nums';

/**
 * 80 mm till receipt (72 mm printable). Printed text is forced black, also in dark mode. A sale made
 * offline has no invoice number yet: its receipt is a temporary slip with the offline number.
 * `duplicate` marks a reprint.
 */
export function Receipt({ sale, settings, duplicate = false, className }) {
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const receiptNo = sale.invoiceNo ?? sale.offlineNo;
  const saved = billSaving(sale);
  const terms = (settings?.receiptTerms ?? '')
    .split('\n')
    .map((term) => term.trim())
    .filter(Boolean);

  return (
    <div
      className={cn(
        'mx-auto grid w-[72mm] gap-1 font-sans text-xs leading-snug print:text-black',
        className,
      )}
    >
      <div className="pb-1 text-center">
        {SHOP365_NAME.test(settings?.shopName?.trim() ?? '') ? (
          <img
            src={shop365Logo}
            alt={settings.shopName}
            className="mx-auto mb-2 w-[50mm] dark:invert dark:print:invert-0"
          />
        ) : (
          <p className="text-xl leading-tight font-extrabold tracking-wide uppercase">
            {settings?.shopName}
          </p>
        )}
        {settings?.address && <p>{settings.address}</p>}
        {settings?.phone && <p>PH: {settings.phone}</p>}
      </div>

      <dl>
        <div className="flex items-baseline justify-between gap-2 border-y border-current py-0.5">
          <Row
            label={sale.invoiceNo ? 'ID' : 'Slip'}
            value={receiptNo}
            className="justify-start text-base leading-tight font-bold whitespace-nowrap"
          />
          <Row label="Units" value={unitCount(sale.items)} className="font-semibold" />
        </div>
        <div className="grid gap-0.5 py-1">
          <Row
            label="Date"
            value={slipTime(sale.createdAt, settings?.timezone)}
            className="justify-start"
          />
          <Row label="Cashier" value={sale.cashier.name} className="justify-start" />
        </div>
      </dl>
      <p className="flex justify-between gap-2 border-y-2 border-current py-0.5 font-semibold uppercase">
        <span>{sale.customer?.name ?? 'Walk in customer'}</span>
        <span>{duplicate ? 'Duplicate' : 'Original'}</span>
      </p>
      {sale.status === 'voided' && (
        <p className="border-2 border-current text-center text-sm font-bold">*** VOIDED ***</p>
      )}
      {!sale.invoiceNo && (
        <p className="text-center font-bold">
          Temporary slip. Your invoice number is given when the shop is back online.
        </p>
      )}

      <table className="mt-1 w-full">
        <thead>
          <tr className="border-b-2 border-current text-[11px] uppercase">
            <th className="pr-1 text-left font-semibold">S#</th>
            <th className="w-full text-left font-semibold">Item description</th>
            <th className="pl-1 text-right font-semibold">Qty</th>
            <th className="pl-1 text-right font-semibold">Price</th>
            <th className="pl-1 text-right font-semibold">Total</th>
          </tr>
        </thead>
        <tbody>
          {sale.items.map((item, index) => {
            const saving = lineSaving(item);
            return (
              <tr key={item.id} className="break-inside-avoid border-b border-dotted border-current">
                <td className="py-1 pr-1 align-top tabular-nums">{index + 1}</td>
                <td className="py-1 align-top [overflow-wrap:anywhere]">
                  {item.name}
                  {item.unitLabel && ` (${item.unitLabel})`}
                  {saving > 0 && <p className="text-[11px]">{`Offer: ${money(saving)} off`}</p>}
                  {item.discount > 0 && (
                    <p className="text-[11px]">{`Discount: ${money(item.discount)} off`}</p>
                  )}
                </td>
                <td className={NUMBER}>{lineQuantity(item)}</td>
                <td className={NUMBER}>{lineAmount(item.unitPrice)}</td>
                <td className={NUMBER}>{lineAmount(item.lineTotal)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <dl className="grid gap-1">
        <TotalRow label="Sub-total" value={total(sale.subtotal)} className="font-semibold" />
        {sale.discount > 0 && <TotalRow label="Discount" value={total(-sale.discount)} />}
        {sale.roundOff !== 0 && <TotalRow label="Round off" value={total(sale.roundOff)} />}
        <TotalRow
          label="Amount due"
          value={total(sale.total)}
          className={cn('mt-1', STRONG_TOTAL)}
        />
        {sale.creditAmount > 0 && <TotalRow label="On khata" value={total(sale.creditAmount)} />}
        {sale.paymentMethod === 'cash' ? (
          <>
            <TotalRow label="Cash paid in" value={total(sale.cashReceived)} />
            <TotalRow
              label="Balance"
              value={total(sale.change)}
              className={cn('mt-1', STRONG_TOTAL)}
            />
          </>
        ) : (
          <TotalRow label="Paid by" value={formatPaidBy(sale)} />
        )}
        {sale.customer && sale.customerBalance !== null && (
          <TotalRow
            label="Khata balance"
            value={total(sale.customerBalance)}
            className="font-semibold"
          />
        )}
      </dl>

      {saved > 0 && (
        <p className="border-y border-dashed border-current py-1 text-center text-sm font-bold">
          {`You saved ${money(saved)}`}
        </p>
      )}

      {terms.length > 0 && (
        <div className="break-inside-avoid border-t border-current pt-1 text-[11px]">
          <p className="font-bold">Terms &amp; Conditions</p>
          <ol className="list-decimal pl-4">
            {terms.map((term, index) => (
              <li key={index} className="break-words">
                {term}
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Scanned or typed on the Sales page to open this sale. */}
      <div className="grid break-inside-avoid justify-items-center gap-0.5 border-t border-current pt-2">
        <Barcode code={receiptNo} height={36} showText={false} />
        <p className="tabular-nums">{receiptNo}</p>
        {settings?.receiptFooter && (
          <p className="pt-1 text-center text-sm font-semibold">{settings.receiptFooter}</p>
        )}
      </div>
    </div>
  );
}

/**
 * Print button; the receipt sits in the hidden print area while this is mounted.
 * `autoPrint` opens the print dialog once, as soon as the receipt is in the print area.
 */
export function PrintReceiptButton({
  sale,
  settings,
  variant = 'outline',
  autoPrint = false,
  duplicate = false,
}) {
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
        <Receipt sale={sale} settings={settings} duplicate={duplicate} />
      </PrintArea>
    </>
  );
}
