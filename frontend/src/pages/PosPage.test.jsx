import { screen, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import {
  apiError,
  catalogRoute,
  daal,
  lastBody,
  ok,
  signedInAs,
  superAdmin,
} from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

/** Excel Surf at Rs 500 a piece, with a regular barcode and a discounted promo barcode. */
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
  stock: { warehouse: { quantity: 0, lowStockThreshold: 0 }, shop: { quantity: 50, lowStockThreshold: 0 } },
};

const routes = { ...signedInAs(testUser), ...catalogRoute([daal, surf]) };

const saleCreated = ok(
  {
    sale: {
      id: 'sale-1',
      invoiceNo: 'INV-000001',
      cashier: { id: testUser.id, name: testUser.name },
      items: [],
      subtotal: 145000,
      discount: 0,
      roundOff: 0,
      total: 145000,
      cashReceived: 145000,
      change: 0,
      status: 'completed',
      void: null,
      returns: [],
      createdAt: '2026-12-01T06:00:00.000Z',
    },
    stock: [
      { productId: surf.id, shopQuantity: 49 },
      { productId: daal.id, shopQuantity: 1000 },
    ],
  },
  201,
);

async function fillCart(user) {
  const search = await screen.findByRole('combobox', { name: 'Search products' });
  // A promo barcode adds that unit at its own price.
  await user.type(search, '8961000000028{Enter}');

  await user.type(search, 'daal');
  await user.click(await screen.findByRole('option', { name: /Daal Mash/ }));
  let dialog = await screen.findByRole('dialog', { name: 'Daal Mash' });
  await user.click(within(dialog).getByRole('button', { name: /500 g/ }));

  await user.type(search, 'daal');
  await user.click(await screen.findByRole('option', { name: /Daal Mash/ }));
  dialog = await screen.findByRole('dialog', { name: 'Daal Mash' });
  await user.type(within(dialog).getByLabelText('Custom quantity'), '1.5');
  expect(within(dialog).getByRole('status', { name: 'Custom quantity price' })).toHaveTextContent(
    'Rs 750',
  );
  await user.click(within(dialog).getByRole('button', { name: 'Add to cart' }));
}

describe('PosPage', () => {
  it('sells a promo unit, a 500 g unit and a custom weight', async () => {
    const print = jest.spyOn(window, 'print').mockImplementation(() => {});
    const fetchMock = mockApi({ ...routes, 'POST /api/sales': saleCreated });
    const { user } = renderApp('/pos');

    await fillCart(user);
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    expect(within(checkout).getByText('Rs 1,450', { selector: 'output' })).toBeInTheDocument();
    await user.click(within(checkout).getByRole('button', { name: 'Exact' }));
    await user.click(within(checkout).getByRole('button', { name: /Complete sale/ }));

    expect(await screen.findByRole('dialog', { name: 'Sale complete' })).toBeInTheDocument();
    expect(print).not.toHaveBeenCalled();
    expect(lastBody(fetchMock, 'POST', '/api/sales')).toEqual({
      clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      items: [
        { productId: surf.id, unitId: 'unit-promo', count: 1 },
        { productId: daal.id, unitId: 'unit-500g', count: 1 },
        { productId: daal.id, quantity: 1500 },
      ],
      discount: 0,
      cashReceived: 145000,
      expectedTotal: 145000,
    });
  });

  it('takes the exact amount when cash is empty, and F8 completes and prints', async () => {
    let printedText = null;
    const print = jest.spyOn(window, 'print').mockImplementation(() => {
      printedText = document.querySelector('.print-area')?.textContent;
    });
    const fetchMock = mockApi({ ...routes, 'POST /api/sales': saleCreated });
    const { user } = renderApp('/pos');

    await fillCart(user);
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    expect(within(checkout).getByRole('button', { name: /Complete & print/ })).toBeEnabled();
    await user.keyboard('{F8}');

    expect(await screen.findByRole('dialog', { name: 'Sale complete' })).toBeInTheDocument();
    expect(print).toHaveBeenCalledTimes(1);
    // The receipt is already in the print area when the print dialog opens.
    expect(printedText).toContain('INV-000001');
    expect(lastBody(fetchMock, 'POST', '/api/sales')).toMatchObject({
      cashReceived: 145000,
      expectedTotal: 145000,
    });
  });

  it('keeps both sale buttons off while the cash is short', async () => {
    mockApi(routes);
    const { user } = renderApp('/pos');

    await fillCart(user);
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    await user.type(within(checkout).getByLabelText('Cash received (F4)'), '1000');

    expect(within(checkout).getByText('Short by')).toBeInTheDocument();
    expect(within(checkout).getByRole('button', { name: /Complete sale/ })).toBeDisabled();
    expect(within(checkout).getByRole('button', { name: /Complete & print/ })).toBeDisabled();
  });

  it('keeps the cart and explains when the shop is short of stock', async () => {
    mockApi({
      ...routes,
      'POST /api/sales': apiError(409, 'INSUFFICIENT_STOCK', 'Not enough stock', [
        { productId: daal.id, location: 'shop', available: 1000 },
      ]),
    });
    const { user } = renderApp('/pos');

    await fillCart(user);
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    await user.click(within(checkout).getByRole('button', { name: 'Exact' }));
    await user.click(within(checkout).getByRole('button', { name: /Complete sale/ }));

    expect(
      await within(checkout).findByText(
        'Not enough stock in the shop for the highlighted items. Change or remove them.',
      ),
    ).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Cart' })).getAllByRole('listitem')).toHaveLength(3);
  });

  it('opens the till for a super admin, with a way back to the app', async () => {
    mockApi({ ...routes, ...signedInAs(superAdmin) });
    renderApp('/pos');

    expect(await screen.findByRole('combobox', { name: 'Search products' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to app' })).toHaveAttribute('href', '/');
  });
});
