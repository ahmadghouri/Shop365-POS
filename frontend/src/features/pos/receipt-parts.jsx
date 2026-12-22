import { Barcode } from '@/components/Barcode';
import { cn } from '@/lib/utils';
// Inlined, so it is there offline and as soon as the print dialog opens.
import shop365Logo from '@/assets/shop365-receipt-logo.png?inline';

// The logo prints only for the shop it belongs to; any other shop name prints as text.
const SHOP365_NAME = /^shop\s*365$/i;

export function Row({ label, value, className }) {
  return (
    <div className={cn('flex justify-between gap-2', className)}>
      <dt className="uppercase after:content-[':']">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** A row of the totals, set in from the left like the columns above it. */
export function TotalRow({ className, ...props }) {
  return <Row className={cn('pl-[18mm]', className)} {...props} />;
}

/** The shop's logo or name, its address and phone. */
export function SlipHeader({ settings }) {
  return (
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
  );
}

export function SlipItemsHead() {
  return (
    <thead>
      <tr className="border-b-2 border-current text-[11px] uppercase">
        <th className="pr-1 text-left font-semibold">S#</th>
        <th className="w-full text-left font-semibold">Item description</th>
        <th className="pl-1 text-right font-semibold">Qty</th>
        <th className="pl-1 text-right font-semibold">Price</th>
        <th className="pl-1 text-right font-semibold">Total</th>
      </tr>
    </thead>
  );
}

/** The slip's number as a barcode, then the shop's closing line. */
export function SlipFooter({ code, settings }) {
  return (
    <div className="grid break-inside-avoid justify-items-center gap-0.5 border-t border-current pt-2">
      <Barcode code={code} height={36} showText={false} />
      <p className="tabular-nums">{code}</p>
      {settings?.receiptFooter && (
        <p className="pt-1 text-center text-sm font-semibold">{settings.receiptFooter}</p>
      )}
    </div>
  );
}
