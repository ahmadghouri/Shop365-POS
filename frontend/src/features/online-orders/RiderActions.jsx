import { useState } from 'react';
import { toast } from 'sonner';
import { Bike, Truck } from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { QueryState } from '@/components/QueryState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  useAssignOnlineRider,
  useOnlineRiders,
  useSendToShop365Riders,
} from '@/features/online-orders/use-online-orders';

// Shop365 rider stages before pick-up, in words for the shop. Later steps show in the status.
const RIDER_STAGES = Object.freeze({
  accepted: 'on the way to the shop',
  at_shop: 'at the shop',
});

/** Who delivers the order: its rider, or the Shop365 riders still looking for one. */
export function RiderLine({ order }) {
  if (order.rider) {
    const stage = RIDER_STAGES[order.rider.stage];
    return (
      <p className="text-sm">
        Rider <span className="font-medium">{order.rider.name}</span>
        {order.rider.phone && ` (${order.rider.phone})`}
        {stage && `, ${stage}`}
      </p>
    );
  }
  if (order.status === 'preparing' && order.deliveryMode === 'platform') {
    return <p className="text-sm text-muted-foreground">Shop365 riders will pick it up.</p>;
  }
  return null;
}

function riderState(rider) {
  if (!rider.isOnline) return 'Offline';
  if (rider.busy) return 'On a delivery';
  return 'Free';
}

/** Picks one of the shop's own Shop365 riders for a packing order. */
function AssignRiderButton({ order }) {
  const [open, setOpen] = useState(false);
  const riders = useOnlineRiders({ enabled: open });
  const assign = useAssignOnlineRider();

  async function pick(rider) {
    try {
      await assign.mutateAsync({ orderId: order.id, riderId: rider.shop365Id });
      toast.success(`Order ${order.number} given to ${rider.name}.`);
      setOpen(false);
    } catch (error) {
      toast.error(error.message);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Bike aria-hidden="true" />
          {order.rider ? 'Change rider' : 'Assign rider'}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rider for order {order.number}</DialogTitle>
          <DialogDescription>
            Your own riders on Shop365. A rider who is offline or on a delivery cannot take it.
          </DialogDescription>
        </DialogHeader>
        <QueryState query={riders}>
          {(data) =>
            data.riders.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No riders yet. Add riders on your Shop365 dashboard, or send the order to the
                Shop365 riders.
              </p>
            ) : (
              <ul className="grid gap-2">
                {data.riders.map((rider) => {
                  const state = riderState(rider);
                  const current = order.rider?.shop365Id === rider.shop365Id;
                  return (
                    <li
                      key={rider.shop365Id}
                      className="flex items-center justify-between gap-2 rounded-md border p-2"
                    >
                      <span className="text-sm">
                        <span className="font-medium">{rider.name}</span>
                        {rider.phone && ` (${rider.phone})`}
                      </span>
                      <span className="flex items-center gap-2">
                        <Badge variant={state === 'Free' ? 'secondary' : 'outline'}>{state}</Badge>
                        <Button
                          size="sm"
                          disabled={state !== 'Free' || current || assign.isPending}
                          aria-label={`Give to ${rider.name}`}
                          onClick={() => pick(rider)}
                        >
                          {current ? 'Assigned' : 'Give'}
                        </Button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )
          }
        </QueryState>
      </DialogContent>
    </Dialog>
  );
}

/** Hands the order to the Shop365 platform riders instead of the shop's own. */
function SendToShop365RidersButton({ order }) {
  const send = useSendToShop365Riders();

  async function run() {
    try {
      await send.mutateAsync({ orderId: order.id });
      toast.success(`Order ${order.number} sent to the Shop365 riders.`);
    } catch (error) {
      toast.error(error.message);
    }
  }

  return (
    <ConfirmDialog
      title={`Send order ${order.number} to the Shop365 riders?`}
      description="Shop365 finds a free rider near the shop. Your own rider, if any, is taken off this order."
      confirmLabel="Send"
      onConfirm={run}
    >
      <Button size="sm" variant="outline" disabled={send.isPending}>
        <Truck aria-hidden="true" />
        Send to Shop365 riders
      </Button>
    </ConfirmDialog>
  );
}

/**
 * Rider buttons for an order being packed (Shop365 assigns riders only then). "Send to
 * Shop365 riders" is hidden once the platform already has the order.
 */
export function RiderActions({ order }) {
  if (order.status !== 'preparing') {
    return null;
  }
  const withPlatform = order.deliveryMode === 'platform' && !order.rider;
  return (
    <>
      <AssignRiderButton order={order} />
      {!withPlatform && <SendToShop365RidersButton order={order} />}
    </>
  );
}
