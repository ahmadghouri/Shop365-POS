import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AttachmentImage } from './AttachmentImage';

/** Thumbnails of a record's `[{ id, contentType }]` photos. A click opens one full size. */
export function PhotoGallery({ attachments = [] }) {
  const [openIndex, setOpenIndex] = useState(null);
  const open = attachments[openIndex] ?? null;

  if (attachments.length === 0) {
    return null;
  }

  return (
    <>
      <ul className="flex flex-wrap gap-2">
        {attachments.map((attachment, index) => (
          <li key={attachment.id}>
            <Button
              type="button"
              variant="outline"
              className="size-16 overflow-hidden p-0"
              aria-label={`Open photo ${index + 1}`}
              onClick={() => setOpenIndex(index)}
            >
              <AttachmentImage
                attachmentId={attachment.id}
                alt={`Photo ${index + 1}`}
                className="size-full object-cover"
              />
            </Button>
          </li>
        ))}
      </ul>
      <Dialog open={open !== null} onOpenChange={(isOpen) => !isOpen && setOpenIndex(null)}>
        <DialogContent className="sm:max-w-3xl" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>Photo {openIndex + 1}</DialogTitle>
          </DialogHeader>
          {open && (
            <AttachmentImage
              attachmentId={open.id}
              alt={`Photo ${openIndex + 1}`}
              className="max-h-[75svh] w-full rounded-md object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
