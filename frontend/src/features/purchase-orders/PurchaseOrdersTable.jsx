import { Link } from 'react-router';
import { Ellipsis, PackageCheck, Pencil, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/data-table/DataTable';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import { useSettings } from '@/features/settings/use-settings';
import { formatDate, formatMoney } from '@/lib/format';
import { RECEIVABLE_STATUSES, useStatusChange } from './use-status-change';

/** The actions the order's detail page offers for its status and the user's permissions. */
function OrderActions({ order, canChange, canReceive, pending, onConfirm }) {
  const canEdit = canChange && order.status === 'draft';

  return (
    <DropdownMenu modal={false}>
      {/* -my-2 keeps rows with and without this menu the same height. */}
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="-my-2"
          disabled={pending}
          aria-label={`Actions for ${order.poNumber}`}
        >
          {pending ? <Spinner label="Updating" /> : <Ellipsis aria-hidden="true" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {canEdit && (
          <DropdownMenuItem asChild>
            <Link to={`/purchase-orders/${order.id}/edit`}>
              <Pencil aria-hidden="true" />
              Edit
            </Link>
          </DropdownMenuItem>
        )}
        {canEdit && (
          <DropdownMenuItem onSelect={() => onConfirm('order', order)}>
            <Send aria-hidden="true" />
            Mark as ordered
          </DropdownMenuItem>
        )}
        {canReceive && (
          <DropdownMenuItem asChild>
            <Link to={`/purchase-orders/${order.id}?receive=1`}>
              <PackageCheck aria-hidden="true" />
              Receive
            </Link>
          </DropdownMenuItem>
        )}
        {canChange && (
          <>
            {(canEdit || canReceive) && <DropdownMenuSeparator />}
            <DropdownMenuItem variant="destructive" onSelect={() => onConfirm('cancel', order)}>
              <X aria-hidden="true" />
              Cancel order
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Purchase orders from `usePurchaseOrderList`; a row opens its order, its menu changes it. */
export function PurchaseOrdersTable({ query, onPageChange }) {
  const { user } = useAuth();
  const canChange = can(user, 'purchaseOrders');
  const canReceive = can(user, 'receivePurchaseOrders');
  const { data: settings } = useSettings();
  const statusChange = useStatusChange();
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);

  const columns = [
    {
      id: 'number',
      header: 'PO number',
      cell: (order) => (
        <Link
          to={`/purchase-orders/${order.id}`}
          className="font-medium underline-offset-4 hover:underline"
        >
          {order.poNumber}
        </Link>
      ),
    },
    { id: 'supplier', header: 'Supplier', cell: (order) => order.supplier.name },
    { id: 'status', header: 'Status', cell: (order) => <StatusBadge status={order.status} /> },
    {
      id: 'discount',
      header: 'Discount',
      className: 'text-right tabular-nums',
      cell: (order) => (order.discount?.amount > 0 ? money(order.discount.amount) : '-'),
    },
    {
      id: 'total',
      header: 'Total',
      className: 'text-right tabular-nums',
      cell: (order) => money(order.receivedTotal ?? order.orderTotal),
    },
    {
      id: 'expected',
      header: 'Expected',
      className: 'hidden pl-6 md:table-cell',
      // Calendar days are stored as UTC midnight.
      cell: (order) => formatDate(order.expectedDate, 'UTC') || '-',
    },
    {
      id: 'created',
      header: 'Created',
      className: 'hidden md:table-cell',
      cell: (order) => formatDate(order.createdAt, settings?.timezone),
    },
  ];
  if (canChange || canReceive) {
    columns.push({
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (order) =>
        RECEIVABLE_STATUSES.includes(order.status) && (
          <OrderActions
            order={order}
            canChange={canChange}
            canReceive={canReceive}
            pending={statusChange.pendingId === order.id}
            onConfirm={statusChange.confirm}
          />
        ),
    });
  }

  return (
    <>
      <DataTable
        caption="Purchase orders"
        columns={columns}
        rows={query.data?.purchaseOrders}
        getRowHref={(order) => `/purchase-orders/${order.id}`}
        query={query}
        pagination={query.data?.pagination}
        onPageChange={onPageChange}
        emptyMessage="No purchase orders match your filters."
      />
      <ConfirmDialog {...statusChange.dialogProps} />
    </>
  );
}
