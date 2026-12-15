import { useState } from 'react';
import { CloudUpload, RotateCcw, Trash2, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { StatusBadge } from '@/components/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/features/auth/auth-context';
import { MANAGEMENT_ROLES } from '@/features/auth/roles';
import { useCatalogSavedAt } from '@/features/pos/use-pos';
import { useSettings } from '@/features/settings/use-settings';
import { useOnline } from '@/hooks/use-online';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useOfflineQueue } from './use-offline-queue';

const billTitle = (item) => (item.kind === 'sale' ? item.body.offlineNo : 'Refund');

/** Till header: the Offline badge with the age of the prices, and the bills waiting to sync. */
export function TillOfflineStatus() {
  const { user } = useAuth();
  const online = useOnline();
  const savedAt = useCatalogSavedAt();
  const { data: settings } = useSettings();
  const queue = useOfflineQueue();
  const [open, setOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const canRemove = MANAGEMENT_ROLES.includes(user.role);
  const timeZone = settings?.timezone;

  async function run(action) {
    setSyncing(true);
    try {
      await action();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSyncing(false);
    }
  }

  return (
    <>
      {!online && (
        <Badge variant="destructive">
          <WifiOff aria-hidden="true" />
          Offline
          {savedAt && (
            <span className="hidden md:inline">· prices from {formatDateTime(savedAt, timeZone)}</span>
          )}
        </Badge>
      )}
      {queue.items.length > 0 && (
        <Button variant="outline" onClick={() => setOpen(true)}>
          <CloudUpload aria-hidden="true" />
          {queue.items.length} to sync
        </Button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Offline bills</DialogTitle>
            <DialogDescription>
              Sales and refunds made without the internet. They sync by themselves when the internet
              is back.
            </DialogDescription>
          </DialogHeader>
          {queue.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Everything is synced.</p>
          ) : (
            <ul className="grid gap-2" aria-label="Offline bills">
              {queue.items.map((item) => {
                const title = billTitle(item);
                const isOwn = item.user.id === user.id;
                return (
                  <li
                    key={item.id}
                    aria-label={title}
                    className="flex flex-wrap items-center gap-3 rounded-md border p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{title}</p>
                      <p className="text-sm text-muted-foreground">
                        {formatDateTime(item.createdAt, timeZone)} · {item.user.name}
                      </p>
                      {!isOwn && (
                        <p className="text-sm text-muted-foreground">
                          Syncs when {item.user.name} signs in.
                        </p>
                      )}
                      {item.error && <p className="text-sm text-destructive">{item.error}</p>}
                    </div>
                    <span className="font-semibold tabular-nums">
                      {formatMoney(item.body.expectedTotal, settings?.currencyLabel)}
                    </span>
                    <StatusBadge status={item.status} />
                    {item.status === 'failed' && isOwn && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={syncing}
                        onClick={() => run(() => queue.retry(item))}
                      >
                        <RotateCcw aria-hidden="true" />
                        Retry
                      </Button>
                    )}
                    {item.status === 'failed' && canRemove && (
                      <ConfirmDialog
                        title={`Remove ${title}?`}
                        description="It was never recorded on the server. Removing it loses this bill for good: its money and stock change will be missing from the shop's records."
                        confirmLabel="Remove bill"
                        destructive
                        onConfirm={() => queue.remove(item.id)}
                      >
                        <Button variant="ghost" size="icon" aria-label={`Remove ${title}`}>
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </ConfirmDialog>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <DialogFooter>
            <Button
              disabled={syncing || queue.items.length === 0}
              onClick={() => run(queue.syncNow)}
            >
              {syncing ? <Spinner label="Syncing" /> : <CloudUpload aria-hidden="true" />}
              Sync now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
