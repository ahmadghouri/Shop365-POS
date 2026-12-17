import { formatQuantity } from '@/lib/format';

/** How an item left a bill before payment. */
export const VOID_KIND_LABELS = {
  removed: 'Item removed',
  reduced: 'Quantity lowered',
  cleared: 'Bill cleared',
  heldDeleted: 'Held bill deleted',
};

/** "2 × 500 g (1 kg)" for units, "750 g" or "3 pcs" for the rest. */
export function voidQuantityText(item) {
  const total = formatQuantity(item.quantity, item.unitType);
  return item.count ? `${item.count} × ${item.unitLabel ?? 'unit'} (${total})` : total;
}
