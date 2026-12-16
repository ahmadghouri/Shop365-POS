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
import { can } from '@/features/auth/roles';
import { CustomerFormDialog } from '@/features/customers/CustomerFormDialog';
import { CustomerPayments } from '@/features/customers/CustomerPayments';
import { CustomerStatement } from '@/features/customers/CustomerStatement';
import { useCustomer } from '@/features/customers/use-customers';
import { useSettings } from '@/features/settings/use-settings';
import { formatMoney } from '@/lib/format';

function CustomerDetail({ customer }) {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const [editing, setEditing] = useState(false);
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);

  return (
    <div className="grid gap-6">
      <PageHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {customer.name}
            <StatusBadge status={customer.isActive ? 'active' : 'inactive'} />
          </span>
        }
        actions={
          can(user, 'customers') && (
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil aria-hidden="true" />
              Edit
            </Button>
          )
        }
      />

      <DetailList
        items={[
          ['Owes', money(customer.balance)],
          ['Credit limit', customer.creditLimit ? money(customer.creditLimit) : 'No credit'],
          ['Phone', customer.phone],
          ['Address', customer.address],
          ['Notes', customer.notes],
        ]}
      />

      <Tabs defaultValue="statement">
        <TabsList>
          <TabsTrigger value="statement">Statement</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
        </TabsList>
        <TabsContent value="statement" className="pt-4">
          <CustomerStatement customerId={customer.id} />
        </TabsContent>
        <TabsContent value="payments" className="pt-4">
          <CustomerPayments customer={customer} />
        </TabsContent>
      </Tabs>

      {editing && <CustomerFormDialog customer={customer} onClose={() => setEditing(false)} />}
    </div>
  );
}

/** One customer: what they owe, the khata statement and payments. */
export function CustomerDetailPage() {
  const { customerId } = useParams();
  const customerQuery = useCustomer(customerId);

  return (
    <div className="grid gap-6">
      <BackLink to="/customers">All customers</BackLink>
      <QueryState query={customerQuery}>
        {(customer) => <CustomerDetail customer={customer} />}
      </QueryState>
    </div>
  );
}
