import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { loadWithCopy, saveCopy } from '@/features/offline/offline-store';
import { settingsService } from '@/services/settings.service';

export const settingsKey = ['settings'];

// Settings rarely change, and a save here writes the new value straight into the cache.
const SETTINGS_STALE_TIME = 10 * 60 * 1000;

const selectSettings = (data) => data.value;

/** Shop settings: shop details, time zone, receipt footer, discount limit, scale labels. */
export function useSettings() {
  return useQuery({
    queryKey: settingsKey,
    // Offline, the till runs on the last saved settings.
    queryFn: ({ signal }) =>
      loadWithCopy('settings', () => settingsService.get({ signal }).then((data) => data.settings)),
    staleTime: SETTINGS_STALE_TIME,
    networkMode: 'always',
    select: selectSettings,
  });
}

/** Saves a partial change. The response is the full new settings, so it replaces the cache. */
export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes) => settingsService.update(changes).then((data) => data.settings),
    onSuccess: (settings) => queryClient.setQueryData(settingsKey, saveCopy('settings', settings)),
  });
}
