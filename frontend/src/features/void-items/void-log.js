import { useAuth } from '@/features/auth/auth-context';
import { isNetworkError } from '@/lib/api-client';
import { idb } from '@/lib/idb';
import { createRequestId } from '@/lib/request-id';
import { voidItemService } from '@/services/void-item.service';

/** Voids wait here (every user's) until the server has them, so an offline till loses none. */
const STORE_KEY = 'voidItems';
const BATCH_SIZE = 200;
// Sending is best effort: what is not sent now goes with the next void or sync.
const ignore = () => {};

let running = null;

/** One void of a priced cart `line`: all of it, or `part` of its count or quantity. */
function toVoid(kind, line, billRequestId, part = null) {
  const whole = line.unitId ? line.count : line.quantity;
  const taken = part ?? whole;
  return {
    clientId: createRequestId(),
    kind,
    billRequestId,
    productId: line.productId,
    unitId: line.unitId ?? null,
    quantity: line.unitId ? line.unit.quantity * taken : taken,
    count: line.unitId ? taken : null,
    amount: Math.round((line.lineTotal * taken) / whole),
    voidedAt: new Date().toISOString(),
  };
}

/**
 * The voids of priced cart lines taken off a bill: all of each line, or for `reduced` the part
 * between each line's count or quantity and `to`. Lines no longer in the catalog are skipped.
 */
export function buildVoids(kind, lines, billRequestId, to = null) {
  return lines
    .filter((line) => line.available)
    .flatMap((line) => {
      if (kind !== 'reduced') {
        return [toVoid(kind, line, billRequestId)];
      }
      const part = (line.unitId ? line.count : line.quantity) - to;
      return part > 0 ? [toVoid(kind, line, billRequestId, part)] : [];
    });
}

async function sendPending(userId) {
  const saved = (await idb.get('keyval', STORE_KEY)) ?? [];
  const own = saved.filter((entry) => entry.userId === userId).map((entry) => entry.item);
  for (let start = 0; start < own.length; start += BATCH_SIZE) {
    const batch = own.slice(start, start + BATCH_SIZE);
    try {
      await voidItemService.record(batch);
    } catch (error) {
      if (isNetworkError(error) || error.status === 401) {
        return;
      }
      // Refused (for example a bad item): dropped, so it cannot block the voids after it.
    }
    const done = new Set(batch.map((item) => item.clientId));
    await idb.update('keyval', STORE_KEY, (current = []) =>
      current.filter((entry) => !done.has(entry.item.clientId)),
    );
  }
}

/**
 * Sends the saved voids of `userId` (the server records whoever sends them). Waits for a send
 * already running, so a void saved meanwhile goes in this one.
 */
export async function sendVoids(userId) {
  while (running) {
    await running.catch(ignore);
  }
  running = sendPending(userId).finally(() => {
    running = null;
  });
  return running;
}

/** Saves voids on this till, then sends them; offline they wait for the next sync. */
export async function saveVoids(userId, items) {
  if (items.length === 0) {
    return;
  }
  await idb.update('keyval', STORE_KEY, (current = []) => [
    ...current,
    ...items.map((item) => ({ userId, item })),
  ]);
  await sendVoids(userId);
}

/** `record(kind, pricedLines, billRequestId, to)`: logs items taken off a bill, never throws. */
export function useVoidLog() {
  const { user } = useAuth();
  return {
    record: (kind, lines, billRequestId, to = null) => {
      saveVoids(user.id, buildVoids(kind, lines, billRequestId, to)).catch(ignore);
    },
  };
}
