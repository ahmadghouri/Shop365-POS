import { useState } from 'react';
import { Link } from 'react-router';
import { Pencil, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { useSettings } from '@/features/settings/use-settings';
import { SupplierBalance } from '@/features/suppliers/SupplierBalance';
import { SupplierFormDialog } from '@/features/suppliers/SupplierFormDialog';
import { useSupplierList } from '@/features/suppliers/use-suppliers';
import { useListParams } from '@/hooks/use-list-params';

const FILTER_DEFAULTS = { status: 'active', balance: '' };
const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'all', label: 'All statuses' },
];
const BALANCE_OPTIONS = [
  { value: '', label: 'All balances' },
  { value: 'unpaid', label: 'Unpaid' },
  { value: 'advance', label: 'Advance' },
  { value: 'paid_up', label: 'Paid up' },
];

export function SuppliersPage() {
  const { user } = useAuth();
  const canEdit = can(user, 'suppliers');
  const { data: settings } = useSettings();
  const { page, filters, searchInput, setSearchInput, setPage, setFilters } =
    useListParams(FILTER_DEFAULTS);
  const suppliersQuery = useSupplierList({ page, ...filters });
  // `{ supplier }` while the dialog is open; no supplier means a new one.
  const [dialog, setDialog] = useState(null);

  const columns = [
    {
      id: 'name',
      header: 'Name',
      cell: (supplier) => (
        <Link
          to={`/suppliers/${supplier.id}`}
          className="font-medium underline-offset-4 hover:underline"
        >
          {supplier.name}
        </Link>
      ),
    },
    {
      id: 'phone',
      header: 'Phone',
      className: 'hidden md:table-cell',
      cell: (supplier) => supplier.phone || '-',
    },
    {
      id: 'balance',
      header: 'Balance',
      className: 'text-right tabular-nums',
      cell: (supplier) => (
        <SupplierBalance balance={supplier.balance} currencyLabel={settings?.currencyLabel} />
      ),
    },
    {
      id: 'status',
      header: 'Status',
      cell: (supplier) => <StatusBadge status={supplier.isActive ? 'active' : 'inactive'} />,
    },
  ];
  if (canEdit) {
    columns.push({
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (supplier) => (
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Edit ${supplier.name}`}
          onClick={() => setDialog({ supplier })}
        >
          <Pencil aria-hidden="true" />
          Edit
        </Button>
      ),
    });
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Suppliers"
        description="People you buy stock from: what is still unpaid, and any advance you paid them."
        actions={
          canEdit && (
            <Button onClick={() => setDialog({})}>
              <Plus aria-hidden="true" />
              New supplier
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Input
          type="search"
          className="min-w-60 flex-1"
          placeholder="Search by name or phone"
          aria-label="Search suppliers"
          maxLength={100}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <Select value={filters.status} onValueChange={(status) => setFilters({ status })}>
          <SelectTrigger className="w-36" aria-label="Filter by status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FilterSelect
          label="Filter by balance"
          value={filters.balance}
          options={BALANCE_OPTIONS}
          onChange={(balance) => setFilters({ balance })}
          className="w-40"
        />
      </div>

      <DataTable
        caption="Suppliers"
        columns={columns}
        rows={suppliersQuery.data?.suppliers}
        getRowHref={(supplier) => `/suppliers/${supplier.id}`}
        query={suppliersQuery}
        pagination={suppliersQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="No suppliers match your filters."
      />

      {dialog && (
        <SupplierFormDialog supplier={dialog.supplier} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
