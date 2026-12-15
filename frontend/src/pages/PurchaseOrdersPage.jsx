import { Link } from 'react-router';
import { PackageCheck, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { PurchaseOrdersTable } from '@/features/purchase-orders/PurchaseOrdersTable';
import { usePurchaseOrderList } from '@/features/purchase-orders/use-purchase-orders';
import { SupplierSelect } from '@/features/suppliers/SupplierSelect';
import { useListParams } from '@/hooks/use-list-params';

const FILTER_DEFAULTS = { status: '', supplierId: '' };
const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'draft', label: 'Draft' },
  { value: 'ordered', label: 'Ordered' },
  { value: 'received', label: 'Received' },
  { value: 'cancelled', label: 'Cancelled' },
];

/** Purchase orders with filters, a new order, and direct stock-in (order and receive at once). */
export function PurchaseOrdersPage() {
  const { user } = useAuth();
  const canOrder = can(user, 'purchaseOrders');
  const { page, filters, searchInput, setSearchInput, setPage, setFilters } =
    useListParams(FILTER_DEFAULTS);
  const ordersQuery = usePurchaseOrderList({ page, ...filters });

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Purchase orders"
        description="Order stock from suppliers. Receiving an order adds its stock in one step."
        actions={
          canOrder && (
            <>
              {can(user, 'receivePurchaseOrders') && (
                <Button variant="outline" asChild>
                  <Link to="/purchase-orders/new?direct=1">
                    <PackageCheck aria-hidden="true" />
                    Direct stock-in
                  </Link>
                </Button>
              )}
              <Button asChild>
                <Link to="/purchase-orders/new">
                  <Plus aria-hidden="true" />
                  New purchase order
                </Link>
              </Button>
            </>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Input
          type="search"
          className="min-w-60 flex-1"
          placeholder="Search by PO number or supplier"
          aria-label="Search purchase orders"
          maxLength={40}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <FilterSelect
          label="Filter by status"
          value={filters.status}
          options={STATUS_OPTIONS}
          onChange={(status) => setFilters({ status })}
        />
        <SupplierSelect
          status="all"
          allLabel="All suppliers"
          aria-label="Filter by supplier"
          className="w-48"
          value={filters.supplierId}
          onChange={(supplierId) => setFilters({ supplierId })}
        />
      </div>

      <PurchaseOrdersTable query={ordersQuery} onPageChange={setPage} />
    </div>
  );
}
