import { Link } from 'react-router';
import { HandCoins, Hourglass, Landmark, PiggyBank, Wallet } from 'lucide-react';
import { DataTable } from '@/components/data-table/DataTable';
import { FormAlert } from '@/components/form/FormAlert';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/auth-context';
import { hasAccess, PAGE_ACCESS } from '@/features/auth/roles';
import { useFinanceSummary } from '@/features/finance/use-finance';
import { ACCOUNT_TYPE_LABELS } from '@/features/money-accounts/account-labels';
import { useMoneyAccounts } from '@/features/money-accounts/use-money-accounts';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { ReportSection } from '@/features/reports/ReportTable';
import { StatCards } from '@/features/reports/SummaryCards';
import { monthStart, todayIn } from '@/features/reports/use-date-range-params';
import { useSettings } from '@/features/settings/use-settings';
import { useListParams } from '@/hooks/use-list-params';
import { formatMoney } from '@/lib/format';
import { toQueryString } from '@/lib/query-string';

const linkClass = 'font-medium underline-offset-4 hover:underline';

function ViewAll({ to, label }) {
  return (
    <Button asChild variant="outline" size="sm">
      <Link to={to}>{label}</Link>
    </Button>
  );
}

/**
 * Finance at a glance: money in each account, what is unpaid to suppliers and the advances they
 * hold now, and the supplier payments and expenses of the chosen days (this month by default).
 */
export function FinancePage() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const today = todayIn(settings?.timezone);
  const { filters, setFilters } = useListParams({ dateFrom: monthStart(today), dateTo: today });
  const range = { dateFrom: filters.dateFrom, dateTo: filters.dateTo };
  // Wait for the shop time zone, so the month is the shop's month.
  const summaryQuery = useFinanceSummary(range, { enabled: Boolean(settings) });
  const accountsQuery = useMoneyAccounts({ status: 'active' });
  const summary = summaryQuery.data;
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const openSuppliers = hasAccess(user, PAGE_ACCESS.suppliers);

  const cards = [
    {
      label: 'In accounts',
      icon: Landmark,
      value: summary && money(summary.accounts.total),
      note: summary && `Active accounts: ${summary.accounts.count}`,
    },
    {
      label: 'Unpaid to suppliers',
      icon: Hourglass,
      value: summary && money(summary.suppliers.unpaid),
      note: summary && `Suppliers: ${summary.suppliers.unpaidCount}`,
    },
    {
      label: 'Advance with suppliers',
      icon: PiggyBank,
      value: summary && money(summary.suppliers.advance),
      note: summary && `Suppliers: ${summary.suppliers.advanceCount}`,
    },
    {
      label: 'Paid to suppliers',
      icon: HandCoins,
      value: summary && money(summary.supplierPayments.amount),
      note: summary && `Payments: ${summary.supplierPayments.count}`,
    },
    {
      label: 'Expenses',
      icon: Wallet,
      value: summary && money(summary.expenses.amount),
      note: summary && `Expenses: ${summary.expenses.count}`,
    },
  ];

  const accountColumns = [
    {
      id: 'name',
      header: 'Account',
      cell: (account) => (
        <Link to={`/finance/accounts/${account.id}`} className={linkClass}>
          {account.name}
        </Link>
      ),
    },
    { id: 'type', header: 'Type', cell: (account) => ACCOUNT_TYPE_LABELS[account.type] },
    {
      id: 'balance',
      header: 'Balance',
      className: 'text-right tabular-nums',
      cell: (account) => money(account.balance),
    },
  ];

  const supplierColumns = (balanceHeader) => [
    {
      id: 'name',
      header: 'Supplier',
      cell: (supplier) =>
        openSuppliers ? (
          <Link to={`/suppliers/${supplier.id}`} className={linkClass}>
            {supplier.name}
          </Link>
        ) : (
          supplier.name
        ),
    },
    {
      id: 'balance',
      header: balanceHeader,
      className: 'text-right tabular-nums',
      cell: (supplier) => money(Math.abs(supplier.balance)),
    },
  ];

  const expensesHref = (filter) => `/finance/expenses${toQueryString({ ...range, ...filter })}`;
  const categoryColumns = [
    {
      id: 'category',
      header: 'Category',
      cell: (row) => (
        <Link to={expensesHref({ category: row.category })} className={linkClass}>
          {row.category}
        </Link>
      ),
    },
    { id: 'count', header: 'Expenses', className: 'text-right tabular-nums', cell: (row) => row.count },
    {
      id: 'amount',
      header: 'Amount',
      className: 'text-right tabular-nums',
      cell: (row) => money(row.amount),
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Finance"
        description="Balances are as of now. Payments and expenses are for the chosen days."
      />

      <DateRangeFilter dateFrom={range.dateFrom} dateTo={range.dateTo} onChange={setFilters} />
      {summaryQuery.isError && <FormAlert message={summaryQuery.error.message} />}
      <StatCards items={cards} />

      <div className="grid gap-6 xl:grid-cols-2">
        <ReportSection
          title="Accounts"
          description="Money in each active account."
          actions={<ViewAll to="/finance/accounts" label="All accounts" />}
        >
          <DataTable
            caption="Account balances"
            columns={accountColumns}
            rows={accountsQuery.data}
            query={accountsQuery}
            emptyMessage="No accounts yet."
          />
        </ReportSection>

        <ReportSection
          title="Expenses by category"
          description="Paid out on the chosen days. Voided expenses are not counted."
          actions={<ViewAll to={expensesHref()} label="All expenses" />}
        >
          <DataTable
            caption="Expenses by category"
            columns={categoryColumns}
            rows={summary?.expenses.byCategory}
            getRowId={(row) => row.category}
            query={summaryQuery}
            emptyMessage="No expenses on these days."
          />
        </ReportSection>

        <ReportSection
          title="Unpaid to suppliers"
          description="Goods received and not paid for yet, biggest first."
          actions={<ViewAll to={`/finance/payments${toQueryString(range)}`} label="Payments" />}
        >
          <DataTable
            caption="Unpaid to suppliers"
            columns={supplierColumns('Unpaid')}
            rows={summary?.suppliers.unpaidSuppliers}
            query={summaryQuery}
            emptyMessage="Nothing is unpaid."
          />
        </ReportSection>

        <ReportSection
          title="Advance with suppliers"
          description="Paid ahead or goods sent back. Their next deliveries use it up. Biggest first."
        >
          <DataTable
            caption="Advance with suppliers"
            columns={supplierColumns('Advance')}
            rows={summary?.suppliers.advanceSuppliers}
            query={summaryQuery}
            emptyMessage="No supplier holds an advance."
          />
        </ReportSection>
      </div>
    </div>
  );
}
