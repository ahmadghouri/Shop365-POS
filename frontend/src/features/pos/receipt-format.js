const totalFormat = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
export const lineFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
/** Paisa without the currency, as the slip's columns are narrow: `1,800.00`, or `1,800` on a line. */
export const total = (paisa) => totalFormat.format(paisa / 100);
export const lineAmount = (paisa) => lineFormat.format(paisa / 100);

/** `19/12/2026 21:47:02` in the shop's time zone. */
export const slipTime = (date, timeZone) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'short', timeStyle: 'medium', timeZone })
    .format(new Date(date))
    .replace(',', '');

/** 80 mm paper, 72 mm printable. Printed text is forced black, also in dark mode. */
export const SLIP = 'mx-auto grid w-[72mm] gap-1 font-sans text-xs leading-snug print:text-black';

export const STRONG_TOTAL = 'border-y border-current py-0.5 text-base leading-tight font-bold';
export const NUMBER = 'py-1 pl-1 text-right align-top whitespace-nowrap tabular-nums';
