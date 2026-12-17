import { screen, within } from '@testing-library/react';
import { todayIn } from '@/features/reports/use-date-range-params';
import { formatDate } from '@/lib/format';
import { mockApi } from '@/test/mock-api';
import { biscuits, daal, manager, ok, onePage, settings, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

/** Daal with two barcoded units and a loose unit without a barcode. */
const daalWithUnits = {
  ...daal,
  units: [
    ...daal.units,
    { ...daal.units[0], id: 'unit-1kg', label: '1 kg', quantity: 1000, barcode: '2000000000022' },
    { ...daal.units[0], id: 'unit-loose', label: 'Loose', quantity: 250, barcode: null },
  ],
};
const biscuitsWithoutBarcode = {
  ...biscuits,
  units: biscuits.units.map((unit) => ({ ...unit, barcode: null })),
};

async function renderProducts(products = [daalWithUnits, biscuitsWithoutBarcode]) {
  mockApi({
    ...signedInAs(manager),
    'GET /api/products?page=1&status=active': ok({
      products,
      pagination: onePage(products.length),
    }),
    'GET /api/categories?status=all': ok({ categories: [] }),
  });
  const { user } = renderApp('/products');

  const table = await screen.findByRole('table', { name: 'Products' });
  await within(table).findByText(products[0].name);
  return { user, table };
}

async function openLabels(productName) {
  const { user, table } = await renderProducts();
  await user.click(within(table).getByRole('button', { name: `Actions for ${productName}` }));
  await user.click(await screen.findByRole('menuitem', { name: 'Print labels' }));
  const dialog = await screen.findByRole('dialog', { name: `Print labels for ${productName}` });
  return { user, dialog };
}

const stickers = () => [...document.querySelectorAll('.print-area .barcode-sticker')];
const pageCss = () => document.querySelector('.print-area style')?.textContent ?? '';

function mockCanvas() {
  // jsdom has no canvas, which jsbarcode uses to measure the text under the bars.
  jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(() => ({ measureText: () => ({ width: 0 }) }));
}

describe('BarcodeLabelsDialog', () => {
  afterEach(() => localStorage.clear());

  it('prints one 50 x 30 mm sticker per label with the name, barcode and number together', async () => {
    mockCanvas();
    const { dialog } = await openLabels('Daal Mash');

    expect(within(dialog).getByLabelText('Width')).toHaveValue(50);
    expect(within(dialog).getByLabelText('Height')).toHaveValue(30);
    expect(pageCss()).toContain('@page { size: 50mm 30mm; margin: 0; }');

    const printed = stickers();
    expect(printed).toHaveLength(2);
    for (const sticker of printed) {
      expect(sticker).toHaveStyle({ width: '50mm' });
      expect(sticker).toHaveTextContent('Daal Mash');
      // Exactly one barcode (bars plus the number drawn under them) on every sticker.
      expect(sticker.querySelectorAll('svg')).toHaveLength(1);
      expect(sticker.querySelector('svg rect')).not.toBeNull();
      expect(sticker.querySelector('svg text')).not.toBeNull();
    }
  });

  it('uses and remembers a custom label size', async () => {
    jest.spyOn(window, 'print').mockImplementation(() => {});
    mockCanvas();
    const { user, dialog } = await openLabels('Daal Mash');

    const width = within(dialog).getByLabelText('Width');
    await user.clear(width);
    await user.type(width, '40');
    const height = within(dialog).getByLabelText('Height');
    await user.clear(height);
    await user.type(height, '25');

    expect(pageCss()).toContain('@page { size: 40mm 25mm; margin: 0; }');
    expect(stickers()[0]).toHaveStyle({ width: '40mm' });
    await user.click(within(dialog).getByRole('button', { name: 'Print 2 labels' }));
    expect(JSON.parse(localStorage.getItem('barcode-sticker-size'))).toEqual({
      width: 40,
      height: 25,
    });
  });

  it('prints labels for several selected products in one job', async () => {
    const print = jest.spyOn(window, 'print').mockImplementation(() => {});
    mockCanvas();
    const { user, table } = await renderProducts([daalWithUnits, biscuits]);

    await user.click(within(table).getByRole('checkbox', { name: 'Select Daal Mash' }));
    await user.click(within(table).getByRole('checkbox', { name: 'Select Biscuits' }));
    await user.click(screen.getByRole('button', { name: 'Print labels (2)' }));
    const dialog = await screen.findByRole('dialog', { name: 'Print labels for 2 products' });

    const biscuitCopies = within(dialog).getByLabelText('Copies of Biscuits Box of 8');
    await user.clear(biscuitCopies);
    await user.type(biscuitCopies, '3');
    await user.click(within(dialog).getByRole('button', { name: 'Print 5 labels' }));

    expect(print).toHaveBeenCalledTimes(1);
    const printed = stickers();
    expect(printed).toHaveLength(5);
    expect(printed.filter((sticker) => sticker.textContent.includes('Biscuits'))).toHaveLength(3);
    expect(
      screen.getAllByRole('img', { name: 'Barcode 8964000000017', hidden: true }),
    ).toHaveLength(3);
  });

  it('prints the chosen number of labels for each barcoded unit', async () => {
    const print = jest.spyOn(window, 'print').mockImplementation(() => {});
    // jsdom has no canvas, which jsbarcode uses to measure the text under the bars.
    jest
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(() => ({ measureText: () => ({ width: 0 }) }));
    const { user, dialog } = await openLabels('Daal Mash');

    expect(within(dialog).queryByLabelText('Copies of Loose')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Print 2 labels' })).toBeEnabled();

    const halfKilo = within(dialog).getByLabelText('Copies of 500 g');
    await user.clear(halfKilo);
    await user.type(halfKilo, '3');
    expect(within(dialog).getByRole('button', { name: 'Print 4 labels' })).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText('Copies of 1 kg'));
    const printButton = within(dialog).getByRole('button', { name: 'Print 3 labels' });

    // The print area sits outside the dialog, which hides it from the accessibility tree.
    const barcodes = screen.getAllByRole('img', { name: /^Barcode /, hidden: true });
    expect(barcodes).toHaveLength(3);
    for (const barcode of barcodes) {
      expect(barcode).toHaveAccessibleName('Barcode 2000000000015');
      expect(barcode.querySelector('rect')).not.toBeNull();
    }

    await user.click(printButton);
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('leaves the price off the labels unless asked', async () => {
    jest
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(() => ({ measureText: () => ({ width: 0 }) }));
    const { user, dialog } = await openLabels('Daal Mash');
    const printArea = document.querySelector('.print-area');

    expect(printArea).not.toHaveTextContent('Rs');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Show price on labels' }));
    expect(printArea).toHaveTextContent('Rs 250');
  });

  it('adds the manufacturing and expiry dates only when ticked', async () => {
    mockCanvas();
    const { user, dialog } = await openLabels('Daal Mash');
    const printArea = document.querySelector('.print-area');
    const printButton = within(dialog).getByRole('button', { name: 'Print 2 labels' });

    expect(printArea).not.toHaveTextContent('MFG');
    expect(printArea).not.toHaveTextContent('EXP');

    // The manufacturing date starts at today.
    await user.click(
      within(dialog).getByRole('checkbox', { name: 'Show manufacturing date on labels' }),
    );
    expect(printArea).toHaveTextContent(`MFG ${formatDate(todayIn(settings.timezone))}`);
    expect(printButton).toBeEnabled();

    // The expiry date has to be picked before printing.
    await user.click(within(dialog).getByRole('checkbox', { name: 'Show expiry date on labels' }));
    expect(within(dialog).getByText('Pick the date to print it.')).toBeInTheDocument();
    expect(printButton).toBeDisabled();

    await user.click(within(dialog).getByRole('button', { name: 'Expiry date' }));
    await user.click(screen.getByRole('button', { name: /15th, \d{4}/ }));
    expect(printArea).toHaveTextContent(/EXP 15-\w{3}-\d{4}/);
    expect(printButton).toBeEnabled();

    await user.click(within(dialog).getByRole('checkbox', { name: 'Show expiry date on labels' }));
    expect(printArea).not.toHaveTextContent('EXP');
  });

  it('explains when no unit has a barcode', async () => {
    const { dialog } = await openLabels('Biscuits');

    expect(
      within(dialog).getByText(
        'No unit of this product has a barcode yet. Edit the product to add or generate one.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('spinbutton')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Print 0 labels' })).toBeDisabled();
  });
});
