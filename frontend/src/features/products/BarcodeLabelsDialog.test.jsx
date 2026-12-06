import { screen, within } from '@testing-library/react';
import { mockApi } from '@/test/mock-api';
import { biscuits, daal, manager, ok, onePage, signedInAs } from '@/test/pos-fixtures';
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

async function openLabels(productName) {
  mockApi({
    ...signedInAs(manager),
    'GET /api/products?page=1&status=active': ok({
      products: [daalWithUnits, biscuitsWithoutBarcode],
      pagination: onePage(2),
    }),
    'GET /api/categories?status=all': ok({ categories: [] }),
  });
  const { user } = renderApp('/products');

  const table = await screen.findByRole('table', { name: 'Products' });
  await within(table).findByText(productName);
  await user.click(within(table).getByRole('button', { name: `Actions for ${productName}` }));
  await user.click(await screen.findByRole('menuitem', { name: 'Print labels' }));
  const dialog = await screen.findByRole('dialog', { name: `Print labels for ${productName}` });
  return { user, dialog };
}

describe('BarcodeLabelsDialog', () => {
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
