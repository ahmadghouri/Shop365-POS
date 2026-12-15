import { StatusBadge } from '@/components/StatusBadge';
import { formatQuantity, formatStockInUnits } from '@/lib/format';

/**
 * Quantity at one location in whole units, with a badge below zero (sold past the stock) or at or
 * below a non-zero low-stock threshold. `totalOnly` shows just the total ("2.75 kg"), without units.
 */
export function StockLevel({ level, product, totalOnly = false }) {
  const isMinus = level.quantity < 0;
  const isLow = !isMinus && level.lowStockThreshold > 0 && level.quantity <= level.lowStockThreshold;

  return (
    <span className="inline-flex items-center gap-2 tabular-nums">
      {totalOnly
        ? formatQuantity(level.quantity, product.unitType)
        : formatStockInUnits(level.quantity, product)}
      {isMinus && <StatusBadge status="minus" />}
      {isLow && <StatusBadge status="low" />}
    </span>
  );
}
