import { formatQuantity } from '@/lib/format';

/** Product lines as text: "Chana Daal 10 kg, Zeera 500 g". */
export const itemsText = (items) =>
  items.map((item) => `${item.productName} ${formatQuantity(item.quantity, item.unitType)}`).join(', ');

/** Total quantity of `items` when every one is measured in `unitType`, otherwise null. */
export function totalIn(items, unitType) {
  return items.every((item) => item.unitType === unitType)
    ? items.reduce((sum, item) => sum + (item.quantity ?? 0), 0)
    : null;
}

/** Kaat as a part of what was sent, "500 g (5%)"; a negative kaat (extra weight) shows unsigned. */
export function kaatText(kaat, sent, unitType) {
  const percent = Number(((Math.abs(kaat) * 100) / sent).toFixed(1));
  return `${formatQuantity(Math.abs(kaat), unitType)} (${percent}%)`;
}
