import { useState } from 'react';
import { createRequestId } from '@/lib/request-id';

const STORAGE_KEY = 'pos-held-bills';
/** Bills one till can keep on hold at a time. */
export const MAX_HELD_BILLS = 20;

const isHeldBill = (bill) =>
  typeof bill?.id === 'string' && Array.isArray(bill.lines) && typeof bill.requestId === 'string';

/** Held bills saved in this browser, so a page reload keeps them. Unreadable data reads as none. */
function readHeldBills() {
  try {
    const bills = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(bills) ? bills.filter(isHeldBill) : [];
  } catch {
    return [];
  }
}

/** A held bill: the cart lines and request id, plus who held it, when, and an optional note. */
export const createHeldBill = ({ lines, requestId }, { note = '', heldBy }) => ({
  id: createRequestId(),
  note: note.trim(),
  heldBy,
  heldAt: new Date().toISOString(),
  lines,
  requestId,
});

/** Bills put on hold at this till (per browser), oldest first. */
export function useHeldBills() {
  const [bills, setBills] = useState(readHeldBills);

  function save(next) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setBills(next);
  }

  return {
    bills,
    isFull: bills.length >= MAX_HELD_BILLS,
    hold: (bill) => save([...bills, bill]),
    /** Takes a bill off hold; `replacement` (the bill on the till) goes on hold in its place. */
    resume: (id, replacement = null) => {
      const rest = bills.filter((bill) => bill.id !== id);
      save(replacement ? [...rest, replacement] : rest);
      return bills.find((bill) => bill.id === id);
    },
    remove: (id) => save(bills.filter((bill) => bill.id !== id)),
  };
}
