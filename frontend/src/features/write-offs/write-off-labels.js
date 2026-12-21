/** Same order as the backend `WRITE_OFF_REASONS`. */
export const WRITE_OFF_REASON_LABELS = Object.freeze({
  wastage: 'Dead / wastage',
  damage: 'Damage',
  expiry: 'Expired',
});

/** An approved line whose product had no cost: its loss counts as 0. */
export const isNoCostItem = (item) => item.unitCost === 0;

/** The StatusBadge status of a write-off: a pending one waits for approval. */
export const writeOffBadge = (status) => (status === 'pending' ? 'awaiting_approval' : status);
