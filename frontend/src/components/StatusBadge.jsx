import {
  Ban,
  CalendarClock,
  CalendarX,
  CircleAlert,
  CircleCheck,
  CircleMinus,
  CircleX,
  Bike,
  BellRing,
  Clock,
  Factory,
  FilePen,
  Hourglass,
  ListChecks,
  Package,
  PackageCheck,
  Send,
  TriangleAlert,
  Undo2,
  Wallet,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const SUCCESS = 'border-success/40 text-success';
const WARNING = 'border-destructive/40 text-destructive';

const STATUSES = Object.freeze({
  active: { label: 'Active', icon: CircleCheck, variant: 'outline', className: SUCCESS },
  inactive: { label: 'Inactive', icon: CircleMinus, variant: 'secondary' },
  draft: { label: 'Draft', icon: FilePen, variant: 'secondary' },
  open: { label: 'Open', icon: ListChecks, variant: 'outline' },
  ordered: { label: 'Ordered', icon: Send, variant: 'outline' },
  // Processing orders at the mill.
  in_process: { label: 'At processing', icon: Factory, variant: 'outline' },
  received: { label: 'Received', icon: PackageCheck, variant: 'outline', className: SUCCESS },
  cancelled: { label: 'Cancelled', icon: CircleX, variant: 'secondary' },
  completed: { label: 'Completed', icon: CircleCheck, variant: 'outline', className: SUCCESS },
  voided: { label: 'Voided', icon: Ban, variant: 'destructive' },
  return: { label: 'Return', icon: Undo2, variant: 'secondary' },
  low: { label: 'Low stock', icon: TriangleAlert, variant: 'outline', className: WARNING },
  minus: { label: 'Minus stock', icon: TriangleAlert, variant: 'destructive' },
  expired: { label: 'Expired', icon: CalendarX, variant: 'destructive' },
  expiring: { label: 'Expiring soon', icon: CalendarClock, variant: 'outline', className: WARNING },
  pending: { label: 'Waiting', icon: Clock, variant: 'outline' },
  failed: { label: 'Failed', icon: CircleAlert, variant: 'destructive' },
  // Supplier balances.
  unpaid: { label: 'Unpaid', icon: Hourglass, variant: 'outline', className: WARNING },
  advance: { label: 'Advance', icon: Wallet, variant: 'outline' },
  paid_up: { label: 'Paid up', icon: CircleCheck, variant: 'outline', className: SUCCESS },
  // Reviews, such as a cashier's cash count ('pending' there shows as awaiting_approval).
  awaiting_approval: { label: 'Waiting for approval', icon: Hourglass, variant: 'outline' },
  approved: { label: 'Approved', icon: CircleCheck, variant: 'outline', className: SUCCESS },
  reversed: { label: 'Reversed', icon: Undo2, variant: 'secondary' },
  rejected: { label: 'Rejected', icon: CircleX, variant: 'destructive' },
  // The Shop365 connection.
  connected: { label: 'Connected', icon: CircleCheck, variant: 'outline', className: SUCCESS },
  not_connected: { label: 'Not connected', icon: CircleMinus, variant: 'secondary' },
  connection_error: { label: 'Not working', icon: TriangleAlert, variant: 'destructive' },
  // Shop365 online orders (docs/ONLINE-STORE-FLOW.md section 5).
  online_pending: { label: 'New', icon: BellRing, variant: 'destructive' },
  online_confirmed: { label: 'Accepted', icon: CircleCheck, variant: 'outline' },
  online_preparing: { label: 'Packing', icon: Package, variant: 'outline' },
  online_picked_up: { label: 'With rider', icon: Bike, variant: 'outline' },
  online_out_for_delivery: { label: 'On the way', icon: Bike, variant: 'outline' },
  online_delivered: { label: 'Delivered', icon: PackageCheck, variant: 'outline', className: SUCCESS },
  online_cancelled: { label: 'Cancelled', icon: CircleX, variant: 'secondary' },
});

/** One badge style per status (icon + text, so color is never the only signal). */
export function StatusBadge({ status, className }) {
  const config = STATUSES[status];

  if (!config) {
    return (
      <Badge variant="outline" className={className}>
        {status}
      </Badge>
    );
  }

  const { label, icon: Icon, variant } = config;
  return (
    <Badge variant={variant} className={cn(config.className, className)}>
      <Icon aria-hidden="true" />
      {label}
    </Badge>
  );
}
