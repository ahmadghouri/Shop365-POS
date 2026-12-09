import { DataTable } from '@/components/data-table/DataTable';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { useDateRangeParams } from '@/features/reports/use-date-range-params';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime, formatMoney } from '@/lib/format';
import { balanceText } from './supplier-balance';
import { useSupplierStatement } from './use-suppliers';

const KIND_LABELS = Object.freeze({
  purchase: 'Purchase received',
  payment: 'Payment',
  payment_void: 'Payment voided',
  return: 'Returned to supplier',
});

/** Purchases, payments and returns in a date range, with the running balance (what we owe). */
export function SupplierStatement({ supplierId }) {
  const { data: settings } = useSettings();
  const { filters, setFilters } = useDateRangeParams();
  const statementQuery = useSupplierStatement(supplierId, {
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
  });
  const statement = statementQuery.data;
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const amount = (paisa) => (paisa ? money(paisa) : '');

  const columns = [
    {
      id: 'date',
      header: 'Date',
      cell: (entry) => formatDateTime(entry.date, settings?.timezone),
    },
    { id: 'kind', header: 'Type', cell: (entry) => KIND_LABELS[entry.kind] ?? entry.kind },
    { id: 'reference', header: 'Reference', cell: (entry) => entry.reference },
    {
      id: 'credit',
      header: 'Owed more',
      className: 'text-right tabular-nums',
      cell: (entry) => amount(entry.credit),
    },
    {
      id: 'debit',
      header: 'Paid or returned',
      className: 'text-right tabular-nums',
      cell: (entry) => amount(entry.debit),
    },
    {
      id: 'balance',
      header: 'Balance',
      className: 'text-right tabular-nums',
      cell: (entry) => balanceText(entry.balance, settings?.currencyLabel),
    },
  ];

  return (
    <div className="grid gap-4">
      <DateRangeFilter dateFrom={filters.dateFrom} dateTo={filters.dateTo} onChange={setFilters} />
      {statement && (
        <p className="text-sm text-muted-foreground">
          Balance before these dates:{' '}
          <span className="font-medium text-foreground tabular-nums">
            {balanceText(statement.openingBalance, settings?.currencyLabel)}
          </span>
        </p>
      )}
      <DataTable
        caption="Statement"
        columns={columns}
        rows={statement?.entries}
        getRowId={(entry) => `${entry.kind}-${entry.reference}`}
        query={statementQuery}
        emptyMessage="No purchases or payments in these dates."
      />
      {statement && (
        <p className="text-sm text-muted-foreground">
          Balance at the end:{' '}
          <span className="font-medium text-foreground tabular-nums">
            {balanceText(statement.closingBalance, settings?.currencyLabel)}
          </span>
        </p>
      )}
    </div>
  );
}
