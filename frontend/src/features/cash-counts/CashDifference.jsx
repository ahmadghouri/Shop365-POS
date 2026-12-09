import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

/** "Matches", "Short by Rs 50" in red, or "Over by Rs 20" for counted cash less expected cash. */
export function CashDifference({ difference, currencyLabel, className }) {
  const amount = formatMoney(Math.abs(difference), currencyLabel);
  let text = 'Matches';
  if (difference < 0) {
    text = `Short by ${amount}`;
  } else if (difference > 0) {
    text = `Over by ${amount}`;
  }
  return <span className={cn(difference < 0 && 'text-destructive', className)}>{text}</span>;
}
