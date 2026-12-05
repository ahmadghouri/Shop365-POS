import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authService } from '@/services/auth.service';

const sessionKeys = { list: ['auth', 'sessions'] };

/** Loads the signed-in user's active sessions and exposes a revoke action. */
export function useSessions() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: sessionKeys.list,
    queryFn: ({ signal }) => authService.listSessions({ signal }).then((data) => data.sessions),
  });
  const revokeMutation = useMutation({
    mutationFn: authService.revokeSession,
    // A 204 means the session is gone, so drop it without refetching the list.
    onSuccess: (_, sessionId) =>
      queryClient.setQueryData(sessionKeys.list, (sessions) =>
        sessions?.filter((session) => session.id !== sessionId),
      ),
  });

  return {
    sessions: query.data ?? [],
    status: query.isPending || (query.isError && query.isFetching) ? 'loading' : query.status,
    error: query.error?.message ?? null,
    reload: () => query.refetch(),
    revoke: revokeMutation.mutateAsync,
  };
}
