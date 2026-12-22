import { formatDate, formatDateTime } from '@/lib/format';

/** `strong`: a total, with a line above it. */
export function Row({ label, value, strong = false }) {
  return (
    <div
      className={`flex justify-between gap-2${strong ? ' border-t border-black font-bold' : ''}`}
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

export function Rows({ title, children }) {
  return (
    <section className="grid gap-0.5">
      {title && <p className="border-y border-black text-center font-bold">{title}</p>}
      <dl className="grid gap-0.5 px-1">{children}</dl>
    </section>
  );
}

/** 80 mm management slip (72 mm printable): the shop, `title`, the chosen days and who printed it. */
export function ReportSlip({ title, range, settings, printedBy, printedAt, children }) {
  return (
    <div className="mx-auto grid w-[72mm] gap-2 font-sans text-[11px] leading-tight text-black">
      <div className="text-center">
        <p className="border-b-4 border-double border-black text-base font-bold uppercase">
          {settings?.shopName}
        </p>
        {settings?.address && <p>{settings.address}</p>}
        {settings?.phone && <p>PH: {settings.phone}</p>}
        <p className="pt-1 text-base font-bold">{title}</p>
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-2">
        <dt className="font-bold">FROM:</dt>
        <dd>{formatDate(range.dateFrom)}</dd>
        <dt className="font-bold">TO:</dt>
        <dd>{formatDate(range.dateTo)}</dd>
        <dt className="font-bold">Cashier:</dt>
        <dd>All cashiers</dd>
        <dt className="font-bold">Printed by:</dt>
        <dd>{printedBy}</dd>
        <dt className="font-bold">Printed at:</dt>
        <dd>{formatDateTime(printedAt, settings?.timezone)}</dd>
      </dl>

      {children}
      <div className="border-t border-black" />
    </div>
  );
}
