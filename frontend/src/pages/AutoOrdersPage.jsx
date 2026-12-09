import { useState } from 'react';
import { Link } from 'react-router';
import { Pencil, RefreshCw, Save, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/data-table/DataTable';
import { FormField } from '@/components/form/FormField';
import { SubmitButton } from '@/components/form/SubmitButton';
import { PageHeader } from '@/components/PageHeader';
import { QueryState } from '@/components/QueryState';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/auth-context';
import { can } from '@/features/auth/roles';
import {
  useAutoOrders,
  useDraftLowStockOrders,
  useUpdateAutoExtraPercent,
} from '@/features/purchase-orders/use-purchase-orders';
import { useStatusChange } from '@/features/purchase-orders/use-status-change';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime, formatMoney, formatQuantity } from '@/lib/format';
import { lineTotal } from '@/lib/pricing';

// Mirrors the backend limit.
const MAX_EXTRA_PERCENT = 200;

/** Why a low product is not drafted, or what a check would draft. */
function lowProductNote(row, salesDays) {
  if (row.reason === 'no_supplier') {
    return 'Never received from a supplier: order it once from Purchase orders.';
  }
  if (row.reason === 'no_sales') {
    return `No sales in the last ${salesDays} days.`;
  }
  return `Check low stock now drafts ${formatQuantity(row.quantity, row.unitType)}.`;
}

/** For example "500 g warehouse, 2 kg shop". */
const stockText = (stock, unitType) =>
  `${formatQuantity(stock.warehouse, unitType)} warehouse, ${formatQuantity(stock.shop, unitType)} shop`;

