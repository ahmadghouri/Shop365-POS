import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table/DataTable';
import { PrintArea } from '@/components/PrintArea';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { useDateRangeParams } from '@/features/reports/use-date-range-params';
import { useSettings } from '@/features/settings/use-settings';
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';
import { useCustomerStatement } from './use-customers';

const KIND_LABELS = Object.freeze({
  sale: 'Bought on khata',
  return: 'Return',
  sale_void: 'Sale voided',
  payment: 'Payment',
  payment_void: 'Payment voided',
});

const kindLabel = (kind) => KIND_LABELS[kind] ?? kind;

/** The statement on 80 mm paper, to hand to the customer. */
function PrintedStatement({ statement, range, settings }) {
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const row = 'flex justify-between gap-2 tabular-nums';

  return (
    <div className="mx-auto grid w-[72mm] gap-2 font-mono text-xs text-black">
      <div className="text-center">
        <p className="text-sm font-bold">{settings?.shopName}</p>
        <p className="font-bold">KHATA STATEMENT</p>
        <p>{statement.customer.name}</p>
        <p>
          {formatDate(range.dateFrom)} to {formatDate(range.dateTo)}
        </p>
      </div>
      <p className={`${row} border-y border-dashed py-1`}>
        <span>Balance before</span>
        <span>{money(statement.openingBalance)}</span>
      </p>
      <ul className="grid gap-1">
        {statement.entries.map((entry) => (
          <li key={`${entry.kind}-${entry.reference}-${entry.date}`}>
            <p>
              {formatDateTime(entry.date, settings?.timezone)} {entry.reference}
            </p>
            <p className={row}>
              <span>{kindLabel(entry.kind)}</span>
              <span>{money(entry.debit || -entry.credit)}</span>
            </p>
          </li>
        ))}
      </ul>
      <p className={`${row} border-t border-dashed pt-1 text-sm font-bold`}>
        <span>Balance due</span>
        <span>{money(statement.closingBalance)}</span>
      </p>
    </div>
  );
}

/** Khata sales, reversals and payments in a date range, with the running balance (what they owe). */
export function CustomerStatement({ customerId }) {
  const { data: settings } = useSettings();
  const { filters, setFilters } = useDateRangeParams();
  const range = { dateFrom: filters.dateFrom, dateTo: filters.dateTo };
  const statementQuery = useCustomerStatement(customerId, range);
  const statement = statementQuery.data;
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const amount = (paisa) => (paisa ? money(paisa) : '');

  const columns = [
    {
      id: 'date',
      header: 'Date',
      cell: (entry) => formatDateTime(entry.date, settings?.timezone),
    },
    { id: 'kind', header: 'Type', cell: (entry) => kindLabel(entry.kind) },
    { id: 'reference', header: 'Reference', cell: (entry) => entry.reference },
    {
      id: 'debit',
      header: 'Owes more',
      className: 'text-right tabular-nums',
      cell: (entry) => amount(entry.debit),
    },
    {
      id: 'credit',
      header: 'Paid or returned',
      className: 'text-right tabular-nums',
      cell: (entry) => amount(entry.credit),
    },
    {
      id: 'balance',
      header: 'Balance',
      className: 'text-right tabular-nums',
      cell: (entry) => money(entry.balance),
    },
  ];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <DateRangeFilter dateFrom={filters.dateFrom} dateTo={filters.dateTo} onChange={setFilters} />
        {statement && (
          <>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer aria-hidden="true" />
              Print statement
            </Button>
            <PrintArea>
              <PrintedStatement statement={statement} range={range} settings={settings} />
            </PrintArea>
          </>
        )}
      </div>
      {statement && (
        <p className="text-sm text-muted-foreground">
          Balance before these dates:{' '}
          <span className="font-medium text-foreground tabular-nums">
            {money(statement.openingBalance)}
          </span>
        </p>
      )}
      <DataTable
        caption="Khata statement"
        columns={columns}
        rows={statement?.entries}
        getRowId={(entry) => `${entry.kind}-${entry.reference}-${entry.date}`}
        query={statementQuery}
        emptyMessage="No khata sales or payments in these dates."
      />
      {statement && (
        <p className="text-sm text-muted-foreground">
          Balance at the end:{' '}
          <span className="font-medium text-foreground tabular-nums">
            {money(statement.closingBalance)}
          </span>
        </p>
      )}
    </div>
  );
}
