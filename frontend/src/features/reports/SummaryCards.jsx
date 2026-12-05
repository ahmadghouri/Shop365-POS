import { Banknote, ReceiptText, ShoppingBasket, TrendingUp, Undo2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

const numberFormatter = new Intl.NumberFormat();

const STAT_ITEMS = [
  { label: 'Net sales', icon: Banknote, key: 'netSales', money: true },
  { label: 'Sales', icon: ReceiptText, key: 'saleCount', money: false },
  { label: 'Average basket', icon: ShoppingBasket, key: 'averageBasket', money: true },
  { label: 'Refunds', icon: Undo2, key: 'refunds', money: true },
  { label: 'Gross profit', icon: TrendingUp, key: 'grossProfit', money: true },
];

/** Headline numbers of the sales summary report. Cashiers get no gross profit, so it is skipped. */
export function SummaryCards({ summary, currencyLabel }) {
  const items = summary ? STAT_ITEMS.filter(({ key }) => key in summary) : STAT_ITEMS;
  return (
    <div
      className={cn(
        'grid grid-cols-2 gap-4',
        items.length > 4 ? 'md:grid-cols-3 xl:grid-cols-5' : 'xl:grid-cols-4',
      )}
    >
      {items.map(({ label, icon: Icon, key, money }) => (
        <Card key={label} className="gap-2 py-4" role="group" aria-label={label}>
          <CardHeader className="flex items-center justify-between px-4">
            <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
            <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
          </CardHeader>
          <CardContent className="px-4">
            {summary ? (
              <p className="text-2xl font-semibold tabular-nums">
                {money
                  ? formatMoney(summary[key], currencyLabel)
                  : numberFormatter.format(summary[key])}
              </p>
            ) : (
              <Skeleton className="h-8 w-24" />
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
