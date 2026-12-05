import { StatusBadge } from '@/components/StatusBadge';
import { formatQuantity } from '@/lib/format';

/** Quantity at one location, with a low-stock badge at or below a non-zero threshold. */
export function StockLevel({ level, unitType }) {
  const isLow = level.lowStockThreshold > 0 && level.quantity <= level.lowStockThreshold;

  return (
    <span className="inline-flex flex-wrap items-center gap-2 tabular-nums">
      {formatQuantity(level.quantity, unitType)}
      {isLow && <StatusBadge status="low" />}
    </span>
  );
}
