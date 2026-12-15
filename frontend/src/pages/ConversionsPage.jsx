import { useState } from 'react';
import { DataTable } from '@/components/data-table/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { useConversions } from '@/features/inventory/use-inventory';
import { formatRate } from '@/features/pos/pos-format';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime, formatMoney, formatQuantity } from '@/lib/format';

// A no-break space keeps "2 pcs" on one line when the cell wraps.
const side = (item) =>
  `${item.productName} ${formatQuantity(item.quantity, item.unitType).replaceAll(' ', ' ')}`;

/** Stock turned from one product into another, for example a bag into loose kg. */
export function ConversionsPage() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const [page, setPage] = useState(1);
  const conversionsQuery = useConversions({ page });

  const columns = [
    {
      id: 'number',
      header: 'Conversion',
      className: 'font-medium',
      cell: (conversion) => conversion.conversionNumber,
    },
    {
      id: 'date',
      header: 'Date',
      className: 'text-muted-foreground',
      cell: (conversion) => formatDateTime(conversion.createdAt, settings?.timezone),
    },
    { id: 'location', header: 'Location', cell: (conversion) => LOCATION_LABELS[conversion.location] },
    {
      id: 'change',
      header: 'Converted',
      className: 'min-w-60 whitespace-normal',
      cell: (conversion) => `${side(conversion.from)} → ${side(conversion.to)}`,
    },
    ...(can(user, 'reports')
      ? [
          {
            id: 'value',
            header: 'Value',
            className: 'text-right tabular-nums',
            cell: (conversion) => formatMoney(conversion.value, settings?.currencyLabel),
          },
          {
            id: 'cost',
            header: 'New cost',
            className: 'hidden text-right tabular-nums md:table-cell',
            cell: ({ to }) => formatRate(to.unitCost, to.unitType, settings?.currencyLabel),
          },
        ]
      : []),
    {
      id: 'by',
      header: 'By',
      className: 'hidden pl-6 lg:table-cell',
      cell: (conversion) => conversion.createdBy.name,
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Conversions"
        description="Convert stock from a product's menu on Products, for example a bag into loose kg."
      />
      <DataTable
        caption="Conversions"
        columns={columns}
        rows={conversionsQuery.data?.conversions}
        query={conversionsQuery}
        pagination={conversionsQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="No conversions yet."
      />
    </div>
  );
}
