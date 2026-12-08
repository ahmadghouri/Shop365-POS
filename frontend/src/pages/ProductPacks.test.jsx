import { screen, within } from '@testing-library/react';
import { mockApi } from '@/test/mock-api';
import { biscuits, daal, manager, ok, onePage, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const rice = { ...daal, id: 'product-rice', name: 'Loose Rice', units: [] };
const packsPath = (dateTo) =>
  `GET /api/products/${biscuits.id}/packs?dateFrom=2026-12-01&dateTo=${dateTo}`;

const boxRow = (counts) => ({
  unitId: 'unit-box',
  label: 'Box of 8',
  barcode: '8964000000017',
  unitQuantity: 8,
  ...counts,
});
const noPackRow = (counts) => ({
  unitId: null,
  label: 'No pack',
  barcode: null,
  unitQuantity: 1,
  ...counts,
});

const routes = {
  ...signedInAs(manager),
  'GET /api/products?page=1&status=active': ok({
    products: [daal, biscuits, rice],
    pagination: onePage(3),
  }),
  'GET /api/categories?status=all': ok({ categories: [] }),
  [packsPath('2026-12-08')]: ok({
    packs: [
      boxRow({ bought: 12.5, sold: 3, returned: 1, left: 10.5 }),
      noPackRow({ bought: 0, sold: 20, returned: 2, left: -18 }),
    ],
    shopQuantity: 16,
    warehouseQuantity: 80,
  }),
  [packsPath('2026-12-04')]: ok({
    packs: [
      boxRow({ bought: 10, sold: 1, returned: 0, left: 9 }),
      noPackRow({ bought: 0, sold: 4, returned: 0, left: -4 }),
    ],
    shopQuantity: 16,
    warehouseQuantity: 80,
  }),
};

const cellsOf = (row) => within(row).getAllByRole('cell').map((cell) => cell.textContent);

async function openPacks(user, name) {
  await user.click(await screen.findByRole('button', { name: `Actions for ${name}` }));
  await user.click(await screen.findByRole('menuitem', { name: 'Packs' }));
  return screen.findByRole('dialog', { name: `Packs: ${name}` });
}

describe('Packs dialog on the products page', () => {
  // The dialog starts on this month, so "now" is fixed (only Date is faked, timers stay real).
  beforeEach(() => {
    jest.useFakeTimers({
      now: new Date('2026-12-08T07:00:00.000Z'),
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'requestIdleCallback',
        'cancelIdleCallback',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
  });
  afterEach(() => jest.useRealTimers());

  it('shows bought, sold, returned and left per pack for this month, with the stock now', async () => {
    mockApi(routes);
    const { user } = renderApp('/products');

    const dialog = await openPacks(user, 'Biscuits');
    expect(within(dialog).getByLabelText('From')).toHaveTextContent('01-Dec-2026');
    expect(within(dialog).getByLabelText('To')).toHaveTextContent('08-Dec-2026');
    const table = await within(dialog).findByRole('table', { name: 'Packs of Biscuits' });
    await within(table).findByText('Box of 8');
    const [header, box, noPack] = within(table).getAllByRole('row');
    expect(header).toHaveTextContent('PackBarcodeBoughtSoldReturnedLeft (estimate)');
    // Packs count in packs (a part pack as a fraction); "No pack" counts in pieces.
    expect(cellsOf(box)).toEqual(['Box of 8', '8964000000017', '12.5', '3', '1', '10.5']);
    expect(cellsOf(noPack)).toEqual(['No pack', '-', '0 pcs', '20 pcs', '2 pcs', '-18 pcs']);
    expect(dialog).toHaveTextContent(
      'Total stock now: 16 pcs in the shop + 80 pcs in the warehouse = 96 pcs',
    );
    expect(dialog).toHaveTextContent(
      '"Left" is bought - sold + returned for the chosen dates, so damage, stock counts and adjustments only show in the total stock.',
    );

    await user.click(within(dialog).getByLabelText('To'));
    await user.click(screen.getByRole('button', { name: /December 4th, 2026/ }));

    expect(await within(table).findByText('9')).toBeInTheDocument();
    expect(cellsOf(within(table).getAllByRole('row')[1])).toEqual([
      'Box of 8',
      '8964000000017',
      '10',
      '1',
      '0',
      '9',
    ]);
  });

  it('offers Packs only for products with packs', async () => {
    mockApi(routes);
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Loose Rice' }));
    expect(await screen.findByRole('menuitem', { name: 'Stock history' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Packs' })).not.toBeInTheDocument();
  });
});
