import { useState } from 'react';
import { useParams } from 'react-router';
import { Pencil } from 'lucide-react';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DetailList } from '@/components/DetailList';
import { PageHeader } from '@/components/PageHeader';
import { QueryState } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can, hasAccess, PAGE_ACCESS } from '@/features/auth/roles';
import { PurchaseOrdersTable } from '@/features/purchase-orders/PurchaseOrdersTable';
import { usePurchaseOrderList } from '@/features/purchase-orders/use-purchase-orders';
import { useSettings } from '@/features/settings/use-settings';
import { bankAccountLabel } from '@/features/suppliers/payment-details';
import { SupplierBalance } from '@/features/suppliers/SupplierBalance';
import { SupplierFormDialog } from '@/features/suppliers/SupplierFormDialog';
import { SupplierPayments } from '@/features/suppliers/SupplierPayments';
import { SupplierReturns } from '@/features/suppliers/SupplierReturns';
import { SupplierStatement } from '@/features/suppliers/SupplierStatement';
import { useSupplier } from '@/features/suppliers/use-suppliers';

function SupplierOrders({ supplierId }) {
  const [page, setPage] = useState(1);
  const ordersQuery = usePurchaseOrderList({ supplierId, page });
  return <PurchaseOrdersTable query={ordersQuery} onPageChange={setPage} />;
}

function SupplierDetail({ supplier }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const [editing, setEditing] = useState(false);
  // A cashier given only supplier permissions cannot open purchase orders.
  const showOrders = hasAccess(user, PAGE_ACCESS.purchaseOrders);

  return (
    <div className="grid gap-6">
      <PageHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {supplier.name}
            <StatusBadge status={supplier.isActive ? 'active' : 'inactive'} />
          </span>
        }
        actions={
          can(user, 'suppliers') && (
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil aria-hidden="true" />
              Edit
            </Button>
          )
        }
      />

      <DetailList
        items={[
          [
            'Balance',
            <SupplierBalance
              key="balance"
              balance={supplier.balance}
              currencyLabel={settings?.currencyLabel}
            />,
          ],
          ['Phone', supplier.phone],
          ['Address', supplier.address],
          ['Notes', supplier.notes],
          ['Bank accounts', supplier.bankAccounts.map(bankAccountLabel).join('\n')],
        ]}
      />

      <Tabs defaultValue="statement">
        <TabsList>
          <TabsTrigger value="statement">Statement</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          {showOrders && <TabsTrigger value="orders">Purchase orders</TabsTrigger>}
          <TabsTrigger value="returns">Returns</TabsTrigger>
        </TabsList>
        <TabsContent value="statement" className="pt-4">
          <SupplierStatement supplierId={supplier.id} />
        </TabsContent>
        <TabsContent value="payments" className="pt-4">
          <SupplierPayments supplier={supplier} />
        </TabsContent>
        {showOrders && (
          <TabsContent value="orders" className="pt-4">
            <SupplierOrders supplierId={supplier.id} />
          </TabsContent>
        )}
        <TabsContent value="returns" className="pt-4">
          <SupplierReturns supplier={supplier} />
        </TabsContent>
      </Tabs>

      {editing && <SupplierFormDialog supplier={supplier} onClose={() => setEditing(false)} />}
    </div>
  );
}

/** One supplier: what we owe, the statement, payments and purchase orders. */
export function SupplierDetailPage() {
  const { supplierId } = useParams();
  const supplierQuery = useSupplier(supplierId);

  return (
    <div className="grid gap-6">
      <BackLink to="/suppliers">All suppliers</BackLink>
      <QueryState query={supplierQuery}>
        {(supplier) => <SupplierDetail supplier={supplier} />}
      </QueryState>
    </div>
  );
}
