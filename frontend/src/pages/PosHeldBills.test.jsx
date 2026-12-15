import { screen, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import { catalogRoute, daal, ok, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const surf = {
  ...daal,
  id: 'product-surf',
  name: 'Excel Surf',
  unitType: 'piece',
  salePrice: 50000,
  units: [
    { id: 'unit-regular', label: 'Regular', quantity: 1, barcode: '8961000000011', price: 50000 },
    { id: 'unit-promo', label: 'Promo', quantity: 1, barcode: '8961000000028', price: 45000 },
  ],
};

const sale = (total) =>
  ok(
    {
      sale: {
        id: 'sale-1',
        invoiceNo: 'INV-000001',
        cashier: { id: testUser.id, name: testUser.name },
        items: [],
        subtotal: total,
        discount: 0,
        roundOff: 0,
        total,
        paymentMethod: 'cash',
        paymentReference: null,
        cashReceived: total,
        change: 0,
        status: 'completed',
        void: null,
        returns: [],
        createdAt: '2026-12-01T06:00:00.000Z',
      },
      stock: [],
    },
    201,
  );

const routes = { ...signedInAs(testUser), ...catalogRoute([daal, surf]) };

/** Two 500 g packs of daal, held earlier by Ali. */
const heldDaal = {
  id: 'held-1',
  note: '',
  heldBy: 'Ali',
  heldAt: '2026-12-01T05:00:00.000Z',
  lines: [{ id: 1, productId: daal.id, unitType: 'weight', unitId: 'unit-500g', count: 2 }],
  requestId: 'request-held-1',
};

const storedBills = () => JSON.parse(localStorage.getItem('pos-held-bills'));
const cartItems = () => within(screen.getByRole('list', { name: 'Cart' })).queryAllByRole('listitem');

async function scan(user, barcode) {
  const search = await screen.findByRole('combobox', { name: 'Search products' });
  await user.type(search, `${barcode}{Enter}`);
}

async function completeSale(user) {
  const checkout = screen.getByRole('form', { name: 'Checkout' });
  await user.click(within(checkout).getByRole('button', { name: 'Exact' }));
  await user.click(within(checkout).getByRole('button', { name: /Complete sale/ }));
  await screen.findByRole('dialog', { name: 'Sale complete' });
  await user.click(screen.getByRole('button', { name: 'New sale' }));
}

const saleBodies = (fetchMock) =>
  fetchMock.mock.calls
    .filter(([url, init = {}]) => url === '/api/sales' && init.method === 'POST')
    .map(([, init]) => JSON.parse(init.body));

describe('PosPage held bills', () => {
  it('holds a big bill, sells to the next customer, then resumes and sells the held bill', async () => {
    const fetchMock = mockApi({ ...routes, 'POST /api/sales': sale(45000) });
    const { user } = renderApp('/pos');

    await scan(user, '8961000000028');
    expect(screen.getByRole('button', { name: /Hold \(Alt\+H\)/ })).toBeEnabled();
    await user.keyboard('{Alt>}h{/Alt}');
    const dialog = await screen.findByRole('dialog', { name: 'Hold this bill' });
    await user.type(within(dialog).getByLabelText('Name or note (optional)'), 'Blue shirt{Enter}');

    expect(await screen.findByText('Bill on hold. Resume it from Held bills (Alt+R).')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cart (0)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Held bills (Alt+R) 1' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Search products' })).toHaveFocus();

    await scan(user, '8961000000011');
    await completeSale(user);

    await user.keyboard('{Alt>}r{/Alt}');
    const held = await screen.findByRole('dialog', { name: 'Held bills' });
    const bill = within(held).getByText('Blue shirt').closest('li');
    expect(bill).toHaveTextContent('1 item ·');
    expect(bill).toHaveTextContent('Rs 450');
    expect(bill).toHaveTextContent(testUser.name);
    await user.click(within(held).getByRole('button', { name: 'Resume Blue shirt' }));

    expect(screen.queryByRole('dialog', { name: 'Held bills' })).not.toBeInTheDocument();
    expect(cartItems()).toHaveLength(1);
    expect(cartItems()[0]).toHaveTextContent('Promo');
    expect(storedBills()).toEqual([]);
    await completeSale(user);

    const [first, second] = saleBodies(fetchMock);
    expect(first.items).toEqual([{ productId: surf.id, unitId: 'unit-regular', count: 1 }]);
    expect(second.items).toEqual([{ productId: surf.id, unitId: 'unit-promo', count: 1 }]);
    // The held bill kept its own sale key, separate from the sale made in between.
    expect(second.clientRequestId).not.toBe(first.clientRequestId);
  });

  it('keeps held bills after a reload and swaps them with the bill on the till', async () => {
    localStorage.setItem('pos-held-bills', JSON.stringify([heldDaal]));
    mockApi(routes);
    const { user } = renderApp('/pos');

    await scan(user, '8961000000028');
    await user.click(screen.getByRole('button', { name: 'Held bills (Alt+R) 1' }));
    const held = await screen.findByRole('dialog', { name: 'Held bills' });
    expect(within(held).getByText('Resuming a bill puts the bill now on the till on hold.')).toBeInTheDocument();
    const bill = within(held).getByText('Bill 1').closest('li');
    expect(bill).toHaveTextContent('1 item · 01-Dec-2026, 10:00 am · Ali');
    expect(bill).toHaveTextContent('Rs 500');
    await user.click(within(held).getByRole('button', { name: 'Resume Bill 1' }));

    expect(await screen.findByText('The bill that was on the till is now on hold.')).toBeInTheDocument();
    expect(cartItems()).toHaveLength(1);
    expect(within(cartItems()[0]).getByLabelText('Count of Daal Mash')).toHaveValue('2');
    expect(storedBills()).toEqual([
      expect.objectContaining({
        heldBy: testUser.name,
        lines: [expect.objectContaining({ productId: surf.id, unitId: 'unit-promo', count: 1 })],
      }),
    ]);
  });

  it('deletes a held bill after asking', async () => {
    localStorage.setItem('pos-held-bills', JSON.stringify([heldDaal]));
    mockApi(routes);
    const { user } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });

    await user.keyboard('{Alt>}r{/Alt}');
    const held = await screen.findByRole('dialog', { name: 'Held bills' });
    await user.click(within(held).getByRole('button', { name: 'Delete Bill 1' }));
    await user.click(await screen.findByRole('button', { name: 'Delete bill' }));

    expect(await within(held).findByText('No bills on hold.')).toBeInTheDocument();
    expect(storedBills()).toEqual([]);
  });

  it('holds nothing from an empty cart and stops at the limit', async () => {
    const full = Array.from({ length: 20 }, (_, index) => ({ ...heldDaal, id: `held-${index}` }));
    localStorage.setItem('pos-held-bills', JSON.stringify(full));
    mockApi(routes);
    const { user } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });

    expect(screen.getByRole('button', { name: /Hold \(Alt\+H\)/ })).toBeDisabled();
    await user.keyboard('{Alt>}h{/Alt}');
    expect(screen.queryByRole('dialog', { name: 'Hold this bill' })).not.toBeInTheDocument();

    await scan(user, '8961000000028');
    await user.keyboard('{Alt>}h{/Alt}');
    expect(
      await screen.findByText('20 bills are on hold. Resume or delete one first.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Hold this bill' })).not.toBeInTheDocument();
  });

  it('ignores unreadable saved data', async () => {
    localStorage.setItem('pos-held-bills', '{not json');
    mockApi(routes);
    const { user } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });

    await user.keyboard('{Alt>}r{/Alt}');
    const held = await screen.findByRole('dialog', { name: 'Held bills' });
    expect(within(held).getByText('No bills on hold.')).toBeInTheDocument();
  });
});
