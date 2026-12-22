import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-context';
import { can, MANAGEMENT_ROLES } from '@/features/auth/roles';
import { onlineOrderService } from '@/services/online-order.service';
import { env } from '@/config/env';

// The POS pulls Shop365 every 30 s; the page asks the POS a little more often.
export const ONLINE_ORDERS_REFRESH_MS = 15_000;

export const onlineOrderKeys = {
  all: ['online-orders'],
  list: (params) => ['online-orders', 'list', params],
  riders: ['online-orders', 'riders'],
};

/** Whether `user` sees online orders: the store is switched on and they have the permission. */
export const canHandleOnlineOrders = (user) =>
  env.onlineStoreEnabled && MANAGEMENT_ROLES.includes(user?.role) && can(user, 'onlineOrders');

export function useOnlineOrders(params) {
  return useQuery({
    queryKey: onlineOrderKeys.list(params),
    queryFn: ({ signal }) => onlineOrderService.list(params, { signal }),
    refetchInterval: ONLINE_ORDERS_REFRESH_MS,
  });
}

/** New (not yet accepted) online orders, for the sidebar badge. */
export function useNewOnlineOrderCount() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: onlineOrderKeys.list({ view: 'open', page: 1, limit: 1 }),
    queryFn: ({ signal }) => onlineOrderService.list({ view: 'open', limit: 1 }, { signal }),
    refetchInterval: ONLINE_ORDERS_REFRESH_MS,
    enabled: canHandleOnlineOrders(user),
  });
  return query.data?.newCount || undefined;
}

export function useChangeOnlineOrderStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: onlineOrderService.changeStatus,
    onSettled: () => queryClient.invalidateQueries({ queryKey: onlineOrderKeys.all }),
  });
}

/** The shop's Shop365 riders, read fresh each time the picker opens. */
export function useOnlineRiders({ enabled }) {
  return useQuery({
    queryKey: onlineOrderKeys.riders,
    queryFn: ({ signal }) => onlineOrderService.riders({ signal }),
    enabled,
    refetchOnMount: 'always',
  });
}

export function useAssignOnlineRider() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: onlineOrderService.assignRider,
    onSettled: () => queryClient.invalidateQueries({ queryKey: onlineOrderKeys.all }),
  });
}

export function useSendToShop365Riders() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: onlineOrderService.sendToPlatform,
    onSettled: () => queryClient.invalidateQueries({ queryKey: onlineOrderKeys.all }),
  });
}

export function useSyncOnlineOrders() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: onlineOrderService.sync,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: onlineOrderKeys.all }),
  });
}
