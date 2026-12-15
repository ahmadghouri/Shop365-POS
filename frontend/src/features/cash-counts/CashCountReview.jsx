import { StatusBadge } from '@/components/StatusBadge';
import { PAYMENT_METHOD_LABELS } from '@/features/sales/payment-methods';
import { formatMoney } from '@/lib/format';

/** The count's review badge, with who approved or rejected it and the reason they gave. */
export function CashCountStatus({ count }) {
  const { review } = count;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <StatusBadge status={count.status === 'pending' ? 'awaiting_approval' : count.status} />
      {review && (
        <span className="text-sm text-muted-foreground">
          by {review.by.name}
          {review.note && `: ${review.note}`}
        </span>
      )}
    </div>
  );
}

/** `[{ method, account, amount }]`: money per payment method and the account it goes to. */
export function CashPostings({ postings, currencyLabel }) {
  if (postings.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing to send.</p>;
  }
  return (
    <ul className="grid gap-0.5 text-sm">
      {postings.map(({ method, account, amount }) => (
        <li key={method} className="flex justify-between gap-3">
          <span>
            {PAYMENT_METHOD_LABELS[method]}{' '}
            <span className="text-muted-foreground">
              {account ? `to ${account.name}` : '(No account set)'}
            </span>
          </span>
          <span className="tabular-nums">{formatMoney(amount, currencyLabel)}</span>
        </li>
      ))}
    </ul>
  );
}
