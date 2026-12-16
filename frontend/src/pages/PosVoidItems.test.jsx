import { screen, waitFor, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import { catalogRoute, daal, ok, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

/** Excel Surf at Rs 500 a piece, with a regular barcode and a promo barcode at Rs 450. */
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

const recorded = ok({ recorded: 1 }, 201);
const routes = {
  ...signedInAs(testUser),
  ...catalogRoute([daal, surf]),
  'POST /api/void-items': recorded,
};

/** Every void sent to the server, in order. */
const sentVoids = (fetchMock) =>
  fetchMock.mock.calls
    .filter(([url, init = {}]) => url === '/api/void-items' && init.method === 'POST')
    .flatMap(([, init]) => JSON.parse(init.body).items);

const saleRequestId = (fetchMock) => {
  const call = fetchMock.mock.calls.find(([url]) => url === '/api/sales');
  return call && JSON.parse(call[1].body).clientRequestId;
};

async function scan(user, barcode) {
  const search = await screen.findByRole('combobox', { name: 'Search products' });
  await user.type(search, `${barcode}{Enter}`);
}

const promoVoid = (fields) => ({
  clientId: expect.stringMatching(/^[0-9a-f-]{36}$/),
  billRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
  productId: surf.id,
  unitId: 'unit-promo',
  voidedAt: expect.any(String),
  ...fields,
});

describe('PosPage void items', () => {
  it('logs an item removed and a count lowered, with what they were worth', async () => {
    const fetchMock = mockApi(routes);
    const { user } = renderApp('/pos');

    await scan(user, '8961000000028');
    await scan(user, '8961000000028');
    await scan(user, '8961000000028');
    await user.click(screen.getByRole('button', { name: 'Decrease Excel Surf' }));
    await waitFor(() => expect(sentVoids(fetchMock)).toHaveLength(1));
    expect(sentVoids(fetchMock)[0]).toEqual(
      promoVoid({ kind: 'reduced', quantity: 1, count: 1, amount: 45000 }),
    );

    await user.click(screen.getByRole('button', { name: 'Remove Excel Surf' }));
    await waitFor(() => expect(sentVoids(fetchMock)).toHaveLength(2));
    const [reduced, removed] = sentVoids(fetchMock);
    expect(removed).toEqual(promoVoid({ kind: 'removed', quantity: 2, count: 2, amount: 90000 }));
    // Both from the same bill.
    expect(removed.billRequestId).toBe(reduced.billRequestId);
  });

  it('logs every item of a cleared bill, but not a held one', async () => {
    const fetchMock = mockApi(routes);
    const { user } = renderApp('/pos');

    await scan(user, '8961000000028');
    await user.keyboard('{Alt>}h{/Alt}');
    const hold = await screen.findByRole('dialog', { name: 'Hold this bill' });
    await user.click(within(hold).getByRole('button', { name: /Hold/ }));
    expect(await screen.findByText(/Bill on hold/)).toBeInTheDocument();

    await scan(user, '8961000000011');
    await scan(user, '8961000000028');
    await user.click(screen.getByRole('button', { name: 'Clear (Esc)' }));
    await user.click(await screen.findByRole('button', { name: 'Clear cart' }));

    await waitFor(() => expect(sentVoids(fetchMock)).toHaveLength(2));
    expect(sentVoids(fetchMock).map(({ kind, unitId, amount }) => [kind, unitId, amount])).toEqual(
      [
        ['cleared', 'unit-regular', 50000],
        ['cleared', 'unit-promo', 45000],
      ],
    );
  });

  it('logs the items of a held bill deleted', async () => {
    localStorage.setItem(
      'pos-held-bills',
      JSON.stringify([
        {
          id: 'held-1',
          note: '',
          heldBy: 'Ali',
          heldAt: '2026-12-01T05:00:00.000Z',
          lines: [{ id: 1, productId: daal.id, unitType: 'weight', unitId: 'unit-500g', count: 2 }],
          requestId: 'request-held-1',
        },
      ]),
    );
    const fetchMock = mockApi(routes);
    const { user } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });

    await user.keyboard('{Alt>}r{/Alt}');
    const held = await screen.findByRole('dialog', { name: 'Held bills' });
    await user.click(within(held).getByRole('button', { name: 'Delete Bill 1' }));
    await user.click(await screen.findByRole('button', { name: 'Delete bill' }));

    await waitFor(() => expect(sentVoids(fetchMock)).toHaveLength(1));
    expect(sentVoids(fetchMock)[0]).toEqual({
      clientId: expect.any(String),
      kind: 'heldDeleted',
      billRequestId: 'request-held-1',
      productId: daal.id,
      unitId: 'unit-500g',
      quantity: 1000,
      count: 2,
      amount: 50000,
      voidedAt: expect.any(String),
    });
  });

  it('logs nothing for a completed sale', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/sales': ok(
        {
          sale: {
            id: 'sale-1',
            invoiceNo: 'INV-000001',
            cashier: { id: testUser.id, name: testUser.name },
            items: [],
            subtotal: 45000,
            discount: 0,
            roundOff: 0,
            total: 45000,
            paymentMethod: 'cash',
            paymentReference: null,
            cashReceived: 45000,
            change: 0,
            status: 'completed',
            void: null,
            returns: [],
            createdAt: '2026-12-01T06:00:00.000Z',
          },
          stock: [],
        },
        201,
      ),
    });
    const { user } = renderApp('/pos');

    await scan(user, '8961000000028');
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    await user.click(within(checkout).getByRole('button', { name: 'Exact' }));
    await user.click(within(checkout).getByRole('button', { name: /Complete sale/ }));
    await screen.findByRole('dialog', { name: 'Sale complete' });

    expect(saleRequestId(fetchMock)).toBeDefined();
    expect(sentVoids(fetchMock)).toEqual([]);
  });
});