function AutoDraft({ order, salesDays, canOrder, statusChange, money, timeZone }) {
  const changing = statusChange.pendingId === order.id;
  const columns = [
    {
      id: 'product',
      header: 'Product',
      className: 'min-w-40 font-medium whitespace-normal',
      cell: (item) => item.productName,
    },
    {
      id: 'stock',
      header: 'Stock now',
      className: 'text-muted-foreground',
      cell: (item) => stockText(item.stock, item.unitType),
    },
    {
      id: 'sold',
      header: `Sold (${salesDays} days)`,
      className: 'text-right tabular-nums',
      cell: (item) => formatQuantity(item.soldQuantity, item.unitType),
    },
    {
      id: 'quantity',
      header: 'Order',
      className: 'text-right font-medium tabular-nums',
      cell: (item) => formatQuantity(item.quantity, item.unitType),
    },
    {
      id: 'cost',
      header: 'Unit cost',
      className: 'text-right tabular-nums',
      cell: (item) => money(item.unitCost),
    },
    {
      id: 'total',
      header: 'Total',
      className: 'text-right tabular-nums',
      cell: (item) => money(lineTotal(item.quantity, item.unitCost, item.unitType)),
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          {order.supplier.name}
        </CardTitle>
        <CardDescription>
          <Link to={`/purchase-orders/${order.id}`} className="underline-offset-4 hover:underline">
            {order.poNumber}
          </Link>{' '}
          drafted {formatDateTime(order.createdAt, timeZone)}
        </CardDescription>
        {canOrder && (
          <CardAction className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link to={`/purchase-orders/${order.id}/edit`}>
                <Pencil aria-hidden="true" />
                Edit
              </Link>
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={changing}
              onClick={() => statusChange.confirm('cancel', order)}
            >
              <X aria-hidden="true" />
              Cancel
            </Button>
            <Button size="sm" disabled={changing} onClick={() => statusChange.confirm('order', order)}>
              <Send aria-hidden="true" />
              Mark as ordered
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        <DataTable caption={`${order.poNumber} lines`} columns={columns} rows={order.items} />
      </CardContent>
      <CardFooter className="justify-end gap-2 text-sm">
        <span className="text-muted-foreground">Order total</span>
        <span className="font-semibold tabular-nums">{money(order.orderTotal)}</span>
      </CardFooter>
    </Card>
  );
}

function LowProducts({ rows, salesDays }) {
  const columns = [
    {
      id: 'product',
      header: 'Product',
      className: 'min-w-40 font-medium whitespace-normal',
      cell: (row) => row.name,
    },
    {
      id: 'stock',
      header: 'Stock now',
      className: 'text-muted-foreground',
      cell: (row) => stockText(row.stock, row.unitType),
    },
    {
      id: 'sold',
      header: `Sold (${salesDays} days)`,
      className: 'text-right tabular-nums',
      cell: (row) => formatQuantity(row.soldQuantity, row.unitType),
    },
    { id: 'supplier', header: 'Last supplier', cell: (row) => row.supplier?.name ?? '-' },
    {
      id: 'note',
      header: 'Note',
      className: 'min-w-56 whitespace-normal text-muted-foreground',
      cell: (row) => lowProductNote(row, salesDays),
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Low stock on no order
        </CardTitle>
        <CardDescription>Low products that are not on any draft or ordered purchase order.</CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable
          caption="Low stock on no order"
          columns={columns}
          rows={rows}
          getRowId={(row) => row.productId}
        />
      </CardContent>
    </Card>
  );
}

/** Sets the percent new drafts add on top of the sales; existing drafts keep their quantities. */
function ExtraPercentForm({ extraPercent }) {
  const [value, setValue] = useState(String(extraPercent));
  const [error, setError] = useState(null);
  const updateExtraPercent = useUpdateAutoExtraPercent();

  async function handleSubmit(event) {
    event.preventDefault();
    const percent = Number(value);
    const valid =
      value.trim() !== '' && Number.isInteger(percent) && percent >= 0 && percent <= MAX_EXTRA_PERCENT;
    if (!valid) {
      setError(`Enter a whole number from 0 to ${MAX_EXTRA_PERCENT}`);
      return;
    }
    setError(null);
    try {
      await updateExtraPercent.mutateAsync(percent);
      toast.success(`New drafts will order the sales plus ${percent}%.`);
    } catch (saveError) {
      toast.error(saveError.message);
    }
  }

  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={handleSubmit}
      noValidate
      aria-label="Extra on top of sales"
    >
      <FormField label="Extra on top of sales (%)" error={error} className="w-48">
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          max={MAX_EXTRA_PERCENT}
          step={1}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </FormField>
      <SubmitButton
        pending={updateExtraPercent.isPending}
        icon={Save}
        pendingLabel="Saving..."
        className="w-fit"
      >
        Save
      </SubmitButton>
    </form>
  );
}

/**
 * Purchase orders the system drafted when a product's stock ran low. Marking one as ordered
 * moves it to Purchase orders.
 */
export function AutoOrdersPage() {
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const autoOrders = useAutoOrders();
  const draftLowStock = useDraftLowStockOrders();
  const statusChange = useStatusChange();
  const canOrder = can(user, 'purchaseOrders');
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);

  async function handleCheck() {
    try {
      const { drafted } = await draftLowStock.mutateAsync();
      toast.success(drafted ? `${drafted} product(s) added to drafts.` : 'Nothing new to draft.');
    } catch (error) {
      toast.error(error.message);
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Auto orders"
        description={
          autoOrders.data &&
          `When a product's stock runs low, its last ${autoOrders.data.salesDays} days' sales plus ${autoOrders.data.extraPercent}% are drafted from its last supplier. Check the drafts, edit them if needed, then mark them as ordered to move them to Purchase orders.`
        }
        actions={
          canOrder && (
            <Button variant="outline" disabled={draftLowStock.isPending} onClick={handleCheck}>
              <RefreshCw aria-hidden="true" />
              Check low stock now
            </Button>
          )
        }
      />

      {canOrder && autoOrders.data && (
        // Keyed by the saved percent, so a change saved anywhere resets the input.
        <ExtraPercentForm
          key={autoOrders.data.extraPercent}
          extraPercent={autoOrders.data.extraPercent}
        />
      )}

      <QueryState query={autoOrders}>
        {({ purchaseOrders, lowProducts, salesDays }) => (
          <>
            {purchaseOrders.length === 0 && (
              <p className="text-sm text-muted-foreground">No automatic drafts to check.</p>
            )}
            {purchaseOrders.map((order) => (
              <AutoDraft
                key={order.id}
                order={order}
                salesDays={salesDays}
                canOrder={canOrder}
                statusChange={statusChange}
                money={money}
                timeZone={settings?.timezone}
              />
            ))}
            {lowProducts.length > 0 && <LowProducts rows={lowProducts} salesDays={salesDays} />}
          </>
        )}
      </QueryState>

      <ConfirmDialog {...statusChange.dialogProps} />
    </div>
  );
}
