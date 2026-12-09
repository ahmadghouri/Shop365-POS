import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowRightLeft, BanknoteArrowDown, Pencil, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { ACCOUNT_TYPE_LABELS } from '@/features/money-accounts/account-labels';
import { AccountFormDialog } from '@/features/money-accounts/AccountFormDialog';
import { MoneyInDialog, MoveMoneyDialog } from '@/features/money-accounts/MoneyDialogs';
import { useMoneyAccounts } from '@/features/money-accounts/use-money-accounts';
import { useSettings } from '@/features/settings/use-settings';
import { useListParams } from '@/hooks/use-list-params';
import { formatMoney } from '@/lib/format';

const FILTER_DEFAULTS = { status: '' };
const STATUS_OPTIONS = [
  { value: '', label: 'Active' },
  { value: 'all', label: 'All accounts' },
];

/** Cash, bank accounts and wallets with their balances; add, edit, money in and move money. */
export function MoneyAccountsPage() {
  const { user } = useAuth();
  const canEdit = can(user, 'accounts');
  const { data: settings } = useSettings();
  const { filters, setFilters } = useListParams(FILTER_DEFAULTS);
  const accountsQuery = useMoneyAccounts({ status: filters.status || 'active' });
  // `{ kind: 'form' | 'moneyIn' | 'move', account? }` while a dialog is open.
  const [dialog, setDialog] = useState(null);
  const closeDialog = () => setDialog(null);

  const columns = [
    {
      id: 'name',
      header: 'Name',
      cell: (account) => (
        <Link
          to={`/finance/accounts/${account.id}`}
          className="font-medium underline-offset-4 hover:underline"
        >
          {account.name}
        </Link>
      ),
    },
    { id: 'type', header: 'Type', cell: (account) => ACCOUNT_TYPE_LABELS[account.type] },
    {
      id: 'details',
      header: 'Bank or wallet',
      className: 'hidden md:table-cell',
      cell: (account) =>
        [account.bankName, account.accountNumber].filter(Boolean).join(', ') || '-',
    },
    {
      id: 'balance',
      header: 'Balance',
      className: 'text-right tabular-nums',
      cell: (account) => formatMoney(account.balance, settings?.currencyLabel),
    },
    {
      id: 'status',
      header: 'Status',
      cell: (account) => <StatusBadge status={account.isActive ? 'active' : 'inactive'} />,
    },
  ];
  if (canEdit) {
    columns.push({
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (account) => (
        <div className="flex justify-end gap-1">
          {account.isActive && (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Money in to ${account.name}`}
              onClick={() => setDialog({ kind: 'moneyIn', account })}
            >
              <BanknoteArrowDown aria-hidden="true" />
              Money in
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Edit ${account.name}`}
            onClick={() => setDialog({ kind: 'form', account })}
          >
            <Pencil aria-hidden="true" />
            Edit
          </Button>
        </div>
      ),
    });
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Accounts"
        description="Cash, bank accounts and wallets, and the money in each."
        actions={
          canEdit && (
            <>
              <Button variant="outline" onClick={() => setDialog({ kind: 'move' })}>
                <ArrowRightLeft aria-hidden="true" />
                Move money
              </Button>
              <Button onClick={() => setDialog({ kind: 'form' })}>
                <Plus aria-hidden="true" />
                Add account
              </Button>
            </>
          )
        }
      />

      <FilterSelect
        label="Filter by status"
        value={filters.status}
        options={STATUS_OPTIONS}
        onChange={(status) => setFilters({ status })}
      />

      <DataTable
        caption="Accounts"
        columns={columns}
        rows={accountsQuery.data}
        getRowHref={(account) => `/finance/accounts/${account.id}`}
        query={accountsQuery}
        emptyMessage="No accounts yet."
      />

      {dialog?.kind === 'form' && (
        <AccountFormDialog account={dialog.account} onClose={closeDialog} />
      )}
      {dialog?.kind === 'moneyIn' && <MoneyInDialog account={dialog.account} onClose={closeDialog} />}
      {dialog?.kind === 'move' && <MoveMoneyDialog onClose={closeDialog} />}
    </div>
  );
}
