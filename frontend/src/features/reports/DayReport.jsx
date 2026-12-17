import { useEffect, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { toast } from 'sonner';
import { PrintArea } from '@/components/PrintArea';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { PAYMENT_METHOD_LABELS } from '@/features/sales/payment-methods';
import { VOID_KIND_LABELS, voidQuantityText } from '@/features/void-items/void-labels';
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';
import { reportService } from '@/services/report.service';
import { saleService } from '@/services/sale.service';
import { voidItemService } from '@/services/void-item.service';

// Sales and voids are loaded 100 at a time; 50 pages (5,000 rows) is far more than a shop's day.
const PAGE_SIZE = 100;
const MAX_PAGES = 50;

function Row({ label, value, bold = false }) {
  return (
    <div className={`flex justify-between gap-2${bold ? ' font-bold' : ''}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section className="grid gap-0.5 border-t border-dashed pt-1">
      <p className="font-bold">{title}</p>
      <dl className="grid gap-0.5">{children}</dl>
    </section>
  );
}

/** Every row of a newest-first list for `range`, oldest first, and the first page's data. */
async function loadAll(list, field, range) {
  const rows = [];
  let first = null;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const data = await list({ ...range, page, limit: PAGE_SIZE });
    first ??= data;
    rows.push(...data[field]);
    if (page >= data.pagination.totalPages) {
      break;
    }
  }
  return { rows: rows.reverse(), first };
}

const STATUS_TEXT = { voided: 'VOID', return: 'RETURN' };

/**
 * 80 mm day report (72 mm printable), like the till receipt: the sales summary, payments, each
 * cashier's sales, every bill of the chosen days and the items taken off bills (voids).
 */
export function DayReport({
  range,
  report,
  sales,
  voidItems,
  voids,
  settings,
  printedBy,
  printedAt,
}) {
  const money = (paisa) => formatMoney(paisa, settings?.currencyLabel);
  const oneDay = range.dateFrom === range.dateTo;
  const days = oneDay
    ? formatDate(range.dateTo)
    : `${formatDate(range.dateFrom)} to ${formatDate(range.dateTo)}`;
  // On a one-day slip each bill shows only its time.
  const when = (date) => {
    const text = formatDateTime(date, settings?.timezone);
    return oneDay ? text.split(', ').at(-1) : text;
  };
  const { summary, byPaymentMethod, byCashier } = report;
  const voidCount = voids.reduce((sum, row) => sum + row.count, 0);
  const voidAmount = voids.reduce((sum, row) => sum + row.amount, 0);

  return (
    <div className="mx-auto grid w-[72mm] gap-2 font-mono text-xs text-black">
      <div className="text-center">
        <p className="text-sm font-bold">{settings?.shopName}</p>
        {settings?.address && <p>{settings.address}</p>}
        <p className="font-bold">DAILY SALES REPORT</p>
        <p>{days}</p>
      </div>

      <Section title="Sales">
        <Row label="Bills" value={summary.saleCount} />
        <Row label="Gross sales" value={money(summary.grossSales)} />
        <Row label="Discounts" value={money(summary.discounts)} />
        <Row label="Net sales" value={money(summary.netSales)} />
        <Row label="Refunds" value={money(summary.refunds)} />
        <Row label="After refunds" value={money(summary.netSales - summary.refunds)} bold />
        <Row label="Average bill" value={money(summary.averageBasket)} />
      </Section>

      <Section title="Payments (less refunds)">
        {byPaymentMethod.map((row) => (
          <Row key={row.method} label={PAYMENT_METHOD_LABELS[row.method]} value={money(row.net)} />
        ))}
        <p>Khata is left out.</p>
      </Section>

      {byCashier.length > 0 && (
        <Section title="Sales by cashier">
          {byCashier.map((row) => (
            <Row
              key={row.cashier.id}
              label={`${row.cashier.name} (${row.saleCount})`}
              value={money(row.netSales)}
            />
          ))}
        </Section>
      )}

      <Section title={`All bills (${sales.length})`}>
        {sales.length === 0 && <p>No bills.</p>}
        {sales.map((sale) => (
          <div key={sale.id} className="grid">
            <Row
              label={`${sale.invoiceNo}${STATUS_TEXT[sale.status] ? ` ${STATUS_TEXT[sale.status]}` : ''}`}
              value={sale.status === 'return' ? `-${money(sale.total)}` : money(sale.total)}
            />
            <p className="text-[10px]">
              {when(sale.createdAt)} · {sale.cashier.name} · {PAYMENT_METHOD_LABELS[sale.paymentMethod]}
            </p>
          </div>
        ))}
        <p>VOID bills are not counted in the totals above.</p>
      </Section>

      <Section title={`Void items (${voidItems.length}), taken off bills`}>
        {voidItems.length === 0 && <p>No void items.</p>}
        {voidItems.map((item) => (
          <div key={item.id} className="grid">
            <Row label={item.productName} value={money(item.amount)} />
            <p className="text-[10px]">
              {when(item.voidedAt)} · {item.cashier.name} · {voidQuantityText(item)} ·{' '}
              {VOID_KIND_LABELS[item.kind]}
              {item.invoiceNo ? ` · sold as ${item.invoiceNo}` : ' · not sold'}
            </p>
          </div>
        ))}
        <Row label={`Total void (${voidCount} items)`} value={money(voidAmount)} bold />
        {voids.map((row) => (
          <Row
            key={row.cashier.id}
            label={`${row.cashier.name} (${row.count})`}
            value={money(row.amount)}
          />
        ))}
      </Section>

      <div className="border-t border-dashed pt-1 text-center">
        <p>Printed {formatDateTime(printedAt, settings?.timezone)}</p>
        <p>By {printedBy}</p>
      </div>
    </div>
  );
}

/** Puts the day report in the print area and opens the print dialog once. */
function PrintDayReport(props) {
  // StrictMode runs effects twice in development; the ref keeps it to one print dialog.
  const printed = useRef(false);

  useEffect(() => {
    if (!printed.current) {
      printed.current = true;
      window.print();
    }
  }, []);

  return (
    <PrintArea>
      <DayReport {...props} />
    </PrintArea>
  );
}

/**
 * "Print day report" for management at the end of the day: the sales summary, every bill and
 * every void item of `range`, loaded fresh when pressed.
 */
export function PrintDayReportButton({ range, settings, printedBy }) {
  const [loading, setLoading] = useState(false);
  // The loaded report and a key; a new key prints again.
  const [printing, setPrinting] = useState(null);

  async function handlePrint() {
    setLoading(true);
    try {
      const [report, voidList, saleList] = await Promise.all([
        reportService.salesSummary(range),
        loadAll(voidItemService.list, 'voidItems', range),
        loadAll(saleService.list, 'sales', range),
      ]);
      setPrinting({
        report,
        sales: saleList.rows,
        voidItems: voidList.rows,
        voids: voidList.first.byCashier,
        printedAt: new Date(),
        key: Date.now(),
      });
    } catch (error) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" disabled={loading} onClick={handlePrint}>
        {loading ? <Spinner label="Loading" /> : <Printer aria-hidden="true" />}
        Print day report
      </Button>
      {printing && (
        <PrintDayReport
          key={printing.key}
          range={range}
          report={printing.report}
          sales={printing.sales}
          voidItems={printing.voidItems}
          voids={printing.voids}
          settings={settings}
          printedBy={printedBy}
          printedAt={printing.printedAt}
        />
      )}
    </>
  );
}
