// A fixed locale keeps receipts, labels and tests identical on every till.
const LOCALE = 'en-PK';
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const moneyFormatter = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  trailingZeroDisplay: 'stripIfInteger',
});
// A unit cost can carry decimals of a paisa: up to 4 decimals of a rupee.
const costFormatter = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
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

/**
 * Paisa to text: 125050 -> "Rs 1,250.50", 125000 -> "Rs 1,250", -40 -> "-Rs 0.40".
 * A unit cost with decimals of a paisa keeps them: 4444.3 -> "Rs 44.443".
 */
export function formatMoney(paisa, currencyLabel = 'Rs') {
  if (!Number.isFinite(paisa)) return '';

  const sign = paisa < 0 ? '-' : '';
  const formatter = Number.isInteger(paisa) ? moneyFormatter : costFormatter;
  return `${sign}${currencyLabel} ${formatter.format(Math.abs(paisa) / 100)}`;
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

/**
 * Stock in the product's largest unit (`{ unitType, units: [{ label, quantity }] }`):
 * 83 with "Box of 8" -> "10 × Box of 8 + 3 pcs (83 pcs)". Below one unit, just the quantity.
 */
export function formatStockInUnits(quantity, { unitType, units = [] }) {
  const total = formatQuantity(quantity, unitType);
  const unit = units
    .filter((candidate) => candidate.quantity > 1)
    .reduce((largest, candidate) => (candidate.quantity > (largest?.quantity ?? 0) ? candidate : largest), null);
  if (!unit || !(quantity >= unit.quantity)) return total;

  const count = Math.floor(quantity / unit.quantity);
  const rest = quantity - count * unit.quantity;
  const restText = rest > 0 ? ` + ${formatQuantity(rest, unitType)}` : '';
  return `${count} × ${unit.label}${restText} (${total})`;
}

/** ISO string or Date to a day, e.g. "06-Dec-2026". Pass `settings.timezone` for the shop day. */
export function formatDate(value, timeZone) {
  return formatDateValue(value, { dateStyle: 'medium' }, timeZone);
}

/** ISO string or Date to a day and time, e.g. "06-Dec-2026, 2:30 pm". */
export function formatDateTime(value, timeZone) {
  return formatDateValue(value, { dateStyle: 'medium', timeStyle: 'short' }, timeZone);
}

/** `YYYY-MM` to a month, "Mar 2026", or just "Mar" without the year. */
export function formatMonth(month, { withYear = true } = {}) {
  return formatDateValue(`${month}-01`, withYear ? { month: 'short', year: 'numeric' } : { month: 'short' });
}
