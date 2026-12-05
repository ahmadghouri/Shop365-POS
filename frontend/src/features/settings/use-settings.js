import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { settingsService } from '@/services/settings.service';

const settingsKey = ['settings'];

// Settings rarely change, and a save here writes the new value straight into the cache.
const SETTINGS_STALE_TIME = 10 * 60 * 1000;

/** Shop settings: name, contact details, currency label, time zone, receipt footer, discount limit. */
export function useSettings() {
  return useQuery({
    queryKey: settingsKey,
    queryFn: ({ signal }) => settingsService.get({ signal }).then((data) => data.settings),
    staleTime: SETTINGS_STALE_TIME,
  });
}

/** Saves a partial change. The response is the full new settings, so it replaces the cache. */
export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes) => settingsService.update(changes).then((data) => data.settings),
    onSuccess: (settings) => queryClient.setQueryData(settingsKey, settings),
  });
}
