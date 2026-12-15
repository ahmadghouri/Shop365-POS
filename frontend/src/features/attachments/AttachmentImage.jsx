import { useEffect, useRef } from 'react';
import { ImageOff } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { useAttachmentBlob } from './use-attachments';

/** A stored photo shown from an object URL, revoked when it unmounts. */
export function AttachmentImage({ attachmentId, alt, className }) {
  const { data: blob, isError } = useAttachmentBlob(attachmentId);
  const imageRef = useRef(null);

  useEffect(() => {
    if (!blob) return undefined;
    const url = URL.createObjectURL(blob);
    imageRef.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [blob]);

  if (blob) {
    return <img ref={imageRef} alt={alt} className={className} />;
  }
  if (isError) {
    return (
      <span
        role="img"
        aria-label={`${alt} could not be loaded`}
        className={cn('flex items-center justify-center bg-muted text-muted-foreground', className)}
      >
        <ImageOff className="size-5" aria-hidden="true" />
      </span>
    );
  }
  return <Skeleton className={className} />;
}
