import { downloadCsv, toCsv } from './csv';

const BOM = String.fromCharCode(0xfeff);

const columns = [
  { id: 'name', header: 'Product', cell: (row) => row.name },
  { id: 'qty', header: 'Sold', cell: (row) => row.quantity },
  { id: 'link', header: 'Supplier', cell: () => ({ link: true }), text: (row) => row.supplier },
  { id: 'icon', header: 'Icon', cell: () => null },
];

describe('toCsv', () => {
  it('starts with a BOM and quotes commas, quotes and new lines', () => {
    const csv = toCsv(columns, [
      { name: 'Daal, "Mash"', quantity: 3, supplier: 'Line\nbreak' },
      { name: 'Oil', quantity: -2, supplier: 'Ahmed' },
    ]);

    expect(csv).toBe(
      BOM + 'Product,Sold,Supplier,Icon\r\n"Daal, ""Mash""",3,"Line\nbreak",\r\nOil,-2,Ahmed,',
    );
  });

  it('keeps spreadsheet formulas as text', () => {
    const csv = toCsv(columns.slice(0, 1), [{ name: '=SUM(A1)' }, { name: '-5' }]);

    expect(csv).toBe(BOM + "Product\r\n'=SUM(A1)\r\n-5");
  });
});

describe('downloadCsv', () => {
  it('downloads the CSV as a named file through a Blob URL', () => {
    URL.createObjectURL = jest.fn(() => 'blob:report');
    URL.revokeObjectURL = jest.fn();
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    downloadCsv('profit', columns.slice(0, 2), [{ name: 'Oil', quantity: 1 }]);

    const blob = URL.createObjectURL.mock.calls[0][0];
    expect(blob.type).toBe('text/csv;charset=utf-8');
    expect(click.mock.contexts[0].download).toBe('profit.csv');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:report');
    click.mockRestore();
  });
});
