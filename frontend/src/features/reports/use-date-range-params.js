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

/** First day (`YYYY-MM-01`) of the month `offset` months from the month of `day` (`YYYY-MM-DD`). */
export function monthStart(day, offset = 0) {
  const [year, month] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 10);
}
