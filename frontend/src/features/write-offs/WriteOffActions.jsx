import { useState } from 'react';
import { Check, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { FormDialog } from '@/components/FormDialog';
import { FormField } from '@/components/form/FormField';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/auth-context';
import {
  canReviewWriteOffs,
  useApproveWriteOff,
  useCancelWriteOff,
  useRejectWriteOff,
} from './use-write-offs';

function RejectDialog({ writeOff, onClose }) {
  const reject = useRejectWriteOff();
  const [note, setNote] = useState('');
  const [message, setMessage] = useState(null);

  async function handleSubmit() {
    if (!note.trim()) {
      setMessage('Give a reason, so the person who asked knows why.');
      return;
    }
    try {
      await reject.mutateAsync({ id: writeOff.id, note: note.trim() });
      toast.success(`${writeOff.writeOffNumber} was rejected. The stock did not change.`);
      onClose();
    } catch (error) {
      setMessage(error.message);
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Reject ${writeOff.writeOffNumber}?`}
      description={`The stock stays as it is. ${writeOff.createdBy.name} sees the reason.`}
      submitLabel="Reject"
      submitVariant="destructive"
      pendingLabel="Rejecting..."
      pending={reject.isPending}
      error={message}
      onSubmit={handleSubmit}
    >
      <FormField label="Reason">
        <Textarea maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
      </FormField>
    </FormDialog>
  );
}

/**
 * The buttons for a pending write-off: Approve and Reject for a manager (not on their own) or
 * the owner, Cancel for the person who asked. Nothing once it is reviewed.
 */
export function WriteOffActions({ writeOff }) {
  const { user } = useAuth();
  const approve = useApproveWriteOff();
  const cancel = useCancelWriteOff();
  const [dialog, setDialog] = useState(null);
  const closeDialog = () => setDialog(null);

  if (writeOff.status !== 'pending') {
    return null;
  }
  const isOwn = writeOff.createdBy.id === user.id;
  const mayReview = canReviewWriteOffs(user) && (!isOwn || user.role === 'super_admin');
  const busy = approve.isPending || cancel.isPending;

  async function run(mutation, success) {
    try {
      await mutation.mutateAsync(writeOff.id);
      toast.success(success);
    } catch (error) {
      toast.error(error.message);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {mayReview && (
        <>
          <Button disabled={busy} onClick={() => setDialog('approve')}>
            <Check aria-hidden="true" />
            Approve
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => setDialog('reject')}>
            <X aria-hidden="true" />
            Reject
          </Button>
        </>
      )}
      {isOwn && (
        <Button variant="ghost" disabled={busy} onClick={() => setDialog('cancel')}>
          <Undo2 aria-hidden="true" />
          Cancel request
        </Button>
      )}
      {!mayReview && isOwn && (
        <p className="text-sm text-muted-foreground">
          Waiting for {user.role === 'manager' ? 'another manager or the owner' : 'a manager or the owner'} to approve.
        </p>
      )}
      <ConfirmDialog
        open={dialog === 'approve'}
        onOpenChange={closeDialog}
        title={`Approve ${writeOff.writeOffNumber}?`}
        description="The items are taken out of stock now. This cannot be undone."
        confirmLabel="Approve and take out"
        onConfirm={() =>
          run(approve, `${writeOff.writeOffNumber} is approved and the stock is taken out.`)
        }
      />
      <ConfirmDialog
        open={dialog === 'cancel'}
        onOpenChange={closeDialog}
        title={`Cancel ${writeOff.writeOffNumber}?`}
        description="Your request is withdrawn. The stock does not change."
        confirmLabel="Cancel request"
        cancelLabel="Keep it"
        onConfirm={() => run(cancel, `${writeOff.writeOffNumber} is cancelled.`)}
      />
      {dialog === 'reject' && <RejectDialog writeOff={writeOff} onClose={closeDialog} />}
    </div>
  );
}
