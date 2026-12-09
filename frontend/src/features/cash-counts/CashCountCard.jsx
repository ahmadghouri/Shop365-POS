import { useId, useState } from 'react';
import { Calculator } from 'lucide-react';
import { FormAlert } from '@/components/form/FormAlert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime, formatMoney } from '@/lib/format';
import { CashCountDialog } from './CashCountDialog';
import { CashCountStatus, CashPostings } from './CashCountReview';
import { CashDifference } from './CashDifference';
import { useCashToday } from './use-cash-counts';

function Stat({ label, children }) {
  return (
    <div className="grid gap-1 rounded-md border p-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

/**
 * The cashier's drawer count: the open period and what the drawer should hold, the latest count
 * with its review, and a button to count. Counting waits while a count waits for approval.
 */
export function CashCountCard({ currencyLabel, timeZone }) {
  const { data, error } = useCashToday();
  const [counting, setCounting] = useState(false);
  const waitingId = useId();
  const pending = data?.pending;
  // A waiting count is always the cashier's latest, even when it is from an earlier day.
  const latest = pending ?? data?.cashCounts[0];
  const money = (paisa) => formatMoney(paisa, currencyLabel);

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
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Counted at">{formatDateTime(latest.createdAt, timeZone)}</Stat>
          <Stat label="Counted">{money(latest.counted)}</Stat>
          <Stat label="Expected">{money(latest.expected.total)}</Stat>
          <Stat label="Difference">
            <CashDifference difference={latest.difference} currencyLabel={currencyLabel} />
          </Stat>
        </dl>
        <CashCountStatus count={latest} />
        {latest.status === 'approved' && (
          <div className="grid gap-1">
            <p className="text-sm font-medium">Sent to accounts</p>
            <CashPostings postings={latest.postings} currencyLabel={currencyLabel} />
          </div>
        )}
        {openPeriod()}
      </div>
    );
  }

  return (
    <Card>
      {/* On a phone the button moves under the description instead of squeezing it. */}
      <CardHeader className="max-sm:has-data-[slot=card-action]:grid-cols-1">
        <CardTitle role="heading" aria-level={2}>
          Cash count
        </CardTitle>
        <CardDescription>
          Count your drawer note by note before you close. A manager then approves the count.
        </CardDescription>
        <CardAction className="max-sm:col-start-1 max-sm:row-start-3">
          <Button
            disabled={Boolean(pending)}
            aria-describedby={pending ? waitingId : undefined}
            onClick={() => setCounting(true)}
          >
            <Calculator aria-hidden="true" />
            Count cash
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>{body()}</CardContent>
      {counting && <CashCountDialog onClose={() => setCounting(false)} />}
    </Card>
  );
}
