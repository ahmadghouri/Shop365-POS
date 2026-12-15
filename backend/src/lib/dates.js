const DAY_MS = 24 * 60 * 60 * 1000;

function createFormatter(timeZone) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
}

/** Local wall-clock time at `timestamp`, as a UTC timestamp (whole seconds). */
function wallTimeAt(formatter, timestamp) {
  const parts = Object.fromEntries(
    formatter.formatToParts(timestamp).map(({ type, value }) => [type, Number(value)]),
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

/** How far the time zone is ahead of UTC at `timestamp`, in ms. */
function offsetAt(formatter, timestamp) {
  return wallTimeAt(formatter, timestamp) - Math.floor(timestamp / 1000) * 1000;
}

/** First instant of the local day whose midnight wall time is `dayStart`. Handles DST changes. */
function startOfZonedDay(formatter, dayStart) {
  const offset = offsetAt(formatter, dayStart - offsetAt(formatter, dayStart));
  const candidate = dayStart - offset;
  const candidateOffset = offsetAt(formatter, candidate);
  if (candidateOffset === offset) {
    return candidate;
  }
  // Midnight falls in a DST gap, so the day starts when the clocks jump.
  return dayStart - Math.min(offset, candidateOffset);
}

/** `YYYY-MM-DD` as a UTC midnight timestamp. */
function parseDay(day) {
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year, month - 1, date);
}

/** Today's date in the formatter's time zone, as a UTC midnight timestamp. */
function today(formatter) {
  const now = wallTimeAt(formatter, Date.now());
  return now - (now % DAY_MS);
}

/**
 * Instants covering whole local days `dateFrom`..`dateTo` (`YYYY-MM-DD`) in `timeZone`.
 * `dateTo` defaults to today there and `dateFrom` to `dateTo`; `end` is exclusive.
 */
function zonedDayRange({ dateFrom, dateTo, timeZone }) {
  const formatter = createFormatter(timeZone);
  const lastDay = dateTo ? parseDay(dateTo) : today(formatter);
  const firstDay = dateFrom ? parseDay(dateFrom) : lastDay;

  return {
    start: new Date(startOfZonedDay(formatter, firstDay)),
    end: new Date(startOfZonedDay(formatter, lastDay + DAY_MS)),
  };
}

/** Today in `timeZone` as `YYYY-MM-DD`. */
function zonedToday(timeZone) {
  return new Date(today(createFormatter(timeZone))).toISOString().slice(0, 10);
}

module.exports = { zonedDayRange, zonedToday };
