import { useState } from 'react';
import { Link } from 'react-router';
import { Pencil, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { CustomerFormDialog } from '@/features/customers/CustomerFormDialog';
import { useCustomerList } from '@/features/customers/use-customers';
import { useSettings } from '@/features/settings/use-settings';
import { useListParams } from '@/hooks/use-list-params';
import { formatMoney } from '@/lib/format';

const FILTER_DEFAULTS = { status: 'active', hasBalance: '' };
const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'all', label: 'All statuses' },
];

/** Customers and what they owe on khata. */
export function CustomersPage() {
  const { user } = useAuth();
  const canAdd = can(user, 'sell') || can(user, 'customers');
  const canEdit = can(user, 'customers');
  const { data: settings } = useSettings();
  const { page, filters, searchInput, setSearchInput, setPage, setFilters } =
    useListParams(FILTER_DEFAULTS);
  const customersQuery = useCustomerList({ page, ...filters });
  // `{ customer }` while the dialog is open; no customer means a new one.
  const [dialog, setDialog] = useState(null);

  const columns = [
    {
      id: 'name',
      header: 'Name',
      cell: (customer) => (
        <Link
          to={`/customers/${customer.id}`}
          className="font-medium underline-offset-4 hover:underline"
        >
          {customer.name}
        </Link>
      ),
    },
    {
      id: 'phone',
      header: 'Phone',
      className: 'hidden md:table-cell',
      cell: (customer) => customer.phone || '-',
    },
    {
      id: 'balance',
      header: 'Owes',
      className: 'text-right tabular-nums',
      cell: (customer) => formatMoney(customer.balance, settings?.currencyLabel),
    },
    {
      id: 'limit',
      header: 'Credit limit',
      className: 'hidden text-right tabular-nums sm:table-cell',
      cell: (customer) =>
        customer.creditLimit ? formatMoney(customer.creditLimit, settings?.currencyLabel) : 'No credit',
    },
    {
      id: 'status',
      header: 'Status',
      className: 'pl-6',
      cell: (customer) => <StatusBadge status={customer.isActive ? 'active' : 'inactive'} />,
    },
  ];
  if (canEdit) {
    columns.push({
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (customer) => (
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Edit ${customer.name}`}
          onClick={() => setDialog({ customer })}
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
        title="Customers"
        description="Customers who buy on khata, and what they owe."
        actions={
          canAdd && (
            <Button onClick={() => setDialog({})}>
              <Plus aria-hidden="true" />
              New customer
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Input
          type="search"
          className="min-w-60 flex-1"
          placeholder="Search by name or phone"
          aria-label="Search customers"
          maxLength={100}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <FilterSelect
          label="Filter by status"
          value={filters.status}
          options={STATUS_OPTIONS}
          onChange={(status) => setFilters({ status })}
          className="w-36"
        />
        <div className="flex items-center gap-2">
          <Checkbox
            id="customers-has-balance"
            checked={filters.hasBalance === 'true'}
            onCheckedChange={(checked) =>
              setFilters({ hasBalance: checked === true ? 'true' : '' })
            }
          />
          <Label htmlFor="customers-has-balance">Owes money</Label>
        </div>
      </div>

      <DataTable
        caption="Customers"
        columns={columns}
        rows={customersQuery.data?.customers}
        getRowHref={(customer) => `/customers/${customer.id}`}
        query={customersQuery}
        pagination={customersQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="No customers match your filters."
      />

      {dialog && (
        <CustomerFormDialog customer={dialog.customer} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
