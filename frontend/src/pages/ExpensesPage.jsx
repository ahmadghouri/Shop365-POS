import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { ExpenseDetailDialog } from '@/features/expenses/ExpenseDetailDialog';
import { ExpenseFormDialog } from '@/features/expenses/ExpenseFormDialog';
import { useExpenses } from '@/features/expenses/use-expenses';
import { AccountSelect } from '@/features/money-accounts/AccountSelect';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { monthStart, todayIn } from '@/features/reports/use-date-range-params';
import { useSettings } from '@/features/settings/use-settings';
import { useListParams } from '@/hooks/use-list-params';
import { formatDateTime, formatMoney, formatQuantity } from '@/lib/format';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'completed', label: 'Completed' },
  { value: 'voided', label: 'Voided' },
];

/**
 * Expenses this month by default, with filters and totals. `/finance/expenses/:expenseId` opens
 * one in a dialog over the list.
 */
export function ExpensesPage() {
  const { expenseId } = useParams();
  const { search: query } = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const today = todayIn(settings?.timezone);
  const { page, filters, searchInput, setSearchInput, setPage, setFilters } = useListParams({
    dateFrom: monthStart(today),
    dateTo: today,
    category: '',
    accountId: '',
    status: '',
  });
  // A search (e.g. from a ledger row) covers every date.
  const searching = filters.search !== '';
  const { dateFrom, dateTo, ...withoutDates } = filters;
  const expensesQuery = useExpenses(
    searching ? { page, ...withoutDates } : { page, dateFrom, dateTo, ...withoutDates },
  );
  const [adding, setAdding] = useState(false);
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const totals = expensesQuery.data?.totals;
  const expenseHref = (expense) => `/finance/expenses/${expense.id}${query}`;

  const categoryOptions = [
    { value: '', label: 'All categories' },
    ...(settings?.expenseCategories ?? []).map((category) => ({ value: category, label: category })),
  ];

  const columns = [
    {
      id: 'number',
      header: 'Expense',
      cell: (expense) => (
        <Link to={expenseHref(expense)} className="font-medium underline-offset-4 hover:underline">
          {expense.expenseNumber}
        </Link>
      ),
    },
    {
      id: 'date',
      header: 'Date',
      className: 'text-muted-foreground',
      cell: (expense) => formatDateTime(expense.paidAt, settings?.timezone),
    },
    { id: 'category', header: 'Category', cell: (expense) => expense.category },
    { id: 'paidTo', header: 'Paid to', cell: (expense) => expense.paidTo },
    {
      id: 'amount',
      header: 'Amount',
      className: 'text-right tabular-nums',
      cell: (expense) => (expense.amount > 0 ? money(expense.amount) : '-'),
    },
    {
      id: 'account',
      header: 'From account',
      className: 'hidden md:table-cell',
      cell: (expense) => expense.account?.name ?? '-',
    },
    {
      id: 'items',
      header: 'Items from stock',
      className: 'hidden min-w-48 whitespace-normal lg:table-cell',
      cell: (expense) =>
        expense.items
          .map((item) => `${item.productName} ${formatQuantity(item.quantity, item.unitType)}`)
          .join(', ') || '-',
    },
    { id: 'status', header: 'Status', cell: (expense) => <StatusBadge status={expense.status} /> },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Expenses"
        description="Money paid out and products given from stock, for the office, staff or bills."
        actions={
          can(user, 'accounts') && (
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              Add expense
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-end gap-3">
        <Input
          type="search"
          className="min-w-48 flex-1"
          placeholder="Search by number or paid to"
          aria-label="Search expenses"
          maxLength={120}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <FilterSelect
          label="Filter by category"
          value={filters.category}
          options={categoryOptions}
          onChange={(category) => setFilters({ category })}
          className="w-48"
        />
        <AccountSelect
          aria-label="Filter by account"
          className="w-56"
          status="all"
          allLabel="All accounts"
          value={filters.accountId}
          onChange={(accountId) => setFilters({ accountId })}
        />
        <FilterSelect
          label="Filter by status"
          value={filters.status}
          options={STATUS_OPTIONS}
          onChange={(status) => setFilters({ status })}
        />
        {searching ? (
          <p className="py-2 text-sm text-muted-foreground">Searching expenses from all dates.</p>
        ) : (
          <DateRangeFilter dateFrom={dateFrom} dateTo={dateTo} onChange={setFilters} />
        )}
      </div>

      {totals && (
        <p className="text-sm text-muted-foreground">
          Paid out:{' '}
          <span className="font-medium text-foreground tabular-nums">{money(totals.amount)}</span>
          {totals.itemsCost !== undefined && (
            <>
              {'. '}Items from stock at cost:{' '}
              <span className="font-medium text-foreground tabular-nums">
                {money(totals.itemsCost)}
              </span>
            </>
          )}
          . Voided expenses are not counted.
        </p>
      )}

      <DataTable
        caption="Expenses"
        columns={columns}
        rows={expensesQuery.data?.expenses}
        getRowHref={expenseHref}
        query={expensesQuery}
        pagination={expensesQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="No expenses match your filters."
      />

      {adding && <ExpenseFormDialog onClose={() => setAdding(false)} />}
      {expenseId && (
        <ExpenseDetailDialog
          expenseId={expenseId}
          onClose={() => navigate(`/finance/expenses${query}`, { replace: true })}
        />
      )}
    </div>
  );
}
