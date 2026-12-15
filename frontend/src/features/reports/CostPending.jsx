import { Hourglass } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { formatQuantity } from '@/lib/format';

/** "Cost pending", or with `quantity` (base units) of `unitType` still waiting: "Cost pending: 2 pcs". */
export function CostPendingBadge({ quantity, unitType }) {
  return (
    <Badge variant="outline" className="border-destructive/40 text-destructive">
      <Hourglass aria-hidden="true" />
      {quantity > 0 ? `Cost pending: ${formatQuantity(quantity, unitType)}` : 'Cost pending'}
    </Badge>
  );
}

/**
 * Warns that profit leaves out goods sold before their stock arrived: `lines` sold lines, or
 * `quantity` base units of one product. Renders nothing while none are waiting.
 */
export function CostPendingAlert({ lines = 0, quantity = 0, unitType }) {
  if (lines <= 0 && quantity <= 0) {
    return null;
  }

  const items =
    quantity > 0
      ? `${formatQuantity(quantity, unitType)} sold`
      : `${lines} sold ${lines === 1 ? 'item' : 'items'}`;

  return (
    <Alert>
      <Hourglass aria-hidden="true" />
      <AlertDescription>
        {`Cost pending for ${items}. They were sold before the stock arrived, so profit leaves out their cost until the purchase is received.`}
      </AlertDescription>
    </Alert>
  );
}
