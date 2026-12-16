import { Link } from 'react-router';
import { CalendarDays, CalendarRange, Coins, PackageX, TrendingDown, TrendingUp } from 'lucide-react';
import { FormAlert } from '@/components/form/FormAlert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { RankedBarChart, SalesBarChart } from '@/features/reports/LazyCharts';
import { monthStart } from '@/features/reports/use-date-range-params';
import {
  useProfit,
  useSalesByDay,
  useSalesByMonth,
  useStockLoss,
  useTopProducts,
} from '@/features/reports/use-reports';
import { formatDate, formatMoney, formatMonth } from '@/lib/format';
import { cn } from '@/lib/utils';

const TOP_ROWS = 5;

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

/** Change from `before` to `now` in % (one decimal), or null when there is nothing to compare. */
const percentChange = (now, before) =>
  before > 0 ? Math.round(((now - before) * 1000) / before) / 10 : null;

function StatCard({ label, icon: Icon, value, note, className }) {
  return (
    <Card className="gap-2 py-4" role="group" aria-label={label}>
      <CardHeader className="flex items-center justify-between px-4">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
      </CardHeader>
      <CardContent className="grid gap-1 px-4">
        {value === undefined ? (
          <Skeleton className="h-8 w-24" />
        ) : (
          <p className={cn('text-2xl font-semibold tabular-nums', className)}>{value}</p>
        )}
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </CardContent>
    </Card>
  );
}

function ChartCard({ title, description, query, isEmpty, emptyMessage, children }) {
  let body = children;
  if (query.isError) {
    body = <FormAlert message={query.error.message} />;
  } else if (query.isPending) {
    body = <Skeleton className="h-64 w-full" />;
  } else if (isEmpty) {
    body = <p className="py-10 text-center text-sm text-muted-foreground">{emptyMessage}</p>;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}

/** Owner overview: this month against last month, stock loss, daily and monthly sales, best sellers. */
export function SalesOverview({ today, currencyLabel }) {
  const thisMonth = monthStart(today);
  const monthRange = { dateFrom: thisMonth, dateTo: today };
  const daily = useSalesByDay({ dateFrom: monthStart(today, -1), dateTo: today });
  const monthly = useSalesByMonth({});
  const top = useTopProducts({ ...monthRange, limit: TOP_ROWS });
  const profit = useProfit(monthRange);
  const stockLoss = useStockLoss(monthRange);
  const money = (paisa) => formatMoney(paisa, currencyLabel);

  const days = daily.data?.days ?? [];
  const current = days.filter((row) => row.date >= thisMonth);
  const previous = days.filter((row) => row.date < thisMonth);
  // Same days of last month, so a half month is not compared with a whole one.
  const previousToDate = previous.filter((row) => row.date.slice(8) <= today.slice(8));
  const change = percentChange(sum(current, 'revenue'), sum(previousToDate, 'revenue'));
  const loaded = Boolean(daily.data);
  const loss = stockLoss.data;
  const writeOffCount = loss && `${loss.count} write-off${loss.count === 1 ? '' : 's'}`;

  const topRows = (top.data ?? []).map((row) => ({
    id: row.productId,
    name: row.name,
    value: row.revenue,
  }));
  const categoryRows = (profit.data?.categories ?? [])
    .map((row) => ({ id: row.id, name: row.name, value: row.revenue }))
    .sort((a, b) => b.value - a.value)
    .slice(0, TOP_ROWS);
  const noSalesThisMonth = 'No sales this month yet.';

  return (
    <section className="grid gap-6" aria-label="Sales overview">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">This month at a glance</h2>
        <Button asChild variant="outline" size="sm">
          <Link to="/reports">All reports</Link>
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-5">
        <StatCard
          label="This month"
          icon={CalendarDays}
          value={loaded ? money(sum(current, 'revenue')) : undefined}
          note={loaded && `${sum(current, 'saleCount')} bills, after refunds`}
        />
        <StatCard
          label="Last month"
          icon={CalendarRange}
          value={loaded ? money(sum(previous, 'revenue')) : undefined}
          note={formatMonth(monthStart(today, -1).slice(0, 7))}
        />
        <StatCard
          label="Vs last month"
          icon={change !== null && change < 0 ? TrendingDown : TrendingUp}
          value={loaded ? (change === null ? '-' : `${change > 0 ? '+' : ''}${change}%`) : undefined}
          className={cn(change > 0 && 'text-success', change < 0 && 'text-destructive')}
          note={loaded && `Same days last month: ${money(sum(previousToDate, 'revenue'))}`}
        />
        <StatCard
          label="Profit this month"
          icon={Coins}
          value={loaded ? money(sum(current, 'grossProfit')) : undefined}
          note="Gross profit, after refunds"
        />
        <StatCard
          label="Stock loss this month"
          icon={PackageX}
          value={loss ? money(loss.total) : undefined}
          className={cn(loss?.total > 0 && 'text-destructive')}
          note={
            loss &&
            (loaded
              ? `${writeOffCount}. Profit after losses: ${money(sum(current, 'grossProfit') - loss.total)}`
              : writeOffCount)
          }
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartCard
          title="Daily sales"
          description={`${formatMonth(thisMonth.slice(0, 7))}, after refunds.`}
          query={daily}
          isEmpty={current.every((row) => row.saleCount === 0 && row.refunds === 0)}
          emptyMessage={noSalesThisMonth}
        >
          <SalesBarChart
            title="Daily sales this month"
            data={current}
            xKey="date"
            formatX={(date) => String(Number(date.slice(8)))}
            formatLabel={formatDate}
            series={['revenue']}
            currencyLabel={currencyLabel}
          />
        </ChartCard>
        <ChartCard
          title="Monthly sales"
          description="Last 12 months: sales after refunds and gross profit."
          query={monthly}
          isEmpty={monthly.data?.months.every((row) => row.saleCount === 0 && row.refunds === 0)}
          emptyMessage="No sales in the last 12 months."
        >
          <SalesBarChart
            title="Monthly sales, last 12 months"
            data={monthly.data?.months ?? []}
            xKey="month"
            formatX={(month) => formatMonth(month, { withYear: false })}
            formatLabel={formatMonth}
            series={['revenue', 'grossProfit']}
            currencyLabel={currencyLabel}
          />
        </ChartCard>
        <ChartCard
          title="Top products"
          description="This month, by sales before bill discounts."
          query={top}
          isEmpty={topRows.length === 0}
          emptyMessage={noSalesThisMonth}
        >
          <RankedBarChart title="Top products this month" rows={topRows} currencyLabel={currencyLabel} />
        </ChartCard>
        <ChartCard
          title="Sales by category"
          description="This month, after bill discounts and refunds."
          query={profit}
          isEmpty={categoryRows.length === 0}
          emptyMessage={noSalesThisMonth}
        >
          <RankedBarChart
            title="Sales by category this month"
            rows={categoryRows}
            currencyLabel={currencyLabel}
          />
        </ChartCard>
      </div>
    </section>
  );
}
