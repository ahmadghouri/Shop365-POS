import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown, CircleCheck, Printer } from 'lucide-react';
import { FormAlert } from '@/components/form/FormAlert';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { SubmitButton } from '@/components/form/SubmitButton';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { CustomerPicker } from '@/features/customers/CustomerPicker';
import { OTHER_PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from '@/features/sales/payment-methods';
import { useShortcuts } from '@/features/shortcuts/shortcuts';
import { formatMoney } from '@/lib/format';
import { roundToCash } from '@/lib/pricing';
import { cn } from '@/lib/utils';

/** Common notes, in paisa: Rs 500, Rs 1,000 and Rs 5,000. */
const QUICK_CASH = [50_000, 100_000, 500_000];
/** The backend accepts a payment reference of at most this many characters. */
const MAX_REFERENCE_LENGTH = 40;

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

// Margin left after the discount, as a % of the total like the margins report.
function marginText(total, cost, money) {
  const margin = total - cost;
  return total > 0 ? `${money(margin)} (${Math.round((margin * 1000) / total) / 10}%)` : money(margin);
}

/** Mirrors the backend khata checks; the backend still decides (CREDIT_LIMIT_EXCEEDED). */
function creditError({ customer, credit, total, currencyLabel }) {
  if (credit > total) {
    return 'The khata amount cannot be more than the total.';
  }
  if (credit > 0 && customer.creditLimit === 0) {
    return 'No credit limit set for this customer.';
  }
  const available = customer.creditLimit - customer.balance;
  if (credit > 0 && credit > available) {
    const left = formatMoney(Math.max(0, available), currencyLabel);
    return `Only ${left} is left in this customer's credit limit.`;
  }
  return null;
}

/**
 * Customer, discount, totals, khata and payment (cash with change, or one non-cash method). Mount
 * it with `key={requestId}` so a new sale starts empty and on cash. `onComplete` receives
 * `{ discount, cashReceived, expectedTotal, customerId, creditAmount, print }` (no customer fields
 * for a walk-in sale); a non-cash sale sends `paymentMethod` and `paymentReference` instead of
 * `cashReceived`. `print` is true for "Complete & print". `offline` allows only a cash sale without a
 * customer: khata and the other methods need the server. `cost` (from `cartCost`) adds the bill's cost
 * and margin when it is not undefined.
 */
export function CheckoutPanel({
  subtotal,
  cost,
  canCheckout,
  isCashier,
  maxCashierDiscountPercent,
  currencyLabel,
  offline,
  pending,
  error,
  onComplete,
}) {
  const [discount, setDiscount] = useState(null);
  const [cash, setCash] = useState(null);
  const [customer, setCustomer] = useState(null);
  const [credit, setCredit] = useState(null);
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const customerButtonRef = useRef(null);
  const discountInputRef = useRef(null);
  const creditInputRef = useRef(null);
  const cashInputRef = useRef(null);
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
  const activeCustomer = offline ? null : customer;
  const creditAmount = activeCustomer ? (credit ?? 0) : 0;
  const creditProblem =
    activeCustomer && creditError({ customer, credit: creditAmount, total, currencyLabel });
  // The rest is paid by the method. Empty cash means the exact amount, so the sale can complete at once.
  const amountDue = total - creditAmount;
  const isCash = offline || method === 'cash';
  const cashReceived = cash ?? amountDue;
  const change = isCash ? cashReceived - amountDue : 0;
  const canComplete = canCheckout && !discountProblem && !creditProblem && change >= 0;
  const trimmedReference = reference.trim();

  function complete(print) {
    if (canComplete && !pending) {
      onComplete({
        discount: appliedDiscount,
        ...(isCash
          ? { cashReceived }
          : {
              paymentMethod: method,
              ...(trimmedReference ? { paymentReference: trimmedReference } : {}),
            }),
        expectedTotal: total,
        ...(activeCustomer ? { customerId: activeCustomer.id, creditAmount } : {}),
        print,
      });
    }
  }

  useShortcuts({
    customer: () => customerButtonRef.current?.click(),
    discount: () => discountInputRef.current?.focus(),
    khata: () => creditInputRef.current?.focus(),
    cash: () => {
      // The cash box only exists on cash, so render it before focusing.
      flushSync(() => setMethod('cash'));
      cashInputRef.current?.focus();
    },
    exactCash: () => {
      setMethod('cash');
      setCash(amountDue);
    },
    otherPayment: !offline && (() => setMenuOpen(true)),
    completePrint: () => complete(true),
    complete: () => complete(false),
  });

  function handleSubmit(event) {
    event.preventDefault();
    complete(false);
  }

  return (
    <form className="grid gap-4" onSubmit={handleSubmit} noValidate aria-label="Checkout">
      {offline ? (
        <p className="text-sm text-muted-foreground">
          Cash sales only while offline. Khata and other payment methods need the internet.
        </p>
      ) : (
        <FormField label="Customer">
          <CustomerPicker
            value={customer}
            onChange={(next) => {
              setCustomer(next);
              setCredit(null);
            }}
            currencyLabel={currencyLabel}
            buttonRef={customerButtonRef}
          />
        </FormField>
      )}
      <dl className="grid gap-2 text-sm">
        <TotalRow label="Subtotal" value={money(subtotal)} />
      </dl>
      <FormField label="Discount" error={discountProblem}>
        <MoneyInput
          ref={discountInputRef}
          value={discount}
          onChange={setDiscount}
          currencyLabel={currencyLabel}
        />
      </FormField>
      <dl className="grid gap-2 text-sm">
        {roundOff !== 0 && <TotalRow label="Round off" value={money(roundOff)} />}
        <TotalRow
          label="Total"
          value={<output aria-live="polite">{money(total)}</output>}
          className="text-2xl font-semibold"
        />
      </dl>
      {cost !== undefined && (
        <dl aria-label="Cost and margin" className="grid gap-2 text-sm text-muted-foreground">
          <TotalRow label="Cost" value={cost === null ? 'Not known for every item' : money(cost)} />
          {cost !== null && <TotalRow label="Margin" value={marginText(total, cost, money)} />}
        </dl>
      )}

      {activeCustomer && (
        <FormField
          label="On khata"
          error={creditProblem}
          hint={
            customer.creditLimit > 0
              ? `Owes ${money(customer.balance)} of a ${money(customer.creditLimit)} limit.`
              : `Owes ${money(customer.balance)}. No credit allowed.`
          }
        >
          <MoneyInput
            ref={creditInputRef}
            value={credit}
            onChange={setCredit}
            currencyLabel={currencyLabel}
          />
        </FormField>
      )}
      {isCash && creditAmount > 0 && (
        <dl className="grid gap-2">
          <TotalRow label="Cash due" value={money(amountDue)} className="text-lg font-semibold" />
        </dl>
      )}

      {isCash ? (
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
      ) : (
        <div className="grid gap-4">
          <dl className="grid gap-2">
            <TotalRow
              label={`Paid by ${PAYMENT_METHOD_LABELS[method]}`}
              value={money(amountDue)}
              className="text-lg font-semibold"
            />
          </dl>
          <FormField label="Reference" hint="Optional, for example the transaction ID.">
            <Input
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              maxLength={MAX_REFERENCE_LENGTH}
              autoComplete="off"
            />
          </FormField>
        </div>
      )}
      {/* The Other menu keeps its place in both modes, so it stays mounted while switching. */}
      <div className={cn('grid gap-2', isCash && !offline ? 'grid-cols-3' : 'grid-cols-2')}>
        {isCash ? (
          <>
            <Button
              type="button"
              variant="outline"
              disabled={amountDue === 0}
              onClick={() => setCash(amountDue)}
            >
              Exact
            </Button>
            {QUICK_CASH.map((amount) => (
              <Button
                key={amount}
                type="button"
                variant="outline"
                disabled={amount < amountDue}
                onClick={() => setCash(amount)}
              >
                {money(amount)}
              </Button>
            ))}
          </>
        ) : (
          <Button type="button" variant="outline" onClick={() => setMethod('cash')}>
            Cash
          </Button>
        )}
        {!offline && (
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" className={cn(isCash && 'col-span-2')}>
                Other
                <ChevronDown aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {OTHER_PAYMENT_METHODS.map((option) => (
                <DropdownMenuItem key={option} onSelect={() => setMethod(option)}>
                  {PAYMENT_METHOD_LABELS[option]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {isCash && (
        <dl className="grid gap-2">
          <TotalRow
            label={change < 0 ? 'Short by' : 'Change'}
            value={money(Math.abs(change))}
            className={cn('text-lg font-semibold', change < 0 && 'text-destructive')}
          />
        </dl>
      )}

      <FormAlert message={error} />
      <SubmitButton
        pending={pending}
        pendingLabel="Completing sale"
        icon={CircleCheck}
        disabled={!canComplete || pending}
        className="h-12 text-base"
      >
        Complete sale (F9)
      </SubmitButton>
      <Button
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
