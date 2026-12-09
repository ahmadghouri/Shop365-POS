import { useId, useState } from 'react';
import { toast } from 'sonner';
import { FormDialog } from '@/components/FormDialog';
import { FormAlert } from '@/components/form/FormAlert';
import { FormField } from '@/components/form/FormField';
import { MoneyInput } from '@/components/form/MoneyInput';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/auth-context';
import { useOfflineQueue } from '@/features/offline/use-offline-queue';
import { PAYMENT_METHOD_LABELS } from '@/features/sales/payment-methods';
import { useSettings } from '@/features/settings/use-settings';
import { formatMoney } from '@/lib/format';
import { createRequestId } from '@/lib/request-id';
import { cn } from '@/lib/utils';
import { fieldErrorsFromApi } from '@/lib/validation';
import { CashPostings } from './CashCountReview';
import { CashDifference } from './CashDifference';
import { expectedParts } from './expected-cash';
import { useCashToday, useCreateCashCount } from './use-cash-counts';

// Pakistani notes in rupees, as the backend accepts them.
const NOTE_VALUES = [5000, 1000, 500, 100, 50, 20, 10];

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

/** What approval sends: the handed-over cash and the open period's money of the other methods. */
function AfterApproval({ salesMoney, handOver, currencyLabel }) {
  const postings = salesMoney
    .map(({ method, takings, account }) => ({
      method,
      account,
      amount: method === 'cash' ? handOver : takings,
    }))
    .filter((posting) => posting.amount !== 0);
  const missing = postings.filter((posting) => !posting.account);

  return (
    <section className="grid gap-2 rounded-md border p-3">
      <h3 className="text-sm font-medium">Goes to the accounts after approval</h3>
      <p className="text-xs text-muted-foreground">
        Nothing moves until a manager approves this count.
      </p>
      <CashPostings postings={postings} currencyLabel={currencyLabel} />
      {missing.length > 0 && (
        <p className="text-xs text-destructive">
          A manager cannot approve this count until an account is chosen for{' '}
          {listFormat.format(missing.map(({ method }) => PAYMENT_METHOD_LABELS[method]))} in
          Settings under Sales money.
        </p>
      )}
    </section>
  );
}

function SummaryRow({ label, className, children }) {
  return (
    <div className={cn('flex justify-between gap-3', className)}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

/** The cashier counts the drawer note by note, keeps a float and sees what they hand over. */
export function CashCountDialog({ onClose }) {
  const idPrefix = useId();
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const cashToday = useCashToday();
  const { items: offlineBills } = useOfflineQueue();
  const createCount = useCreateCashCount();
  const [clientRequestId] = useState(createRequestId);
  const [noteCounts, setNoteCounts] = useState({});
  const [coins, setCoins] = useState(null);
  const [kept, setKept] = useState(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const expected = cashToday.data?.expected;
  const unsyncedBills = offlineBills.filter((bill) => bill.user.id === user.id).length;
  const counted = NOTE_VALUES.reduce(
    (sum, value) => sum + value * 100 * (noteCounts[value] ?? 0),
    coins ?? 0,
  );
  const handOver = counted - (kept ?? 0);
  const keptError = fieldErrorsFromApi(createCount.error).retained;

  function setCount(value, text) {
    if (/^\d*$/.test(text)) {
      setNoteCounts((current) => ({ ...current, [value]: text === '' ? undefined : Number(text) }));
      setError(null);
    }
  }

  async function handleSubmit() {
    if (counted === 0) {
      setError('Enter the notes and coins in your drawer');
      return;
    }

    try {
      await createCount.mutateAsync({
        clientRequestId,
        notes: Object.fromEntries(Object.entries(noteCounts).filter(([, count]) => count)),
        coins: coins || undefined,
        retained: kept || undefined,
        note: note.trim() || undefined,
      });
      toast.success('Cash count saved. It waits for a manager to approve it.');
      onClose();
    } catch {
      // The dialog shows the request error.
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title="Count cash"
      description="Count the cash in your drawer before you close."
      submitLabel="Save count"
      pendingLabel="Saving..."
      pending={createCount.isPending}
      error={error ?? createCount.error ?? cashToday.error}
      onSubmit={handleSubmit}
    >
      {unsyncedBills > 0 && (
        <FormAlert
          variant="default"
          message={`${unsyncedBills} offline bill(s) are not synced yet, so the expected cash leaves them out. Sync them first.`}
        />
      )}
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Notes (how many of each)</legend>
        {NOTE_VALUES.map((value) => (
          <div key={value} className="grid grid-cols-[5.5rem_1fr_7rem] items-center gap-3">
            <Label htmlFor={`${idPrefix}-${value}`}>{money(value * 100)}</Label>
            <Input
              id={`${idPrefix}-${value}`}
              inputMode="numeric"
              autoComplete="off"
              maxLength={5}
              placeholder="0"
              value={noteCounts[value] ?? ''}
              onChange={(event) => setCount(value, event.target.value)}
            />
            <span className="text-right text-sm tabular-nums text-muted-foreground">
              {money(value * 100 * (noteCounts[value] ?? 0))}
            </span>
          </div>
        ))}
      </fieldset>
      <FormField label="Coins (total)">
        <MoneyInput
          currencyLabel={settings?.currencyLabel}
          value={coins}
          onChange={(next) => {
            setCoins(next);
            setError(null);
          }}
        />
      </FormField>
      <FormField
        label="Keep in drawer (float)"
        hint="Cash you leave for change. Your next count starts with it."
        error={keptError}
      >
        <MoneyInput
          currencyLabel={settings?.currencyLabel}
          placeholder="0"
          value={kept}
          onChange={(next) => {
            setKept(next);
            createCount.reset();
          }}
        />
      </FormField>
      <FormField label="Note (optional)">
        <Input
          autoComplete="off"
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </FormField>
      <dl className="grid gap-2 rounded-md border p-3 text-sm">
        {expected &&
          expectedParts(expected).map(([label, amount]) => (
            <SummaryRow key={label} label={label} className="text-muted-foreground">
              {money(amount)}
            </SummaryRow>
          ))}
        <SummaryRow label="Expected" className="font-medium">
          {expected ? money(expected.total) : <Skeleton className="h-5 w-20" />}
        </SummaryRow>
        <SummaryRow label="Counted" className="font-medium">
          {money(counted)}
        </SummaryRow>
        <SummaryRow label="Difference" className="font-semibold">
          {expected ? (
            <CashDifference
              difference={counted - expected.total}
              currencyLabel={settings?.currencyLabel}
            />
          ) : (
            <Skeleton className="h-5 w-20" />
          )}
        </SummaryRow>
        <SummaryRow label="Hand over" className="border-t pt-2 font-semibold">
          {money(handOver)}
        </SummaryRow>
      </dl>
      {cashToday.data && (
        <AfterApproval
          salesMoney={cashToday.data.salesMoney}
          handOver={handOver}
          currencyLabel={settings?.currencyLabel}
        />
      )}
    </FormDialog>
  );
}
