/** Same order as the backend `LOCATIONS`. */
export const LOCATION_LABELS = Object.freeze({ warehouse: 'Warehouse', shop: 'Shop' });

export const MOVEMENT_TYPE_LABELS = Object.freeze({
  opening: 'Opening',
  adjustment: 'Adjustment',
  transfer_out: 'Transfer out',
  transfer_in: 'Transfer in',
  purchase_receive: 'Purchase received',
  sale: 'Sale',
  sale_void: 'Sale voided',
  sale_return: 'Sale return',
  convert_out: 'Converted out',
  convert_in: 'Converted in',
  processing_out: 'Sent for processing',
  processing_in: 'Received from processing',
  processing_return: 'Processing cancelled',
  supplier_return: 'Returned to supplier',
  expense: 'Expense',
  expense_void: 'Expense voided',
});

export const ADJUSTMENT_REASON_LABELS = Object.freeze({
  opening_stock: 'Opening stock',
  stock_in: 'Stock in',
  wastage: 'Wastage',
  damage: 'Damage',
  expiry: 'Expired',
  count_correction: 'Count correction',
  other: 'Other',
});

/**
 * "Adjustment: Wastage"; a reason that already names its type ("Opening stock") stands alone.
 * A movement of a Shop365 order says so: "Sale (Shop365 online)".
 */
export function movementLabel({ type, reason, onlineOrder }) {
  const typeLabel = MOVEMENT_TYPE_LABELS[type];
  if (onlineOrder) {
    return `${typeLabel} (Shop365 online)`;
  }
  const reasonLabel = ADJUSTMENT_REASON_LABELS[reason];
  return reasonLabel?.startsWith(typeLabel)
    ? reasonLabel
    : [typeLabel, reasonLabel].filter(Boolean).join(': ');
}
