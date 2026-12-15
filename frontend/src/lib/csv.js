// Excel reads a UTF-8 CSV correctly only with a byte order mark.
const BOM = String.fromCharCode(0xfeff);
// Text a spreadsheet would run as a formula; plain numbers such as "-5" are left alone.
const FORMULA_START = /^[=+\-@\t\r]/;
const NUMBER = /^-?[\d,.]+$/;

/** A table column's plain value: `column.text(row)` when given, otherwise a text or number cell. */
export function columnText(column, row) {
  const value = column.text ? column.text(row) : column.cell(row);
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function escapeCell(value) {
  const text = FORMULA_START.test(value) && !NUMBER.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** CSV text (with BOM) for DataTable `columns` and `rows`: a header line, then one line per row. */
export function toCsv(columns, rows) {
  const lines = [
    columns.map((column) => escapeCell(column.header)),
    ...rows.map((row) => columns.map((column) => escapeCell(columnText(column, row)))),
  ];
  return BOM + lines.map((cells) => cells.join(',')).join('\r\n');
}

/** Downloads the table as `<filename>.csv`. */
export function downloadCsv(filename, columns, rows) {
  const url = URL.createObjectURL(new Blob([toCsv(columns, rows)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
