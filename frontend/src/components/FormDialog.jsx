import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormAlert } from '@/components/form/FormAlert';
import { SubmitButton } from '@/components/form/SubmitButton';
import { cn } from '@/lib/utils';

/**
 * Controlled dialog with a form, a form-level error and Cancel/Submit buttons.
 * `onSubmit(event)` runs after preventDefault. `error` is a message or an Error.
 * The dialog cannot be closed while `pending`.
 * `onEscapeKeyDown(event)` can call preventDefault to keep it open; `onCloseAutoFocus(event)` can
 * call preventDefault to move the focus somewhere else on close.
 */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  onSubmit,
  submitLabel = 'Save',
  pendingLabel,
  submitVariant,
  pending = false,
  error,
  className,
  onEscapeKeyDown,
  onCloseAutoFocus,
  children,
}) {
  const errorMessage = typeof error === 'string' ? error : error?.message;
  // Without a description, an explicit undefined stops the Radix missing-description warning.
  const descriptionProps = description ? {} : { 'aria-describedby': undefined };

  function handleOpenChange(nextOpen) {
    if (!pending) {
      onOpenChange(nextOpen);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!pending) {
      onSubmit(event);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className={cn('max-h-[calc(100svh-2rem)] overflow-y-auto', className)}
        onEscapeKeyDown={onEscapeKeyDown}
        onCloseAutoFocus={onCloseAutoFocus}
        {...descriptionProps}
      >
        <form className="grid min-w-0 gap-4" onSubmit={handleSubmit} noValidate>
          {/* Side padding keeps a long title clear of the close button. */}
          <DialogHeader className="px-6 sm:pl-0">
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <FormAlert message={errorMessage} />
          {children}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <SubmitButton
              pending={pending}
              pendingLabel={pendingLabel}
              variant={submitVariant}
              className="sm:w-auto"
            >
              {submitLabel}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
