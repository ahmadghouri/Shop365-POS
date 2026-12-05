import { useSettings } from '@/features/settings/use-settings';
import { useListParams } from '@/hooks/use-list-params';

/** Today as `YYYY-MM-DD` in the shop time zone (the browser's until settings load). */
export function todayIn(timeZone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** `useListParams` with a `dateFrom`/`dateTo` range that defaults to today. */
export function useDateRangeParams(defaults = {}) {
  const { data: settings } = useSettings();
  const today = todayIn(settings?.timezone);
  return useListParams({ dateFrom: today, dateTo: today, ...defaults });
}
