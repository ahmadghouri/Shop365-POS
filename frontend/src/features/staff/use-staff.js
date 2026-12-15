import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { staffService } from '@/services/staff.service';

const staffKeys = {
  all: ['staff'],
  stats: ['staff', 'stats'],
  list: (params) => ['staff', 'list', params],
};

/** Counters for the staff page: totals, active staff, staff per role, and sessions. */
export function useStaffStats() {
  return useQuery({
    queryKey: staffKeys.stats,
    queryFn: ({ signal }) => staffService.getStats({ signal }).then((data) => data.stats),
  });
}

/** One page of staff. The previous page stays visible while the next one loads. */
export function useStaffList(params) {
  return useQuery({
    queryKey: staffKeys.list(params),
    queryFn: ({ signal }) => staffService.list(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

/** Any staff change can move both the list and the counters, so both refetch. */
function useStaffMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: staffKeys.all }),
  });
}

export function useCreateStaff() {
  return useStaffMutation(staffService.create);
}

export function useUpdateStaff() {
  return useStaffMutation(({ userId, ...changes }) => staffService.update(userId, changes));
}

export function useSetStaffPassword() {
  return useStaffMutation(({ userId, password }) => staffService.setPassword(userId, password));
}

export function useChangeStaffRole() {
  return useStaffMutation(({ userId, role }) => staffService.updateRole(userId, role));
}

export function useUpdateStaffPermissions() {
  return useStaffMutation(({ userId, permissions }) =>
    staffService.updatePermissions(userId, permissions),
  );
}

export function useRevokeStaffSessions() {
  return useStaffMutation(staffService.revokeSessions);
}
