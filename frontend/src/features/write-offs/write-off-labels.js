/** Same order as the backend `WRITE_OFF_REASONS`. */
export const WRITE_OFF_REASON_LABELS = Object.freeze({
  wastage: 'Dead / wastage',
  damage: 'Damage',
  expiry: 'Expired',
});

/** The StatusBadge status of a write-off: a pending one waits for approval. */
export const writeOffBadge = (status) => (status === 'pending' ? 'awaiting_approval' : status);
