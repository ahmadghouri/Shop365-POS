import {
  BadgePercent,
  Banknote,
  ReceiptText,
  ShoppingBasket,
  TrendingUp,
  Undo2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

const numberFormatter = new Intl.NumberFormat();

const STAT_ITEMS = [
  { label: 'Net sales', icon: Banknote, key: 'netSales', money: true },
  { label: 'Sales', icon: ReceiptText, key: 'saleCount', money: false },
  { label: 'Average basket', icon: ShoppingBasket, key: 'averageBasket', money: true },
  { label: 'Discounts', icon: BadgePercent, key: 'discounts', money: true },
  { label: 'Refunds', icon: Undo2, key: 'refunds', money: true },
  { label: 'Gross profit', icon: TrendingUp, key: 'grossProfit', money: true },
];

/**
 * Headline numbers. `items`: `[{ label, icon, value, note? }]`, `value` as text or undefined while
 * loading. `className` sets the grid columns (by default from the number of cards).
 */
export function StatCards({ items, className }) {
  return (
    <div
      className={cn(
        'grid grid-cols-2 gap-4',
        className ?? (items.length > 4 ? 'md:grid-cols-3 xl:grid-cols-5' : 'xl:grid-cols-4'),
      )}
    >
      {items.map(({ label, icon: Icon, value, note }) => (
        <Card key={label} className="gap-2 py-4" role="group" aria-label={label}>
          <CardHeader className="flex items-center justify-between px-4">
            <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
            <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
          </CardHeader>
          <CardContent className="px-4">
            {value === undefined ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <>
                <p className="text-2xl font-semibold tabular-nums">{value}</p>
                {note && <p className="text-xs text-muted-foreground">{note}</p>}
              </>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** Headline numbers of the sales summary report. Cashiers get no gross profit, so it is skipped. */
export function SummaryCards({ summary, currencyLabel }) {
  const items = summary ? STAT_ITEMS.filter(({ key }) => key in summary) : STAT_ITEMS;
  const format = (value, money) =>
    money ? formatMoney(value, currencyLabel) : numberFormatter.format(value);
  return (
    <StatCards
      items={items.map(({ key, money, ...item }) => ({
        ...item,
        value: summary ? format(summary[key], money) : undefined,
      }))}
      // Six cards sit in two rows of three.
      className={items.length > 5 ? 'md:grid-cols-3' : undefined}
    />
  );
}
