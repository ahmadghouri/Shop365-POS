import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/data-table/DataTable';
import { FilterSelect } from '@/components/data-table/FilterSelect';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { LOCATION_LABELS } from '@/features/inventory/inventory-labels';
import { useBatches } from '@/features/inventory/use-inventory';
import { useSettings } from '@/features/settings/use-settings';
import { useCreateWriteOff } from '@/features/write-offs/use-write-offs';
import { useListParams } from '@/hooks/use-list-params';
import { formatDate, formatQuantity } from '@/lib/format';
import { createRequestId } from '@/lib/request-id';

const FILTER_DEFAULTS = { status: 'expired', days: '30', location: '' };
const LOCATION_OPTIONS = [
  { value: '', label: 'Both locations' },
  ...Object.entries(LOCATION_LABELS).map(([value, label]) => ({ value, label })),
];
const DAYS_OPTIONS = ['7', '30', '60', '90'].map((days) => ({
  value: days,
  label: `Next ${days} days`,
}));

/**
 * Asks to write off the whole remaining batch as expired. It waits for approval, except the
 * owner's, which takes the stock out at once. Mounted only while open.
 */
function RemoveBatchDialog({ batch, onClose }) {
  const { user } = useAuth();
  const isOwner = user.role === 'super_admin';
  const createWriteOff = useCreateWriteOff();
  const [clientRequestId] = useState(createRequestId);
  const quantity = formatQuantity(batch.quantity, batch.product.unitType);

  async function removeBatch() {
    try {
      const { writeOff } = await createWriteOff.mutateAsync({
        clientRequestId,
        items: [
          {
            productId: batch.product.id,
            location: batch.location,
            quantity: batch.quantity,
            reason: 'expiry',
            batchId: batch.id,
          },
        ],
      });
      toast.success(
        writeOff.status === 'approved'
          ? `${quantity} of ${batch.product.name} was removed as expired (${writeOff.writeOffNumber}).`
          : `${writeOff.writeOffNumber} is sent for approval. The stock goes out once it is approved.`,
      );
    } catch (error) {
      toast.error(error.message);
    }
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={onClose}
      title={isOwner ? 'Remove expired stock?' : 'Ask to remove expired stock?'}
      description={
        isOwner
          ? `${quantity} of ${batch.product.name} leaves the ${batch.location} stock as expired.`
          : `A write-off for ${quantity} of ${batch.product.name} goes to a manager or the owner. The stock leaves the ${batch.location} once it is approved.`
      }
      confirmLabel={isOwner ? 'Remove stock' : 'Send for approval'}
      destructive
      onConfirm={removeBatch}
    />
  );
}

/** Stock that came in with an expiry date: what has expired and what expires soon. */
export function ExpiryPage() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const { page, filters, setPage, setFilters } = useListParams(FILTER_DEFAULTS);
  const { status, days, location } = filters;
  const batchesQuery = useBatches({
    page,
    status,
    location,
    ...(status === 'expiring' ? { days } : {}),
  });
  const [removing, setRemoving] = useState(null);

  const columns = [
    {
      id: 'product',
      header: 'Product',
      className: 'font-medium whitespace-normal',
      cell: (batch) => batch.product.name ?? '-',
    },
    { id: 'location', header: 'Location', cell: (batch) => LOCATION_LABELS[batch.location] },
    {
      id: 'quantity',
      header: 'Quantity',
      className: 'text-right tabular-nums',
      cell: (batch) => formatQuantity(batch.quantity, batch.product.unitType),
    },
    {
      id: 'expiry',
      header: 'Expires',
      className: 'pl-6',
      cell: (batch) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          {/* Expiry dates are calendar days stored as UTC midnight. */}
          {formatDate(batch.expiryDate, 'UTC')}
          <StatusBadge status={status} />
        </span>
      ),
    },
    {
      id: 'received',
      header: 'Received',
      className: 'hidden text-muted-foreground md:table-cell',
      cell: (batch) => formatDate(batch.receivedAt, settings?.timezone),
    },
  ];
  if (can(user, 'stock')) {
    columns.push({
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (batch) => (
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Remove ${batch.product.name} batch`}
          onClick={() => setRemoving(batch)}
        >
          <Trash2 aria-hidden="true" />
          Remove
        </Button>
      ),
    });
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Expiry"
        description="Batches received with an expiry date, oldest first. Remove expired stock so it is not sold."
      />

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={status} onValueChange={(next) => setFilters({ status: next })}>
          <TabsList>
            <TabsTrigger value="expired">Expired</TabsTrigger>
            <TabsTrigger value="expiring">Expiring soon</TabsTrigger>
          </TabsList>
        </Tabs>
        {status === 'expiring' && (
          <FilterSelect
            label="Expiring within"
            value={days}
            options={DAYS_OPTIONS}
            onChange={(next) => setFilters({ days: next })}
          />
        )}
        <FilterSelect
          label="Filter by location"
          value={location}
          options={LOCATION_OPTIONS}
          onChange={(next) => setFilters({ location: next })}
        />
      </div>

      <DataTable
        caption={status === 'expired' ? 'Expired stock' : 'Stock expiring soon'}
        columns={columns}
        rows={batchesQuery.data?.batches}
        query={batchesQuery}
        pagination={batchesQuery.data?.pagination}
        onPageChange={setPage}
        emptyMessage={
          status === 'expired' ? 'No expired stock.' : 'Nothing expires in this period.'
        }
      />

      {removing && <RemoveBatchDialog batch={removing} onClose={() => setRemoving(null)} />}
    </div>
  );
}
