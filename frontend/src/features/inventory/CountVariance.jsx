import { DataTable } from '@/components/data-table/DataTable';
import { DetailList } from '@/components/DetailList';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { useSettings } from '@/features/settings/use-settings';
import { formatMoney, formatQuantity } from '@/lib/format';

const signed = (text, value) => (value > 0 ? `+${text}` : text);

/** Variance report of a completed count: shortage and excess lines, quantities and values. */
export function CountVariance({ count }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const showCost = can(user, 'reports');
  const { summary } = count;
  const lines = count.items.filter((item) => item.variance);

  const columns = [
    {
      id: 'product',
      header: 'Product',
      className: 'min-w-40 font-medium whitespace-normal',
      cell: (item) => item.productName,
    },
    {
      id: 'system',
      header: 'In stock',
      className: 'text-right tabular-nums',
      cell: (item) => formatQuantity(item.systemQuantity, item.unitType),
    },
    {
      id: 'counted',
      header: 'Counted',
      className: 'text-right tabular-nums',
      cell: (item) => formatQuantity(item.countedQuantity, item.unitType),
    },
    {
      id: 'variance',
      header: 'Difference',
      className: 'text-right tabular-nums',
      cell: (item) => signed(formatQuantity(item.variance, item.unitType), item.variance),
    },
    ...(showCost
      ? [
          {
            id: 'value',
            header: 'Value',
            className: 'text-right tabular-nums',
            cell: (item) => signed(money(item.varianceValue), item.varianceValue),
          },
        ]
      : []),
  ];

  return (
    <div className="grid gap-4">
      <DetailList
        items={[
          ['Counted lines', `${summary.countedCount} of ${summary.itemCount}`],
          [
            'Shortage',
            `${summary.shortageCount} lines${showCost ? `, ${money(-summary.shortageValue)}` : ''}`,
          ],
          [
            'Excess',
            `${summary.excessCount} lines${showCost ? `, ${signed(money(summary.excessValue), summary.excessValue)}` : ''}`,
          ],
          ...(showCost ? [['Net variance', signed(money(summary.netValue), summary.netValue)]] : []),
        ]}
      />
      {showCost && (
        <p className="text-sm text-muted-foreground">
          Values are at the average cost when the count was completed.
        </p>
      )}
      <DataTable
        caption="Variance"
        columns={columns}
        rows={lines}
        getRowId={(item) => item.productId}
        emptyMessage="Every counted line matched the stock."
      />
    </div>
  );
}
