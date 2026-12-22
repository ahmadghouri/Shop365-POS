import { useState } from 'react';
import { Printer } from 'lucide-react';
import { toast } from 'sonner';
import { PrintOnce } from '@/components/PrintOnce';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { PAYMENT_METHOD_LABELS } from '@/features/sales/payment-methods';
import { reportService } from '@/services/report.service';
import { ReportSlip, Row, Rows } from './slip-parts';

const AMOUNT_FORMAT = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
/** Paisa as `92,383.00`; the slip leaves out the currency to fit its columns. */
const amount = (paisa) => AMOUNT_FORMAT.format(paisa / 100);
/** Money that goes out, in brackets. */
const minus = (paisa) => (paisa === 0 ? amount(0) : `(${amount(paisa)})`);

const NUMBER = 'text-right tabular-nums';

function DepartmentCells({ label, row, format, strong = false }) {
  return (
    <tr className={strong ? 'border-y border-black font-bold' : ''}>
      <td className="pr-1 break-words">{label}</td>
      <td className={NUMBER}>{format(row.gross)}</td>
      <td className={NUMBER}>{amount(row.discount)}</td>
      <td className={NUMBER}>{format(row.net)}</td>
    </tr>
  );
}

function DepartmentRows({ title, total, rows, format }) {
  return (
    <>
      <tr className="font-bold">
        <td colSpan={4}>{title}</td>
      </tr>
      {rows.map((row) => (
        <DepartmentCells key={row.name} label={row.name} row={row} format={format} />
      ))}
      <DepartmentCells label={total} row={sumRows(rows)} format={format} strong />
    </>
  );
}

const sumRows = (rows) =>
  rows.reduce(
    (sum, row) => ({
      gross: sum.gross + row.gross,
      discount: sum.discount + row.discount,
      net: sum.net + row.net,
    }),
    { gross: 0, discount: 0, net: 0 },
  );

/**
 * 80 mm X-Report (72 mm printable) of the chosen days for all cashiers: sales and refunds by
 * department, then the summary down to the cash in the drawer.
 */
export function XReport({ range, report, settings, printedBy, printedAt }) {
  const { departments, summary, payments, voidItems, online } = report;
  const sold = sumRows(departments.sales);
  const refunded = sumRows(departments.refunds);

  return (
    <ReportSlip
      title="X-Report"
      range={range}
      settings={settings}
      printedBy={printedBy}
      printedAt={printedAt}
    >
      <table className="w-full">
        <thead>
          <tr className="border border-black">
            <th className="text-left">Department</th>
            <th className="text-right">G-Value</th>
            <th className="text-right">Disc</th>
            <th className="text-right">Net Value</th>
          </tr>
        </thead>
        <tbody>
          <DepartmentRows
            title="Sale Detail"
            total="Sale Totals:"
            rows={departments.sales}
            format={amount}
          />
          <DepartmentRows
            title="Refund Detail"
            total="Refund Totals:"
            rows={departments.refunds}
            format={minus}
          />
          <DepartmentCells
            label="Net-Totals:"
            row={{
              gross: sold.gross - refunded.gross,
              discount: sold.discount - refunded.discount,
              net: sold.net - refunded.net,
            }}
            format={amount}
            strong
          />
        </tbody>
      </table>

      <Rows title="SUMMARY">
        <Row label="Gross Sale:" value={amount(summary.grossSales)} />
        <Row label="Item Discount:" value={amount(summary.itemDiscounts)} />
        <Row label="Bill Discount:" value={amount(summary.billDiscounts)} />
        <Row label="Round Off:" value={amount(summary.roundOff)} />
        <Row label="Net Sale:" value={amount(summary.netSales)} strong />
        <Row label="Refunds:" value={minus(summary.refunds)} />
        <Row label="Returns (no receipt):" value={minus(summary.returnsWithoutReceipt)} />
        <Row label="Net Sale after Refunds:" value={amount(summary.netTotal)} strong />
      </Rows>

      <Rows title="Payments (less refunds)">
        {payments.map((row) => (
          <Row
            key={row.method}
            label={`${PAYMENT_METHOD_LABELS[row.method]} Payments:`}
            value={amount(row.net)}
          />
        ))}
        <Row label="Net Collection:" value={amount(report.collected)} strong />
        <Row label="Credit Sale (khata):" value={amount(report.creditSales)} />
        <Row label="Net Sale:" value={amount(summary.netTotal)} strong />
      </Rows>

      <Rows title="Payments Received from Credit Customers">
        <Row label="Cash Receivings:" value={amount(report.khataReceived)} />
        {report.earlierBillsVoided > 0 && (
          <Row label="Earlier Bills Voided (cash):" value={minus(report.earlierBillsVoided)} />
        )}
      </Rows>

      <div className="border border-black px-1 text-xs">
        <dl>
          <div className="flex justify-between gap-2 font-bold">
            <dt>Cash in Drawer:</dt>
            <dd className="tabular-nums">{amount(report.cashInDrawer)}</dd>
          </div>
        </dl>
        <p className="text-[10px]">Opening cash is not counted.</p>
      </div>

      <Rows>
        <Row label="Value of (Void) Canceled Items:" value={amount(voidItems.amount)} />
        <Row label="Canceled (Void) Count:" value={voidItems.count} />
        <Row label="Receipt Count:" value={summary.saleCount} />
      </Rows>
      {online?.count > 0 && (
        <Rows title="Shop365 online (not in the totals above)">
          <Row label={`Online Sale (${online.count}):`} value={amount(online.amount)} />
        </Rows>
      )}
    </ReportSlip>
  );
}

/** "Print X-Report" for management: the totals of `range`, loaded fresh when pressed. */
export function PrintXReportButton({ range, settings, printedBy }) {
  const [loading, setLoading] = useState(false);
  // The loaded report and a key; a new key prints again.
  const [printing, setPrinting] = useState(null);

  async function handlePrint() {
    setLoading(true);
    try {
      const report = await reportService.xReport(range);
      setPrinting({ report, range, printedAt: new Date(), key: Date.now() });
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
        Print X-Report
      </Button>
      {printing && (
        <PrintOnce key={printing.key}>
          <XReport
            range={printing.range}
            report={printing.report}
            settings={settings}
            printedBy={printedBy}
            printedAt={printing.printedAt}
          />
        </PrintOnce>
      )}
    </>
  );
}
