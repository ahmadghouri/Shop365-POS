import { Fragment } from 'react';
import { formatMoney } from '@/lib/format';
import { formatTaxRate } from './purchase-taxes';

/** Subtotal, the discount, each purchase tax with its amount, and the total. */
export function TaxSummary({ subtotal, discount = null, taxes, total, currencyLabel }) {
  const money = (paisa) => formatMoney(paisa, currencyLabel);

  return (
    <dl
      aria-label="Bill total"
      className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums"
    >
      <dt className="text-muted-foreground">Subtotal</dt>
      <dd className="text-right">{money(subtotal)}</dd>
      {discount && discount.amount > 0 && (
        <>
          <dt className="text-muted-foreground">Discount ({formatTaxRate(discount, currencyLabel)})</dt>
          <dd className="text-right">-{money(discount.amount)}</dd>
        </>
      )}
      {taxes.map((tax, index) => (
        <Fragment key={index}>
          <dt className="text-muted-foreground">
            {tax.name} ({formatTaxRate(tax, currencyLabel)})
          </dt>
          <dd className="text-right">{money(tax.amount)}</dd>
        </Fragment>
      ))}
      <dt className="text-base font-semibold">Total</dt>
      <dd className="text-right text-base font-semibold">{money(total)}</dd>
    </dl>
  );
}
