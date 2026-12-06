import { useEffect, useRef, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { DataTable } from '@/components/data-table/DataTable';
import { PrintArea } from '@/components/PrintArea';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { columnText, downloadCsv } from '@/lib/csv';

export function ReportSection({ title, description, actions, children }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          {title}
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
        {actions && <CardAction>{actions}</CardAction>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** Downloads a report table's rows as `<filename>.csv`. */
function ExportCsvButton({ table }) {
  const rows = table.rows ?? [];
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={rows.length === 0}
      aria-label={`Export ${table.caption} as CSV`}
      onClick={() => downloadCsv(table.filename, table.columns, rows)}
    >
      <Download aria-hidden="true" />
      CSV
    </Button>
  );
}

/**
 * A report DataTable with its CSV export. `table`: DataTable props plus `filename`.
 * Columns whose cell is not text (a link) give `text: (row) => string` for CSV and print.
 */
export function ReportTable({ table, title }) {
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        {title && <h3 className="text-sm font-medium">{title}</h3>}
        <div className="ml-auto">
          <ExportCsvButton table={table} />
        </div>
      </div>
      <DataTable {...table} />
    </div>
  );
}

/** Plain copies of the report tables in the print area; opens the print dialog once mounted. */
function PrintedReport({ title, subtitle, tables, onDone }) {
  // StrictMode runs effects twice in development; the ref keeps it to one print dialog.
  const printed = useRef(false);

  useEffect(() => {
    if (!printed.current) {
      printed.current = true;
      window.print();
      onDone();
    }
  }, [onDone]);

  return (
    <PrintArea className="grid gap-4 p-4 text-xs text-black">
      <div>
        <h1 className="text-lg font-semibold">{title}</h1>
        <p>{subtitle}</p>
      </div>
      {tables.map((table) => (
        <table key={table.filename} className="w-full border-collapse break-inside-avoid">
          <caption className="py-1 text-left text-sm font-semibold">{table.caption}</caption>
          <thead>
            <tr>
              {table.columns.map((column) => (
                <th key={column.id} className="border-b px-1 text-left">
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(table.rows ?? []).map((row, index) => (
              <tr key={index}>
                {table.columns.map((column) => (
                  <td key={column.id} className="border-b px-1">
                    {columnText(column, row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </PrintArea>
  );
}

/** "Print / Save as PDF": prints every table of the report through the browser. */
export function PrintReportButton({ title, subtitle, tables }) {
  const [printing, setPrinting] = useState(false);

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setPrinting(true)}>
        <Printer aria-hidden="true" />
        Print / Save as PDF
      </Button>
      {printing && (
        <PrintedReport
          title={title}
          subtitle={subtitle}
          tables={tables}
          onDone={() => setPrinting(false)}
        />
      )}
    </>
  );
}
