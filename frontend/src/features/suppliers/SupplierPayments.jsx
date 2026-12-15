import { useState } from 'react';
import { Ban, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table/DataTable';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { useSettings } from '@/features/settings/use-settings';
import { paymentColumns } from './payment-columns';
import { RecordPaymentDialog, VoidPaymentDialog } from './PaymentDialogs';
import { useSupplierPayments } from './use-suppliers';

/** Payments made to `supplier`, with record and void for users allowed each. */
export function SupplierPayments({ supplier }) {
  const { user } = useAuth();
  const canPay = can(user, 'supplierPayments');
  const canVoid = can(user, 'voidSupplierPayments');
  const { data: settings } = useSettings();
  const [page, setPage] = useState(1);
  const paymentsQuery = useSupplierPayments(supplier.id, { page });
  const [recording, setRecording] = useState(false);
  const [voiding, setVoiding] = useState(null);

  const columns = [
    ...paymentColumns(settings, user),
    {
      id: 'note',
      header: 'Note',
      className: 'hidden whitespace-normal md:table-cell',
      cell: (payment) =>
        payment.status === 'voided' ? `Voided: ${payment.voidReason}` : payment.note || '-',
    },
  ];
  if (canVoid) {
    columns.push({
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (payment) =>
        payment.status === 'completed' && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Void ${payment.paymentNumber}`}
            onClick={() => setVoiding(payment)}
          >
            <Ban aria-hidden="true" />
            Void
          </Button>
        ),
    });
  }

  return (
    <div className="grid gap-4">
      {canPay && (
        <Button className="w-fit" onClick={() => setRecording(true)}>
          <Plus aria-hidden="true" />
          Record payment
        </Button>
      )}
      <DataTable
        caption="Payments"
        columns={columns}
        rows={paymentsQuery.data?.payments}
        query={paymentsQuery}
        pagination={paymentsQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="No payments yet."
      />
      {recording && <RecordPaymentDialog supplier={supplier} onClose={() => setRecording(false)} />}
      {voiding && (
        <VoidPaymentDialog
          supplierId={supplier.id}
          payment={voiding}
          onClose={() => setVoiding(null)}
        />
      )}
    </div>
  );
}
