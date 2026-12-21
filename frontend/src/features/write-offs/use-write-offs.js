import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-context';
import { MANAGEMENT_ROLES, can } from '@/features/auth/roles';
import { inventoryKeys } from '@/features/inventory/use-inventory';
import { productKeys } from '@/features/products/use-products';
import { reportKeys } from '@/features/reports/use-reports';
import { writeOffService } from '@/services/write-off.service';

export const writeOffKeys = {
  all: ['write-offs'],
  list: (params) => ['write-offs', 'list', params],
  detail: (id) => ['write-offs', 'detail', id],
};

/** One page of write-offs. The previous page stays visible while the next one loads. */
export function useWriteOffs(params) {
  return useQuery({
    queryKey: writeOffKeys.list(params),
    queryFn: ({ signal }) => writeOffService.list(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useWriteOff(id) {
  return useQuery({
    queryKey: writeOffKeys.detail(id),
    queryFn: ({ signal }) => writeOffService.get(id, { signal }).then((data) => data.writeOff),
  });
}

/** Whether `user` may approve or reject write-offs (not their own, unless the owner). */
export const canReviewWriteOffs = (user) =>
  MANAGEMENT_ROLES.includes(user?.role) && can(user, 'stock');

/** How many write-offs this user may approve now (never a manager's own); undefined for others. */
export function usePendingWriteOffCount() {
  const { user } = useAuth();
  const enabled = canReviewWriteOffs(user);
  const query = useQuery({
    queryKey: writeOffKeys.list({ toReview: true, limit: 1 }),
    queryFn: ({ signal }) => writeOffService.list({ toReview: true, limit: 1 }, { signal }),
    enabled,
  });
  return enabled ? query.data?.pagination.total : undefined;
}

/** An approval takes stock out and a reversal puts it back, so stock lists and reports refresh too. */
function useWriteOffMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all(
        [writeOffKeys.all, productKeys.all, inventoryKeys.all, reportKeys.all].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });
}

export function useCreateWriteOff() {
  return useWriteOffMutation(writeOffService.create);
}

export function useApproveWriteOff() {
  return useWriteOffMutation(writeOffService.approve);
}

/** `{ id, note }`; the note is the reason the person who asked sees. */
export function useRejectWriteOff() {
  return useWriteOffMutation(({ id, note }) => writeOffService.reject(id, { note }));
}

/** `{ id, note }`; owner only. */
export function useReverseWriteOff() {
  return useWriteOffMutation(({ id, note }) => writeOffService.reverse(id, { note }));
}

export function useCancelWriteOff() {
  return useWriteOffMutation(writeOffService.cancel);
}
