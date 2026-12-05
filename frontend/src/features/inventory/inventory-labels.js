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
