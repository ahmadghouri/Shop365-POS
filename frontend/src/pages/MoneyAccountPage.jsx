import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowRightLeft, Ban, BanknoteArrowDown, Pencil } from 'lucide-react';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table/DataTable';
import { DetailList } from '@/components/DetailList';
import { PageHeader } from '@/components/PageHeader';
import { QueryState } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { PhotoGallery } from '@/features/attachments/PhotoGallery';
import { useAuth } from '@/features/auth/auth-context';
import { can, hasAccess, PAGE_ACCESS } from '@/features/auth/roles';
import { ACCOUNT_TYPE_LABELS, ENTRY_TYPE_LABELS } from '@/features/money-accounts/account-labels';
import { AccountFormDialog } from '@/features/money-accounts/AccountFormDialog';
import {
  MoneyInDialog,
  MoveMoneyDialog,
  VoidEntryDialog,
} from '@/features/money-accounts/MoneyDialogs';
import { useAccountLedger } from '@/features/money-accounts/use-money-accounts';
import { DateRangeFilter } from '@/features/reports/DateRangeFilter';
import { useDateRangeParams } from '@/features/reports/use-date-range-params';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime, formatMoney } from '@/lib/format';

// Supplier payments and expenses are voided from their own pages.
const VOIDABLE_TYPES = new Set(['money_in', 'transfer_out', 'transfer_in']);
const MOVE_DIRECTIONS = Object.freeze({ transfer_out: 'To', transfer_in: 'From' });
// Entry references that open their record (`to(ref.id)`) for users who may open it.
// A supplier payment's `ref.id` is its supplier; sales takings open the cash counts list and a
// processing charge the processing list.
const REF_PATHS = Object.freeze({
  expense: { to: (id) => `/finance/expenses/${id}`, access: PAGE_ACCESS.accounts },
  supplier_payment: { to: (id) => `/suppliers/${id}`, access: PAGE_ACCESS.suppliers },
  cash_count: { to: () => '/cash-counts', access: ['reports'] },
  processing: { to: () => '/inventory/processing', access: PAGE_ACCESS.stock },
});

/** "To Meezan Bank. Deposited. Voided: wrong amount" from the parts an entry has. */
function entryDetails(entry) {
  const direction = MOVE_DIRECTIONS[entry.type];
  return [
    direction && `${direction} ${entry.ref.label}`,
    entry.note,
    entry.status === 'voided' && `Voided: ${entry.voidReason}`,
  ]
    .filter(Boolean)
    .join('. ');
}

