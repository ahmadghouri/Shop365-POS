import { useState } from 'react';
import { Link } from 'react-router';
import { Factory, PackageCheck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { CancelProcessingDialog } from '@/features/inventory/CancelProcessingDialog';
import { itemsText, kaatLabel } from '@/features/inventory/processing-format';
import { ProcessingFormDialog } from '@/features/inventory/ProcessingFormDialog';
import { ReceiveProcessingDialog } from '@/features/inventory/ReceiveProcessingDialog';
import { useProcessingOrders } from '@/features/inventory/use-inventory';
import { formatRate } from '@/features/pos/pos-format';
import { useSettings } from '@/features/settings/use-settings';
import { useListParams } from '@/hooks/use-list-params';
import { formatDateTime, formatMoney, formatQuantity } from '@/lib/format';

const FILTER_DEFAULTS = { status: '' };
const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'in_process', label: 'At processing' },
  { value: 'received', label: 'Received' },
  { value: 'cancelled', label: 'Cancelled' },
];

/** Items sent to be ground or mixed into another product, and what came back. */
export function ProcessingPage() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const currencyLabel = settings?.currencyLabel;
  const { page, filters, setPage, setFilters } = useListParams(FILTER_DEFAULTS);
  const processingQuery = useProcessingOrders({ page, status: filters.status });
  // `{ kind: 'new' | 'receive' | 'cancel', order? }` while a dialog is open.
  const [dialog, setDialog] = useState(null);
  const closeDialog = () => setDialog(null);

  const columns = [
    {
      id: 'number',
      header: 'Processing',
      cell: (order) => (
        <Link
          to={`/inventory/processing/${order.id}`}
          className="font-medium underline-offset-4 hover:underline"
        >
          {order.processingNumber}
        </Link>
      ),
    },
    {
      id: 'date',
      header: 'Date',
      className: 'text-muted-foreground',
      cell: (order) => formatDateTime(order.createdAt, settings?.timezone),
    },
    { id: 'status', header: 'Status', cell: (order) => <StatusBadge status={order.status} /> },
    {
      id: 'sent',
      header: 'Sent',
      className: 'min-w-60 whitespace-normal',
      cell: (order) => itemsText(order.inputs),
    },
    {
      id: 'result',
      header: 'Result',
      className: 'whitespace-normal',
      cell: ({ output, received }) =>
        received
          ? `${output.productName} ${formatQuantity(received.quantity, output.unitType)}`
          : output.productName,
    },
    { id: 'kaat', header: 'Kaat', className: 'tabular-nums', cell: kaatLabel },
    ...(can(user, 'reports')
      ? [
          {
            id: 'value',
            header: 'Value sent',
            className: 'text-right tabular-nums',
            cell: (order) => formatMoney(order.inputValue, currencyLabel),
          },
          {
            id: 'cost',
            header: 'New cost',
            className: 'hidden text-right tabular-nums md:table-cell',
            cell: ({ output, received }) =>
              Number.isInteger(received?.unitCost)
                ? formatRate(received.unitCost, output.unitType, currencyLabel)
                : '-',
          },
        ]
      : []),
    {
      id: 'processor',
      header: 'Mill',
      className: 'hidden pl-6 lg:table-cell',
      cell: (order) => order.processor || '-',
    },
    {
      id: 'by',
      header: 'By',
      className: 'hidden lg:table-cell',
      cell: (order) => order.createdBy.name,
    },
  ];
  if (can(user, 'stock')) {
    columns.push({
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (order) =>
        order.status === 'in_process' && (
          <span className="inline-flex gap-1">
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Receive ${order.processingNumber}`}
              onClick={() => setDialog({ kind: 'receive', order })}
            >
              <PackageCheck aria-hidden="true" />
              Receive
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Cancel ${order.processingNumber}`}
              onClick={() => setDialog({ kind: 'cancel', order })}
            >
              <X aria-hidden="true" />
              Cancel
            </Button>
          </span>
        ),
    });
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Processing"
        description="Send items to be ground or mixed, for example chana daal into besan, then receive what comes back with its kaat, cost and new price."
        actions={
          can(user, 'stock') && (
            <Button onClick={() => setDialog({ kind: 'new' })}>
              <Factory aria-hidden="true" />
              New processing
            </Button>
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
        caption="Processing"
        columns={columns}
        rows={processingQuery.data?.processingOrders}
        getRowHref={(order) => `/inventory/processing/${order.id}`}
        query={processingQuery}
        pagination={processingQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage="Nothing sent for processing yet."
      />

      {dialog?.kind === 'new' && <ProcessingFormDialog onClose={closeDialog} />}
      {dialog?.kind === 'receive' && (
        <ReceiveProcessingDialog order={dialog.order} onClose={closeDialog} />
      )}
      {dialog?.kind === 'cancel' && (
        <CancelProcessingDialog order={dialog.order} onClose={closeDialog} />
      )}
    </div>
  );
}
