import {
  Ban,
  CalendarClock,
  CalendarX,
  CircleCheck,
  CircleMinus,
  CircleX,
  FilePen,
  ListChecks,
  PackageCheck,
  Send,
  TriangleAlert,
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
  received: { label: 'Received', icon: PackageCheck, variant: 'outline', className: SUCCESS },
  cancelled: { label: 'Cancelled', icon: CircleX, variant: 'secondary' },
  completed: { label: 'Completed', icon: CircleCheck, variant: 'outline', className: SUCCESS },
  voided: { label: 'Voided', icon: Ban, variant: 'destructive' },
  low: { label: 'Low stock', icon: TriangleAlert, variant: 'outline', className: WARNING },
  expired: { label: 'Expired', icon: CalendarX, variant: 'destructive' },
  expiring: { label: 'Expiring soon', icon: CalendarClock, variant: 'outline', className: WARNING },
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
