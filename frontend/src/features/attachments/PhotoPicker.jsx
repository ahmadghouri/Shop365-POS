import { useId, useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { FormAlert } from '@/components/form/FormAlert';
import { AttachmentImage } from './AttachmentImage';
import { useUploadAttachment } from './use-attachments';

export const MAX_PHOTOS = 5;

/**
 * Choose or take up to 5 photos (receipt, bank slip). Each one is resized in the browser and
 * uploaded at once. `value` is the list of uploaded `{ id, contentType }` refs.
 */
export function PhotoPicker({ value, onChange, disabled = false }) {
  const inputId = useId();
  const inputRef = useRef(null);
  const upload = useUploadAttachment();
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState(null);
  const remaining = MAX_PHOTOS - value.length;
  const busy = disabled || uploading > 0;

  async function handleFileChange(event) {
    const files = [...event.target.files];
    // Reset so choosing the same file again still triggers a change.
    event.target.value = '';
    if (files.length === 0) return;

    const chosen = files.slice(0, remaining);
    setUploading(chosen.length);
    const results = await Promise.allSettled(chosen.map((file) => upload.mutateAsync(file)));
    setUploading(0);

    const failed = results.find((result) => result.status === 'rejected');
    const tooMany = files.length > remaining ? `You can add up to ${MAX_PHOTOS} photos.` : null;
    setError(failed?.reason.message ?? tooMany);
    const added = results.filter((result) => result.status === 'fulfilled');
    if (added.length > 0) {
      onChange([...value, ...added.map((result) => result.value)]);
    }
  }

  return (
    <div className="grid gap-2">
      <Label htmlFor={inputId}>Photos (receipt, bank slip)</Label>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        tabIndex={-1}
        disabled={busy || remaining === 0}
        onChange={handleFileChange}
      />
      <ul className="flex flex-wrap gap-2">
        {value.map((photo, index) => (
          <li key={photo.id} className="relative">
            <AttachmentImage
              attachmentId={photo.id}
              alt={`Photo ${index + 1}`}
              className="size-20 rounded-md border object-cover"
            />
            <Button
              type="button"
              variant="secondary"
              size="icon"
              className="absolute top-1 right-1 size-6 rounded-full"
              aria-label={`Remove photo ${index + 1}`}
              disabled={busy}
              onClick={() => onChange(value.filter((item) => item.id !== photo.id))}
            >
              <X aria-hidden="true" />
            </Button>
          </li>
        ))}
        {Array.from({ length: uploading }, (_, index) => (
          <li
            key={`uploading-${index}`}
            className="flex size-20 items-center justify-center rounded-md border bg-muted"
          >
            <Spinner label="Uploading photo" />
          </li>
        ))}
        {remaining > 0 && uploading === 0 && (
          <li>
            <Button
              type="button"
              variant="outline"
              className="size-20 flex-col gap-1 text-xs"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
            >
              <ImagePlus className="size-5" aria-hidden="true" />
              Add photo
            </Button>
          </li>
        )}
      </ul>
      <p className="text-sm text-muted-foreground">Up to {MAX_PHOTOS} photos.</p>
      <FormAlert message={error} />
    </div>
  );
}
