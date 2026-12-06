import { useState } from 'react';
import { Ban, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table/DataTable';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime, formatMoney } from '@/lib/format';
import { RecordPaymentDialog, VoidPaymentDialog } from './PaymentDialogs';
import { useCustomerPayments } from './use-customers';

/** Khata payments from `customer`. Sellers record them; `customers` voids them. */
export function CustomerPayments({ customer }) {
  const { user } = useAuth();
  const canRecord = can(user, 'sell');
  const canVoid = can(user, 'customers');
  const { data: settings } = useSettings();
  const [page, setPage] = useState(1);
  const paymentsQuery = useCustomerPayments(customer.id, { page });
  const [recording, setRecording] = useState(false);
  const [voiding, setVoiding] = useState(null);

  const columns = [
    { id: 'number', header: 'Payment', cell: (payment) => payment.paymentNumber },
    {
      id: 'paidAt',
      header: 'Paid on',
      cell: (payment) => formatDateTime(payment.paidAt, settings?.timezone),
    },
    {
      id: 'amount',
      header: 'Amount',
      className: 'text-right tabular-nums',
      cell: (payment) => formatMoney(payment.amount, settings?.currencyLabel),
    },
    {
      id: 'by',
      header: 'Taken by',
      className: 'hidden pl-6 md:table-cell',
      cell: (payment) => payment.createdBy?.name ?? '-',
    },
    {
      id: 'note',
      header: 'Note',
      className: 'hidden whitespace-normal lg:table-cell',
      cell: (payment) =>
        payment.status === 'voided' ? `Voided: ${payment.voidReason}` : payment.note || '-',
    },
    { id: 'status', header: 'Status', cell: (payment) => <StatusBadge status={payment.status} /> },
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
      {canRecord && (
        <Button
          className="w-fit"
          disabled={customer.balance <= 0}
          onClick={() => setRecording(true)}
        >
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
      {recording && <RecordPaymentDialog customer={customer} onClose={() => setRecording(false)} />}
      {voiding && (
        <VoidPaymentDialog
          customerId={customer.id}
          payment={voiding}
          onClose={() => setVoiding(null)}
        />
      )}
    </div>
  );
}
