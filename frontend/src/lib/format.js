// A fixed locale keeps receipts, labels and tests identical on every till.
const LOCALE = 'en-PK';
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const moneyFormatter = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  trailingZeroDisplay: 'stripIfInteger',
});
const quantityFormatter = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 3 });

// Base unit, and the larger unit used from 1000 base units up.
const QUANTITY_UNITS = Object.freeze({
  weight: { small: 'g', large: 'kg' },
  volume: { small: 'ml', large: 'L' },
});

const dateFormatters = new Map();

function getDateFormatter(options, timeZone) {
  const key = `${JSON.stringify(options)}|${timeZone ?? ''}`;
  if (!dateFormatters.has(key)) {
    dateFormatters.set(key, new Intl.DateTimeFormat(LOCALE, { ...options, timeZone }));
  }
  return dateFormatters.get(key);
}

function formatDateValue(value, options, timeZone) {
  if (value === null || value === undefined || value === '') return '';

  // A plain YYYY-MM-DD is a calendar day, so it must not shift with the time zone.
  const dateOnly = typeof value === 'string' && DATE_ONLY.test(value);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  return getDateFormatter(options, dateOnly ? 'UTC' : timeZone).format(date);
}

/** Integer paisa to text: 125050 -> "Rs 1,250.50", 125000 -> "Rs 1,250", -40 -> "-Rs 0.40". */
export function formatMoney(paisa, currencyLabel = 'Rs') {
  if (!Number.isFinite(paisa)) return '';

  const sign = paisa < 0 ? '-' : '';
  return `${sign}${currencyLabel} ${moneyFormatter.format(Math.abs(paisa) / 100)}`;
}

/** Integer base units to text: "750 g", "1.25 kg", "500 ml", "1.5 L", "1 pc", "3 pcs". */
export function formatQuantity(base, unitType) {
  if (!Number.isFinite(base)) return '';

  if (unitType === 'piece') {
    return `${quantityFormatter.format(base)} ${Math.abs(base) === 1 ? 'pc' : 'pcs'}`;
  }

  const units = QUANTITY_UNITS[unitType];
  if (!units) return quantityFormatter.format(base);

  return Math.abs(base) >= 1000
    ? `${quantityFormatter.format(base / 1000)} ${units.large}`
    : `${quantityFormatter.format(base)} ${units.small}`;
}

/** ISO string or Date to a day, e.g. "06-Dec-2026". Pass `settings.timezone` for the shop day. */
export function formatDate(value, timeZone) {
  return formatDateValue(value, { dateStyle: 'medium' }, timeZone);
}

/** ISO string or Date to a day and time, e.g. "06-Dec-2026, 2:30 pm". */
export function formatDateTime(value, timeZone) {
  return formatDateValue(value, { dateStyle: 'medium', timeStyle: 'short' }, timeZone);
}
