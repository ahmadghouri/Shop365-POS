import { useState } from 'react';
import { CircleCheck, Printer } from 'lucide-react';
import { FormAlert } from '@/components/form/FormAlert';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { SubmitButton } from '@/components/form/SubmitButton';
import { Button } from '@/components/ui/button';
import { formatMoney } from '@/lib/format';
import { roundToCash } from '@/lib/pricing';
import { cn } from '@/lib/utils';

/** Common notes, in paisa: Rs 500, Rs 1,000 and Rs 5,000. */
const QUICK_CASH = [50_000, 100_000, 500_000];

/** Mirrors the backend check; the backend still decides (DISCOUNT_NOT_ALLOWED). */
function discountError({ discount, subtotal, isCashier, maxPercent, currencyLabel }) {
  if (discount > subtotal) {
    return 'The discount cannot be more than the subtotal.';
  }
  if (isCashier && discount * 100 > subtotal * maxPercent) {
    if (maxPercent === 0) {
      return 'Cashiers cannot give a discount. Ask a manager.';
    }
    const cap = formatMoney(Math.floor((subtotal * maxPercent) / 100), currencyLabel);
    return `Cashiers can give at most ${maxPercent}% (${cap}) on this bill. Ask a manager for more.`;
  }
  return null;
}

function TotalRow({ label, value, className }) {
  return (
    <div className={cn('flex items-center justify-between gap-2', className)}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * Discount, totals, cash and change. Mount it with `key={requestId}` so a new sale starts empty.
 * `onComplete` receives `{ discount, cashReceived, expectedTotal, print }`; `print` is true for
 * "Complete & print".
 */
export function CheckoutPanel({
  subtotal,
  canCheckout,
  isCashier,
  maxCashierDiscountPercent,
  currencyLabel,
  pending,
  error,
  cashInputRef,
  completeButtonRef,
  printButtonRef,
  onComplete,
}) {
  const [discount, setDiscount] = useState(null);
  const [cash, setCash] = useState(null);
  const money = (paisa) => formatMoney(paisa, currencyLabel);

  const discountProblem = discountError({
    discount: discount ?? 0,
    subtotal,
    isCashier,
    maxPercent: maxCashierDiscountPercent,
    currencyLabel,
  });
  const appliedDiscount = discountProblem ? 0 : (discount ?? 0);
  const { total, roundOff } = roundToCash(subtotal - appliedDiscount);
  // Empty cash means the customer paid the exact amount, so the sale can complete at once.
  const cashReceived = cash ?? total;
  const change = cashReceived - total;
  const canComplete = canCheckout && !discountProblem && change >= 0;

  function complete(print) {
    if (canComplete && !pending) {
      onComplete({ discount: appliedDiscount, cashReceived, expectedTotal: total, print });
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    complete(false);
  }

  return (
    <form className="grid gap-4" onSubmit={handleSubmit} noValidate aria-label="Checkout">
      <dl className="grid gap-2 text-sm">
        <TotalRow label="Subtotal" value={money(subtotal)} />
      </dl>
      <FormField label="Discount" error={discountProblem}>
        <MoneyInput value={discount} onChange={setDiscount} currencyLabel={currencyLabel} />
      </FormField>
      <dl className="grid gap-2 text-sm">
        {roundOff !== 0 && <TotalRow label="Round off" value={money(roundOff)} />}
        <TotalRow
          label="Total"
          value={<output aria-live="polite">{money(total)}</output>}
          className="text-2xl font-semibold"
        />
      </dl>

      <FormField label="Cash received (F4)">
        <MoneyInput
          ref={cashInputRef}
          value={cash}
          onChange={setCash}
          currencyLabel={currencyLabel}
          placeholder="Exact amount"
          className="h-11 text-lg"
        />
      </FormField>
      <div className="grid grid-cols-4 gap-2">
        <Button type="button" variant="outline" disabled={total === 0} onClick={() => setCash(total)}>
          Exact
        </Button>
        {QUICK_CASH.map((amount) => (
          <Button
            key={amount}
            type="button"
            variant="outline"
            disabled={amount < total}
            onClick={() => setCash(amount)}
          >
            {money(amount)}
          </Button>
        ))}
      </div>
      <dl className="grid gap-2">
        <TotalRow
          label={change < 0 ? 'Short by' : 'Change'}
          value={money(Math.abs(change))}
          className={cn('text-lg font-semibold', change < 0 && 'text-destructive')}
        />
      </dl>

      <FormAlert message={error} />
      <SubmitButton
        ref={completeButtonRef}
        pending={pending}
        pendingLabel="Completing sale"
        icon={CircleCheck}
        disabled={!canComplete || pending}
        className="h-12 text-base"
      >
        Complete sale (F9)
      </SubmitButton>
      <Button
        ref={printButtonRef}
        type="button"
        variant="outline"
        disabled={!canComplete || pending}
        className="h-12 text-base"
        onClick={() => complete(true)}
      >
        <Printer aria-hidden="true" />
        Complete & print (F8)
      </Button>
    </form>
  );
}
