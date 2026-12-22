import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatMoney } from '@/lib/format';

const CHANNEL_LABELS = Object.freeze({ till: 'Shop (till)', online: 'Online (Shop365)' });
const numberFormatter = new Intl.NumberFormat();

/**
 * Shop and online sales side by side (`byChannel` of the sales summary). Shown only once the
 * range has an online sale, so a shop without Shop365 sees nothing new.
 */
export function ChannelSplit({ rows, currencyLabel }) {
  if (!rows?.some((row) => row.channel === 'online' && row.saleCount > 0)) {
    return null;
  }
  const money = (paisa) => formatMoney(paisa, currencyLabel);
  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Shop and online
        </CardTitle>
        <CardDescription>
          Online sales are Shop365 orders that were delivered. Refunds are only taken at the till.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-3 sm:grid-cols-2">
          {rows.map((row) => (
            <div
              key={row.channel}
              className="grid gap-1 rounded-md border p-3"
              role="group"
              aria-label={CHANNEL_LABELS[row.channel]}
            >
              <dt className="text-sm text-muted-foreground">{CHANNEL_LABELS[row.channel]}</dt>
              <dd className="text-xl font-semibold tabular-nums">{money(row.netSales)}</dd>
              <dd className="text-sm text-muted-foreground">
                {numberFormatter.format(row.saleCount)} sales
                {'grossProfit' in row && `, profit ${money(row.grossProfit)}`}
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
