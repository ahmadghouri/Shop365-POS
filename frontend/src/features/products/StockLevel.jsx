import { StatusBadge } from '@/components/StatusBadge';
import { formatStockInUnits } from '@/lib/format';

/** Quantity at one location in whole units, with a low-stock badge at or below a non-zero threshold. */
export function StockLevel({ level, product }) {
  const isLow = level.lowStockThreshold > 0 && level.quantity <= level.lowStockThreshold;

  return (
    <span className="inline-flex items-center gap-2 tabular-nums">
      {formatStockInUnits(level.quantity, product)}
      {isLow && <StatusBadge status="low" />}
    </span>
  );
}
