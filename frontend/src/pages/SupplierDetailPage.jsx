import { useState } from 'react';
import { useParams } from 'react-router';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DetailList } from '@/components/DetailList';
import { PageHeader } from '@/components/PageHeader';
import { QueryState } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { PurchaseOrdersTable } from '@/features/purchase-orders/PurchaseOrdersTable';
import { usePurchaseOrderList } from '@/features/purchase-orders/use-purchase-orders';
import { useSettings } from '@/features/settings/use-settings';
import { SupplierFormDialog } from '@/features/suppliers/SupplierFormDialog';
import { SupplierPayments } from '@/features/suppliers/SupplierPayments';
import { SupplierReturns } from '@/features/suppliers/SupplierReturns';
import { SupplierStatement } from '@/features/suppliers/SupplierStatement';
import { useSupplier } from '@/features/suppliers/use-suppliers';
import { formatMoney } from '@/lib/format';

function SupplierOrders({ supplierId }) {
  const [page, setPage] = useState(1);
  const ordersQuery = usePurchaseOrderList({ supplierId, page });
  return <PurchaseOrdersTable query={ordersQuery} onPageChange={setPage} />;
}

function SupplierDetail({ supplier }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const [editing, setEditing] = useState(false);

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
          // A balance below zero (after returns) is what the supplier owes us.
          [
            supplier.balance < 0 ? 'They owe us' : 'We owe',
            formatMoney(Math.abs(supplier.balance), settings?.currencyLabel),
          ],
          ['Phone', supplier.phone],
          ['Address', supplier.address],
          ['Notes', supplier.notes],
        ]}
      />

      <Tabs defaultValue="statement">
        <TabsList>
          <TabsTrigger value="statement">Statement</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="orders">Purchase orders</TabsTrigger>
          <TabsTrigger value="returns">Returns</TabsTrigger>
        </TabsList>
        <TabsContent value="statement" className="pt-4">
          <SupplierStatement supplierId={supplier.id} />
        </TabsContent>
        <TabsContent value="payments" className="pt-4">
          <SupplierPayments supplier={supplier} />
        </TabsContent>
        <TabsContent value="orders" className="pt-4">
          <SupplierOrders supplierId={supplier.id} />
        </TabsContent>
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
    <QueryState query={supplierQuery}>
      {(supplier) => <SupplierDetail supplier={supplier} />}
    </QueryState>
  );
}
