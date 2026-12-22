import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Link } from 'react-router';
import { Check, Package, Printer, RefreshCw, X } from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { PageHeader } from '@/components/PageHeader';
import { PrintArea } from '@/components/PrintArea';
import { QueryState } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { OrderSlip } from '@/features/online-orders/OrderSlip';
import { paymentLabel } from '@/features/online-orders/payment-labels';
import { RiderActions, RiderLine } from '@/features/online-orders/RiderActions';
import { ringNewOrder } from '@/features/online-orders/ring';
import {
  useChangeOnlineOrderStatus,
  useOnlineOrders,
  useSyncOnlineOrders,
} from '@/features/online-orders/use-online-orders';
import { useSettings } from '@/features/settings/use-settings';
import { formatDateTime, formatMoney } from '@/lib/format';

const VIEWS = [
  { value: 'open', label: 'Open' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'all', label: 'All' },
];

// What the online manager may do from each Shop365 status (guide 5.4).
const NEXT_STEPS = Object.freeze({
  pending: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['cancelled'],
});

function RejectButton({ order, pending, onReject }) {
  const [reason, setReason] = useState('');
  const id = `reject-reason-${order.id}`;
  return (
    <ConfirmDialog
      title={`Reject order ${order.number}?`}
      description="Shop365 cancels the order and tells the customer the reason. Its stock is released."
      details={
        <div className="grid gap-2">
          <Label htmlFor={id}>Reason</Label>
          <Textarea
            id={id}
            maxLength={200}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="For example: Out of stock"
          />
        </div>
      }
      confirmLabel="Reject order"
      confirmDisabled={!reason.trim()}
      destructive
      onConfirm={() => onReject(reason.trim())}
    >
      <Button size="sm" variant="outline" disabled={pending}>
        <X aria-hidden="true" />
        Reject
      </Button>
    </ConfirmDialog>
  );
}

function OrderCard({ order, settings, onPrint }) {
  const change = useChangeOnlineOrderStatus();
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const steps = NEXT_STEPS[order.status] ?? [];
  const unlinked = order.items.filter((item) => !item.linked).length;

  async function run(status, reason) {
    try {
      await change.mutateAsync({ orderId: order.id, status, reason });
      toast.success(`Order ${order.number} updated.`);
    } catch (error) {
      toast.error(error.message);
    }
  }

  return (
    <Card aria-label={`Order ${order.number}`}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          {order.number}
          <StatusBadge status={`online_${order.status}`} />
        </CardTitle>
        <span className="text-sm text-muted-foreground">
          {formatDateTime(order.placedAt, settings?.timezone)}
        </span>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div className="text-sm">
          <p className="font-medium">
            {order.customer?.name} {order.customer?.phone && `(${order.customer.phone})`}
          </p>
          <p className="text-muted-foreground">{order.customer?.address}</p>
        </div>
        <ul className="grid gap-1 text-sm">
          {order.items.map((item, index) => (
            <li key={index} className="flex justify-between gap-2">
              <span>
                {item.quantity} x {item.title}
                {item.sizeName && ` (${item.sizeName})`}
                {!item.linked && <span className="text-destructive"> (not linked)</span>}
              </span>
              <span className="tabular-nums">{money(item.lineTotal)}</span>
            </li>
          ))}
        </ul>
        {unlinked > 0 && (
          <p className="text-sm text-destructive">
            {unlinked === 1 ? 'One item is' : `${unlinked} items are`} not linked to a POS product,
            so their stock is not held. Link them in Products, Sell online.
          </p>
        )}
        <p className="text-sm">
          Total <span className="font-medium">{money(order.total)}</span>,{' '}
          {paymentLabel(order.paymentMethod)}
        </p>
        <RiderLine order={order} />
        {order.cancelReason && (
          <p className="text-sm text-muted-foreground">Reason: {order.cancelReason}</p>
        )}
        {/* A delivered order becomes a sale on the Online channel (docs 4.6). */}
        {order.sale && (
          <p className="text-sm">
            Sale{' '}
            <Link to={`/sales/${order.sale.id}`} className="font-medium underline underline-offset-4">
              {order.sale.invoiceNo}
            </Link>
          </p>
        )}
        {!order.sale && order.saleError && (
          <p className="text-sm text-destructive">
            Not a sale yet: {order.saleError.message} It is tried again every minute or so.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {steps.includes('confirmed') && (
            <Button size="sm" disabled={change.isPending} onClick={() => run('confirmed')}>
              <Check aria-hidden="true" />
              Accept
            </Button>
          )}
          {steps.includes('preparing') && (
            <Button size="sm" disabled={change.isPending} onClick={() => run('preparing')}>
              <Package aria-hidden="true" />
              Packing
            </Button>
          )}
          <RiderActions order={order} />
          {steps.includes('cancelled') && (
            <RejectButton
              order={order}
              pending={change.isPending}
              onReject={(reason) => run('cancelled', reason)}
            />
          )}
          <Button size="sm" variant="ghost" onClick={() => onPrint(order)}>
            <Printer aria-hidden="true" />
            Print slip
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** Rings for each new order. Orders already new when the page opens do not ring. */
function useNewOrderRing(orders) {
  const seen = useRef(null);

  useEffect(() => {
    if (!orders) return;
    const firstLoad = seen.current === null;
    const fresh = orders.filter(
      (order) => order.status === 'pending' && !seen.current?.has(order.id),
    );
    seen.current = new Set([...(seen.current ?? []), ...orders.map((order) => order.id)]);
    if (!firstLoad && fresh.length > 0) {
      ringNewOrder();
    }
  }, [orders]);
}

/** Shop365 orders: accept, pack, give to a rider or reject; new ones ring. "Print slip" prints on request. */
export function OnlineOrdersPage() {
  const { data: settings } = useSettings();
  const [view, setView] = useState('open');
  const query = useOnlineOrders({ view, page: 1, limit: 50 });
  const sync = useSyncOnlineOrders();
  const [printQueue, setPrintQueue] = useState([]);
  const printing = printQueue[0] ?? null;

  const [print] = useState(() => (order) => setPrintQueue((queue) => [...queue, order]));
  useNewOrderRing(query.data?.orders);

  useEffect(() => {
    if (!printing) return undefined;
    // After the slip is in the print area: print it, then the next one.
    const timer = setTimeout(() => {
      window.print();
      setPrintQueue((queue) => queue.slice(1));
    }, 0);
    return () => clearTimeout(timer);
  }, [printing]);

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Online orders"
        description="Orders from Shop365. Keep this page open: new orders ring (click the page once so the browser allows sound). Print a slip with Print slip."
        actions={
          <Button
            variant="outline"
            disabled={sync.isPending}
            onClick={() =>
              sync.mutate(undefined, { onError: (error) => toast.error(error.message) })
            }
          >
            <RefreshCw aria-hidden="true" />
            Check now
          </Button>
        }
      />

      <Tabs value={view} onValueChange={setView}>
        <TabsList>
          {VIEWS.map((option) => (
            <TabsTrigger key={option.value} value={option.value}>
              {option.label}
              {option.value === 'open' && query.data?.newCount > 0 && ` (${query.data.newCount} new)`}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <QueryState query={query}>
        {(data) =>
          data.orders.length === 0 ? (
            <p className="text-muted-foreground">No orders here.</p>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {data.orders.map((order) => (
                <OrderCard key={order.id} order={order} settings={settings} onPrint={print} />
              ))}
            </div>
          )
        }
      </QueryState>

      {printing && (
        <PrintArea>
          <OrderSlip order={printing} settings={settings} />
        </PrintArea>
      )}
    </div>
  );
}
