import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from 'recharts';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart';
import { formatMoney } from '@/lib/format';

const SERIES = {
  revenue: { label: 'Sales', color: 'var(--chart-1)' },
  netSales: { label: 'Sales', color: 'var(--chart-1)' },
  grossProfit: { label: 'Gross profit', color: 'var(--chart-2)' },
};
const NAME_LENGTH = 22;

const compactRupees = new Intl.NumberFormat('en-PK', {
  notation: 'compact',
  maximumFractionDigits: 1,
});
const rupeeTick = (paisa) => compactRupees.format(paisa / 100);
const shortName = (name) => (name.length > NAME_LENGTH ? `${name.slice(0, NAME_LENGTH - 1)}…` : name);

/** Tooltip row: series colour, label and the amount as money. */
function moneyRow(currencyLabel) {
  return function MoneyRow(value, name) {
    return (
      <>
        <span
          className="size-2.5 shrink-0 rounded-[2px] bg-(--color-bg)"
          style={{ '--color-bg': `var(--color-${name})` }}
        />
        <span className="flex flex-1 justify-between gap-4 leading-none">
          <span className="text-muted-foreground">{SERIES[name].label}</span>
          <span className="font-mono font-medium text-foreground tabular-nums">
            {formatMoney(value, currencyLabel)}
          </span>
        </span>
      </>
    );
  };
}

/** "<title>. Total Rs 5,000. Highest: 05-Dec-2026, Rs 1,200." for screen readers. */
function describe(title, data, key, labelOf, currencyLabel) {
  const total = data.reduce((sum, row) => sum + row[key], 0);
  const top = data.reduce((best, row) => (row[key] > (best?.[key] ?? 0) ? row : best), null);
  const highest = top ? ` Highest: ${labelOf(top)}, ${formatMoney(top[key], currencyLabel)}.` : '';
  return `${title}. Total ${formatMoney(total, currencyLabel)}.${highest}`;
}

/**
 * Bar chart of money `series` (keys of SERIES) per period, x-axis from `xKey`.
 * `formatX` labels the ticks, `formatLabel` the tooltip and the screen reader summary.
 */
export function SalesBarChart({ title, data, xKey, formatX, formatLabel, series, currencyLabel }) {
  const config = Object.fromEntries(series.map((key) => [key, SERIES[key]]));
  const labelOf = (row) => formatLabel(row[xKey]);

  return (
    <ChartContainer
      config={config}
      className="aspect-auto h-64 w-full"
      role="img"
      aria-label={describe(title, data, series[0], labelOf, currencyLabel)}
    >
      <BarChart data={data} margin={{ top: 8, right: 4, left: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey={xKey}
          tickFormatter={formatX}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={4}
        />
        <YAxis tickFormatter={rupeeTick} tickLine={false} axisLine={false} width={44} />
        <ChartTooltip
          cursor={{ fillOpacity: 0.5 }}
          content={
            <ChartTooltipContent
              labelFormatter={(_, payload) => labelOf(payload[0].payload)}
              formatter={moneyRow(currencyLabel)}
            />
          }
        />
        {series.length > 1 && <ChartLegend content={<ChartLegendContent />} />}
        {series.map((key) => (
          <Bar key={key} dataKey={key} fill={`var(--color-${key})`} radius={[3, 3, 0, 0]} />
        ))}
      </BarChart>
    </ChartContainer>
  );
}

/** Horizontal bars of `rows` (`{ id, name, value }`, largest first) with the amount at each bar. */
export function RankedBarChart({ title, rows, currencyLabel }) {
  const list = rows.map((row) => `${row.name} ${formatMoney(row.value, currencyLabel)}`).join(', ');

  return (
    <ChartContainer
      config={{ value: SERIES.revenue }}
      className="aspect-auto w-full"
      style={{ height: rows.length * 36 + 8 }}
      role="img"
      aria-label={`${title}: ${list}.`}
    >
      <BarChart data={rows} layout="vertical" margin={{ left: 0, right: 72 }}>
        <XAxis type="number" dataKey="value" hide />
        <YAxis
          type="category"
          dataKey="name"
          tickFormatter={shortName}
          tickLine={false}
          axisLine={false}
          width={160}
        />
        <Bar dataKey="value" fill="var(--color-value)" radius={4} barSize={22}>
          <LabelList
            dataKey="value"
            position="right"
            className="fill-foreground"
            formatter={(value) => formatMoney(value, currencyLabel)}
          />
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
