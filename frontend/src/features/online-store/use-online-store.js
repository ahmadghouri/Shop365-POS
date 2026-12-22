import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { onlineStoreService } from '@/services/online-store.service';

export const onlineStoreKey = ['online-store'];

const selectConnection = (data) => data.connection;

/** The Shop365 connection: address, saved key hint, business and the last check. */
export function useOnlineStore() {
  return useQuery({
    queryKey: onlineStoreKey,
    queryFn: ({ signal }) => onlineStoreService.get({ signal }),
    select: selectConnection,
  });
}

/** Each change answers with the whole connection, so it replaces the cache. */
function useConnectionMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (data) => queryClient.setQueryData(onlineStoreKey, data),
  });
}

export const useSaveOnlineStore = () => useConnectionMutation(onlineStoreService.save);

export const useCheckOnlineStore = () => useConnectionMutation(onlineStoreService.check);

export const useDisconnectOnlineStore = () => useConnectionMutation(onlineStoreService.disconnect);

export const useSaveOnlineMoneyAccounts = () =>
  useConnectionMutation(onlineStoreService.saveMoneyAccounts);
