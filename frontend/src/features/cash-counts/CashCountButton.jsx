import { useId, useState } from 'react';
import { Calculator } from 'lucide-react';
import { FormAlert } from '@/components/form/FormAlert';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime, formatMoney } from '@/lib/format';
import { CashCountDialog } from './CashCountDialog';
import { CashCountStatus, CashPostings } from './CashCountReview';
import { CashDifference } from './CashDifference';
import { useCashToday } from './use-cash-counts';

function Stat({ label, children }) {
  return (
    <div className="grid gap-1 rounded-md border p-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

/**
 * The signed-in user's drawer: the open period and what the drawer should hold, the latest count
 * with its review, and a button to count. Counting waits while a count waits for approval.
 */
function CashCountPanel() {
  const { data: settings } = useSettings();
  const { data, error } = useCashToday();
  const [counting, setCounting] = useState(false);
  const waitingId = useId();
  const pending = data?.pending;
  // A waiting count is always the latest, even when it is from an earlier day.
  const latest = pending ?? data?.cashCounts[0];
  const timeZone = settings?.timezone;
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);

  function openPeriod() {
    if (pending) {
      return (
        <p id={waitingId} className="text-sm text-muted-foreground">
          Your last count is waiting for approval. Count again after it is reviewed.
        </p>
      );
    }
    const { since } = data.period;
    return (
      <div className="grid gap-1 text-sm text-muted-foreground">
        <p>
          {latest ? 'Your drawer should now hold' : 'Not counted yet today. Your drawer should hold'}{' '}
          {money(data.expected.total)}.
        </p>
        <p>
          {since
            ? `Your next count covers everything since ${formatDateTime(since, timeZone)}.`
            : 'This is your first count, so it covers all your sales so far.'}
        </p>
      </div>
    );
  }

  function body() {
    if (error) {
      return <FormAlert message={error.message} />;
    }
    if (!data) {
      return <Skeleton className="h-16 w-full" />;
    }
    if (!latest) {
      return openPeriod();
    }
    return (
      <div className="grid gap-3">
        <dl className="grid grid-cols-2 gap-3">
          <Stat label="Counted at">{formatDateTime(latest.createdAt, timeZone)}</Stat>
          <Stat label="Counted">{money(latest.counted)}</Stat>
          <Stat label="Expected">{money(latest.expected.total)}</Stat>
          <Stat label="Difference">
            <CashDifference difference={latest.difference} currencyLabel={settings?.currencyLabel} />
          </Stat>
        </dl>
        <CashCountStatus count={latest} />
        {latest.status === 'approved' && (
          <div className="grid gap-1">
            <p className="text-sm font-medium">Sent to accounts</p>
            <CashPostings postings={latest.postings} currencyLabel={settings?.currencyLabel} />
          </div>
        )}
        {openPeriod()}
      </div>
    );
  }

  return (
    <div className="grid gap-4 px-4 pb-4">
      {body()}
      <Button
        disabled={!data || Boolean(pending)}
        aria-describedby={pending ? waitingId : undefined}
        onClick={() => setCounting(true)}
      >
        <Calculator aria-hidden="true" />
        Count cash
      </Button>
      {counting && <CashCountDialog onClose={() => setCounting(false)} />}
    </div>
  );
}

/** Till header button that opens the drawer count of whoever is selling. */
export function CashCountButton() {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost">
          <Calculator aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">Cash count</span>
        </Button>
      </SheetTrigger>
      <SheetContent className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Cash count</SheetTitle>
          <SheetDescription>
            Count your drawer note by note before you close. Then it waits for approval.
          </SheetDescription>
        </SheetHeader>
        <CashCountPanel />
      </SheetContent>
    </Sheet>
  );
}
