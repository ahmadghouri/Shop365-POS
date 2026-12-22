import { screen, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import {
  apiError,
  biscuits,
  catalogRoute,
  daal,
  lastBody,
  manager,
  ok,
  onePage,
  signedInAs,
} from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const routes = { ...signedInAs(manager), ...catalogRoute([daal, biscuits]) };

/** INV-000007: 1 kg daal, nothing returned yet. */
const sale = {
  id: 'sale-7',
  invoiceNo: 'INV-000007',
  cashier: { id: manager.id, name: manager.name },
  items: [
    {
      id: 'line-1',
      productId: daal.id,
      name: daal.name,
      unitType: 'weight',
      unitId: null,
      unitLabel: null,
      barcode: null,
      count: null,
      quantity: 1000,
      unitPrice: 50000,
      lineTotal: 50000,
      returnedQuantity: 0,
    },
  ],
  subtotal: 50000,
  discount: 0,
  roundOff: 0,
  total: 50000,
  paymentMethod: 'cash',
  paymentReference: null,
  cashReceived: 50000,
  change: 0,
  status: 'completed',
  void: null,
  returns: [],
  createdAt: '2026-12-01T06:00:00.000Z',
};

const saleRow = (status = 'completed') => ({
  id: sale.id,
  invoiceNo: sale.invoiceNo,
  cashier: sale.cashier,
  itemCount: 1,
  total: sale.total,
  paymentMethod: 'cash',
  status,
  createdAt: sale.createdAt,
});

const findSaleRoute = (rows) => ({
  'GET /api/sales?page=1&search=INV-000007': ok({ sales: rows, pagination: onePage(rows.length) }),
});

async function openReturn(user) {
  await screen.findByRole('combobox', { name: 'Search products' });
  await user.keyboard('{Alt>}t{/Alt}');
  const dialog = await screen.findByRole('dialog', { name: 'Return items' });
  return {
    dialog,
    search: within(dialog).getByRole('combobox', { name: 'Search products' }),
  };
}

describe('PosPage returns', () => {
  it('shows Return only to staff who may take returns', async () => {
    mockApi({ ...signedInAs(testUser), ...catalogRoute([daal, biscuits]) });
    renderApp('/pos');

    await screen.findByRole('combobox', { name: 'Search products' });
    expect(screen.queryByRole('button', { name: /Return/ })).not.toBeInTheDocument();
  });

  it('refunds scanned and searched items without a receipt', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/sales/returns': ok({ sale: { ...sale, invoiceNo: 'RFD-000001', total: 65000 } }, 201),
    });
    const { user } = renderApp('/pos');
    const { dialog, search } = await openReturn(user);

    // A box barcode adds the box; a weighed product asks how much came back.
    await user.type(search, '8964000000017{Enter}');
    await user.type(search, 'daal');
    await user.click(await screen.findByRole('option', { name: /Daal Mash/ }));
    const picker = await screen.findByRole('dialog', { name: 'Daal Mash' });
    await user.click(within(picker).getByRole('button', { name: /500 g/ }));

    const returned = within(dialog).getByRole('list', { name: 'Returned items' });
    expect(within(returned).getAllByRole('listitem')).toHaveLength(2);
    expect(within(dialog).getByRole('status', { name: 'Refund in cash' })).toHaveTextContent(
      'Rs 650',
    );
    await user.type(within(dialog).getByLabelText('Reason (optional)'), 'Wrong item');
    await user.click(within(dialog).getByRole('button', { name: 'Refund Rs 650' }));

    expect(await screen.findByText(/RFD-000001: give Rs 650 back in cash/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Return items' })).not.toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/sales/returns')).toEqual({
      clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      items: [
        { productId: biscuits.id, unitId: 'unit-box', count: 1 },
        { productId: daal.id, unitId: 'unit-500g', count: 1 },
      ],
      expectedTotal: 65000,
      reason: 'Wrong item',
    });
  });

  it('adds the unit of a barcode left in the box when its result is clicked', async () => {
    mockApi(routes);
    const { user } = renderApp('/pos');
    const { dialog, search } = await openReturn(user);

    await user.type(search, '8964000000017');
    await user.click(await screen.findByRole('option', { name: /Biscuits/ }));

    expect(screen.queryByRole('dialog', { name: 'Biscuits' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('listitem', { name: 'Biscuits' })).toHaveTextContent(
      'Box of 8 · Rs 400',
    );
    expect(within(dialog).getByRole('status', { name: 'Refund in cash' })).toHaveTextContent(
      'Rs 400',
    );
  });

  it('adds a single-pack product directly to the return cart when picked by name', async () => {
    mockApi(routes);
    const { user } = renderApp('/pos');
    const { dialog, search } = await openReturn(user);

    await user.type(search, 'biscuits');
    await user.click(await screen.findByRole('option', { name: /Biscuits/ }));

    expect(screen.queryByRole('dialog', { name: 'Biscuits' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('listitem', { name: 'Biscuits' })).toHaveTextContent(
      'Box of 8 · Rs 400',
    );
    expect(within(dialog).getByRole('status', { name: 'Refund in cash' })).toHaveTextContent(
      'Rs 400',
    );
  });

  it('keeps the items and shows why when the refund is refused', async () => {
    mockApi({
      ...routes,
      'POST /api/sales/returns': apiError(
        409,
        'PRICE_CHANGED',
        'Prices have changed. Please check the return again.',
        { total: 41000 },
      ),
    });
    const { user } = renderApp('/pos');
    const { dialog, search } = await openReturn(user);

    await user.click(within(dialog).getByRole('button', { name: 'Refund Rs 0' }));
    expect(
      within(dialog).getByText('Scan or search the items the customer brings back.'),
    ).toBeInTheDocument();

    await user.type(search, '8964000000017{Enter}');
    await user.click(within(dialog).getByRole('button', { name: 'Refund Rs 400' }));

    expect(
      await within(dialog).findByText('Prices have changed. Please check the return again.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('listitem', { name: 'Biscuits' })).toBeInTheDocument();
  });

  it('opens the sale of a scanned receipt for its return', async () => {
    mockApi({
      ...routes,
      ...findSaleRoute([saleRow()]),
      'GET /api/sales/sale-7': ok({ sale }),
    });
    const { user } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });
    await user.click(screen.getByRole('button', { name: 'Return (Alt+T)' }));
    const dialog = await screen.findByRole('dialog', { name: 'Return items' });

    await user.type(within(dialog).getByRole('combobox'), 'inv-000007{Enter}');

    const saleReturn = await screen.findByRole('dialog', { name: 'Return items from INV-000007' });
    expect(within(saleReturn).getByText('Daal Mash')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Return items' })).not.toBeInTheDocument();
  });

  it('finds the sale of a scanned offline slip by its slip number', async () => {
    mockApi({
      ...routes,
      'GET /api/sales?page=1&search=OFF-K7Q2-000001': ok({
        sales: [{ ...saleRow(), offlineNo: 'OFF-K7Q2-000001' }],
        pagination: onePage(1),
      }),
      'GET /api/sales/sale-7': ok({ sale: { ...sale, offlineNo: 'OFF-K7Q2-000001' } }),
    });
    const { user } = renderApp('/pos');
    const { search } = await openReturn(user);

    await user.type(search, 'OFF-K7Q2-000001{Enter}');

    expect(
      await screen.findByRole('dialog', { name: 'Return items from INV-000007' }),
    ).toBeInTheDocument();
  });

  it.each([
    [[], 'No sale found for INV-000007.'],
    [[saleRow('voided')], 'INV-000007 was voided, so nothing on it can be returned.'],
  ])('explains a receipt that cannot be returned from', async (rows, message) => {
    mockApi({ ...routes, ...findSaleRoute(rows) });
    const { user } = renderApp('/pos');
    const { dialog, search } = await openReturn(user);

    await user.type(search, 'INV-000007{Enter}');

    expect(await within(dialog).findByText(message)).toBeInTheDocument();
  });

  it('says that a receipt scanned for a sale belongs in Return', async () => {
    mockApi({ ...signedInAs(testUser), ...catalogRoute([daal, biscuits]) });
    const { user } = renderApp('/pos');

    const search = await screen.findByRole('combobox', { name: 'Search products' });
    await user.type(search, 'INV-000007{Enter}');

    expect(
      await screen.findByText('INV-000007 is a receipt, not a product. A manager can take a return.'),
    ).toBeInTheDocument();
  });
});
