import { formatQuantity } from '@/lib/format';

/** Base units in one sold unit ("Box of 8" -> 8 pcs), or 1 for a custom-quantity line. */
export function unitSize(item) {
  return item.unitId ? item.quantity / item.count : 1;
}

/** Base units still returnable. A unit line is returned in whole units, so a box is not split. */
export function returnableQuantity(item) {
  const size = unitSize(item);
  return Math.floor((item.quantity - item.returnedQuantity) / size) * size;
}

/** Base `quantity` of a sold line as text: "1 × Box of 8" for a unit line, "750 g" otherwise. */
export function formatLineQuantity(item, quantity) {
  const count = quantity / unitSize(item);
  return item.unitId && Number.isInteger(count)
    ? `${count} × ${item.unitLabel}`
    : formatQuantity(quantity, item.unitType);
}
