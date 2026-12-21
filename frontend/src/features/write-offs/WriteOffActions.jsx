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
  useReverseWriteOff,
} from './use-write-offs';

/** Asks for the reason an action needs, then runs `mutation` with it. */
function ReasonDialog({ writeOff, mutation, missingReason, success, onClose, ...dialog }) {
  const [note, setNote] = useState('');
  const [message, setMessage] = useState(null);

  async function handleSubmit() {
    if (!note.trim()) {
      setMessage(missingReason);
      return;
    }
    try {
      await mutation.mutateAsync({ id: writeOff.id, note: note.trim() });
      toast.success(success);
      onClose();
    } catch (error) {
      setMessage(error.message);
    }
  }

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      submitVariant="destructive"
      pending={mutation.isPending}
      error={message}
      onSubmit={handleSubmit}
      {...dialog}
    >
      <FormField label="Reason">
        <Textarea maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
      </FormField>
    </FormDialog>
  );
}

function RejectDialog({ writeOff, onClose }) {
  const reject = useRejectWriteOff();
  return (
    <ReasonDialog
      writeOff={writeOff}
      mutation={reject}
      onClose={onClose}
      title={`Reject ${writeOff.writeOffNumber}?`}
      description={`The stock stays as it is. ${writeOff.createdBy.name} sees the reason.`}
      submitLabel="Reject"
      pendingLabel="Rejecting..."
      missingReason="Give a reason, so the person who asked knows why."
      success={`${writeOff.writeOffNumber} was rejected. The stock did not change.`}
    />
  );
}

/** The owner's button to undo an approved write-off. */
function ReverseWriteOff({ writeOff }) {
  const reverse = useReverseWriteOff();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Undo2 aria-hidden="true" />
        Reverse
      </Button>
      {open && (
        <ReasonDialog
          writeOff={writeOff}
          mutation={reverse}
          onClose={() => setOpen(false)}
          title={`Reverse ${writeOff.writeOffNumber}?`}
          description="The items go back into stock at the cost they left with, and the loss is removed from the reports."
          submitLabel="Reverse and put back"
          pendingLabel="Reversing..."
          missingReason="Say why it is reversed."
          success={`${writeOff.writeOffNumber} is reversed and the stock is back.`}
        />
      )}
    </>
  );
}

/**
 * The buttons for a write-off. While pending: Approve and Reject for a manager (not on their own) or
 * the owner, Cancel for the person who asked. Once approved, only the owner can Reverse it.
 */
export function WriteOffActions({ writeOff }) {
  const { user } = useAuth();
  const approve = useApproveWriteOff();
  const cancel = useCancelWriteOff();
  const [dialog, setDialog] = useState(null);
  const closeDialog = () => setDialog(null);

  if (writeOff.status === 'approved' && user.role === 'super_admin') {
    return <ReverseWriteOff writeOff={writeOff} />;
  }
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
        description="The items are taken out of stock now. Only the owner can undo it."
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