/** One money account: its details and its ledger with running balance in a date range. */
export function MoneyAccountPage() {
  const { accountId } = useParams();
  const { user } = useAuth();
  const canEdit = can(user, 'accounts');
  const canVoid = user?.role === 'super_admin';
  const { data: settings } = useSettings();
  const { page, filters, setPage, setFilters } = useDateRangeParams();
  const ledgerQuery = useAccountLedger(accountId, {
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
    page,
  });
  // `{ kind: 'edit' | 'moneyIn' | 'move' | 'void', entry? }` while a dialog is open.
  const [dialog, setDialog] = useState(null);
  const closeDialog = () => setDialog(null);
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);

  const columns = [
    {
      id: 'date',
      header: 'Date',
      cell: (entry) => formatDateTime(entry.occurredAt, settings?.timezone),
    },
    {
      id: 'type',
      header: 'Type',
      cell: (entry) => (
        <span className="inline-flex items-center gap-2">
          {ENTRY_TYPE_LABELS[entry.type] ?? entry.type}
          {entry.status === 'voided' && <StatusBadge status="voided" />}
        </span>
      ),
    },
    {
      id: 'reference',
      header: 'Reference',
      cell: (entry) => {
        const label = entry.entryNumber ?? entry.ref?.label ?? '-';
        const target = REF_PATHS[entry.ref?.kind];
        return target && hasAccess(user, target.access) ? (
          <Link
            to={target.to(entry.ref.id)}
            className="font-medium underline-offset-4 hover:underline"
          >
            {label}
          </Link>
        ) : (
          label
        );
      },
    },
    {
      id: 'details',
      header: 'Details',
      className: 'hidden whitespace-normal md:table-cell',
      cell: (entry) => entryDetails(entry) || '-',
    },
    {
      id: 'in',
      header: 'In',
      className: 'text-right tabular-nums',
      cell: (entry) => (entry.amount > 0 ? money(entry.amount) : ''),
    },
    {
      id: 'out',
      header: 'Out',
      className: 'text-right tabular-nums',
      cell: (entry) => (entry.amount < 0 ? money(-entry.amount) : ''),
    },
    {
      id: 'balance',
      header: 'Balance',
      className: 'text-right tabular-nums',
      cell: (entry) => money(entry.balance),
    },
    {
      id: 'photos',
      header: 'Photos',
      cell: (entry) => <PhotoGallery attachments={entry.attachments} />,
    },
  ];
  if (canVoid) {
    columns.push({
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (entry) =>
        entry.status === 'completed' &&
        VOIDABLE_TYPES.has(entry.type) && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Void ${entry.entryNumber}`}
            onClick={() => setDialog({ kind: 'void', entry })}
          >
            <Ban aria-hidden="true" />
            Void
          </Button>
        ),
    });
  }

  return (
    <div className="grid gap-6">
      <BackLink to="/finance/accounts">All accounts</BackLink>
      <QueryState query={ledgerQuery}>
        {({ account, openingBalance, entries, closingBalance, pagination }) => (
          <div className="grid gap-6">
            <PageHeader
              title={
                <span className="inline-flex flex-wrap items-center gap-3">
                  {account.name}
                  <StatusBadge status={account.isActive ? 'active' : 'inactive'} />
                </span>
              }
              actions={
                canEdit && (
                  <>
                    {account.isActive && (
                      <>
                        <Button onClick={() => setDialog({ kind: 'moneyIn' })}>
                          <BanknoteArrowDown aria-hidden="true" />
                          Money in
                        </Button>
                        <Button variant="outline" onClick={() => setDialog({ kind: 'move' })}>
                          <ArrowRightLeft aria-hidden="true" />
                          Move money
                        </Button>
                      </>
                    )}
                    <Button variant="outline" onClick={() => setDialog({ kind: 'edit' })}>
                      <Pencil aria-hidden="true" />
                      Edit
                    </Button>
                  </>
                )
              }
            />

            <DetailList
              items={[
                ['Balance', money(account.balance)],
                ['Type', ACCOUNT_TYPE_LABELS[account.type]],
                ['Bank or wallet', account.bankName],
                ['Account title', account.accountTitle],
                ['Account number', account.accountNumber],
              ]}
            />

            <div className="grid gap-4">
              <DateRangeFilter
                dateFrom={filters.dateFrom}
                dateTo={filters.dateTo}
                onChange={setFilters}
              />
              <p className="text-sm text-muted-foreground">
                Balance before these dates:{' '}
                <span className="font-medium text-foreground tabular-nums">
                  {money(openingBalance)}
                </span>
              </p>
              <DataTable
                caption="Ledger"
                columns={columns}
                rows={entries}
                query={ledgerQuery}
                pagination={pagination}
                onPageChange={setPage}
                emptyMessage="No money in or out in these dates."
              />
              <p className="text-sm text-muted-foreground">
                Balance at the end:{' '}
                <span className="font-medium text-foreground tabular-nums">
                  {money(closingBalance)}
                </span>
              </p>
            </div>

            {dialog?.kind === 'edit' && (
              <AccountFormDialog account={account} onClose={closeDialog} />
            )}
            {dialog?.kind === 'moneyIn' && (
              <MoneyInDialog account={account} onClose={closeDialog} />
            )}
            {dialog?.kind === 'move' && (
              <MoveMoneyDialog fromAccountId={account.id} onClose={closeDialog} />
            )}
            {dialog?.kind === 'void' && (
              <VoidEntryDialog entry={dialog.entry} onClose={closeDialog} />
            )}
          </div>
        )}
      </QueryState>
    </div>
  );
}
