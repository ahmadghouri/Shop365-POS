import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { resizeImage } from '@/lib/image';
import { attachmentService } from '@/services/attachment.service';

export const attachmentKeys = {
  file: (attachmentId) => ['attachments', 'file', attachmentId],
};

/** A stored photo as a Blob. Photos never change, so it is loaded once. */
export function useAttachmentBlob(attachmentId) {
  return useQuery({
    queryKey: attachmentKeys.file(attachmentId),
    queryFn: ({ signal }) => attachmentService.fetchBlob(attachmentId, { signal }),
    staleTime: Infinity,
  });
}

/**
 * Resizes a chosen file and uploads it. Resolves to the `{ id, contentType }` ref; the resized
 * bytes go into the cache so its thumbnail needs no download.
 */
export function useUploadAttachment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (file) => {
      const image = await resizeImage(file);
      const { attachment } = await attachmentService.upload(image);
      queryClient.setQueryData(attachmentKeys.file(attachment.id), image);
      return { id: attachment.id, contentType: attachment.contentType };
    },
  });
}
