import { screen, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import {
  apiError,
  catalogRoute,
  daal,
  lastBody,
  ok,
  settings,
  signedInAs,
  superAdmin,
  toCatalogProduct,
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

const routes = {
  ...signedInAs(testUser),
  ...catalogRoute([daal, surf]),
};

// Scale label: prefix 27, Daal's scale code 01234, 1235 g, check digit 4.
const SCALE_LABEL = '2701234012354';
const scaleRoutes = {
  ...routes,
  'GET /api/settings': ok({
    settings: { ...settings, scaleBarcode: { ...settings.scaleBarcode, enabled: true } },
  }),
  ...catalogRoute([{ ...daal, scaleCode: 1234 }, surf]),
};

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
      paymentMethod: 'cash',
      paymentReference: null,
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
    // Without the tillCost permission the catalog has no cost to show.
    expect(screen.queryByLabelText('Cost and margin')).not.toBeInTheDocument();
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

  it('shows the promo saving on the cart line and on the receipt', async () => {
    const surfLine = (unitId, unitLabel, count, unitPrice, regularPrice) => ({
      id: `line-${unitId}`,
      productId: surf.id,
      name: surf.name,
      unitType: 'piece',
      unitId,
      unitLabel,
      barcode: null,
      count,
      quantity: count,
      unitPrice,
      regularPrice,
      lineTotal: unitPrice * count,
      returnedQuantity: 0,
    });
    const promoSale = ok(
      {
        sale: {
          ...saleCreated.body.data.sale,
          items: [
            surfLine('unit-promo', 'Promo', 2, 45000, 50000),
            surfLine('unit-regular', 'Regular', 1, 50000, null),
          ],
          subtotal: 140000,
          total: 140000,
          cashReceived: 140000,
        },
        stock: [{ productId: surf.id, shopQuantity: 47 }],
      },
      201,
    );
    mockApi({ ...routes, 'POST /api/sales': promoSale });
    const { user } = renderApp('/pos');

    const search = await screen.findByRole('combobox', { name: 'Search products' });
    await user.type(search, '8961000000028{Enter}');
    await user.type(search, '8961000000028{Enter}');
    await user.type(search, '8961000000011{Enter}');
    const cart = screen.getByRole('list', { name: 'Cart' });
    expect(within(cart).getByText('Promo · Rs 450 (Rs 50 off)')).toBeInTheDocument();
    expect(within(cart).getByText('Regular · Rs 500')).toBeInTheDocument();
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    await user.click(within(checkout).getByRole('button', { name: 'Exact' }));
    await user.click(within(checkout).getByRole('button', { name: /Complete sale/ }));

    const receipt = await screen.findByRole('dialog', { name: 'Sale complete' });
    expect(within(receipt).getAllByText(/^Offer:/).map((line) => line.textContent)).toEqual([
      'Offer: Rs 100 off',
    ]);
    expect(within(receipt).getByText('You saved Rs 100')).toBeInTheDocument();
  });

  it('adds the unit of a barcode left in the box when its result is clicked', async () => {
    mockApi(routes);
    const { user } = renderApp('/pos');
    const search = await screen.findByRole('combobox', { name: 'Search products' });

    // A scanner that sends no Enter leaves the code for the cashier to click.
    await user.type(search, '8961000000028');
    await user.click(await screen.findByRole('option', { name: /Excel Surf/ }));

    expect(screen.queryByRole('dialog', { name: 'Excel Surf' })).not.toBeInTheDocument();
    const cart = screen.getByRole('list', { name: 'Cart' });
    expect(within(cart).getByText('Promo · Rs 450 (Rs 50 off)')).toBeInTheDocument();

    await user.type(search, 'surf');
    await user.click(await screen.findByRole('option', { name: /Excel Surf/ }));
    expect(await screen.findByRole('dialog', { name: 'Excel Surf' })).toBeInTheDocument();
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

  /** Daal is short in the shop: 1 kg there, 2 kg in the cart. */
  const daalShortage = (warehouseAvailable) =>
    apiError(409, 'INSUFFICIENT_STOCK', 'Not enough stock', [
      {
        productId: daal.id,
        productName: 'Daal Mash',
        location: 'shop',
        requested: 2000,
        available: 1000,
        warehouseAvailable,
        shopOnly: false,
      },
    ]);

  async function completeShortSale(user) {
    await fillCart(user);
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    await user.click(within(checkout).getByRole('button', { name: 'Exact' }));
    await user.click(within(checkout).getByRole('button', { name: /Complete sale/ }));
    return checkout;
  }

  it('asks before taking from the warehouse, and sells once the cashier allows it', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/sales': (request) =>
        request.body.allowShortStock ? saleCreated : daalShortage(5000),
    });
    const { user } = renderApp('/pos');

    await completeShortSale(user);
    const dialog = await screen.findByRole('alertdialog', { name: 'Take from the warehouse?' });
    expect(
      within(dialog).getByText('Daal Mash: 1 kg from the shop, 1 kg from the warehouse.'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Take from warehouse' }));

    expect(await screen.findByRole('dialog', { name: 'Sale complete' })).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/sales')).toMatchObject({
      allowShortStock: true,
      expectedTotal: 145000,
    });
  });

  it('warns when even the warehouse is short, and keeps the cart on Cancel', async () => {
    const fetchMock = mockApi({ ...routes, 'POST /api/sales': daalShortage(400) });
    const { user } = renderApp('/pos');

    const checkout = await completeShortSale(user);
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Not enough stock, even in the warehouse',
    });
    expect(
      within(dialog).getByText(
        'Daal Mash: 1 kg from the shop, 1 kg from the warehouse, which has only 400 g. The warehouse stock goes to -600 g.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Sell anyway' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(
      within(checkout).getByText(
        'Not enough stock in the shop for the highlighted items. Change or remove them, or complete the sale again to take them from the warehouse.',
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Only 1 kg in the shop')).not.toHaveLength(0);
    expect(within(screen.getByRole('list', { name: 'Cart' })).getAllByRole('listitem')).toHaveLength(3);
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/sales')).toHaveLength(1);
  });

  it('checks a price with F6 without adding anything to the cart', async () => {
    mockApi(routes);
    const { user } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });

    await user.keyboard('{F6}');
    const dialog = await screen.findByRole('dialog', { name: 'Price check' });
    const search = within(dialog).getByRole('combobox', { name: 'Search products' });
    await user.type(search, '8961000000028{Enter}');

    const price = within(dialog).getByRole('region', { name: 'Price' });
    expect(price).toHaveTextContent('Excel Surf');
    expect(price).toHaveTextContent('50 pcs in shop');
    expect(within(price).getByText('Promo').closest('li')).toHaveClass('font-semibold');

    await user.type(search, 'nothing-here{Enter}');
    expect(within(dialog).getByText('No product found for “nothing-here”.')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Price check' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cart (0)' })).toBeInTheDocument();
  });

  it('highlights the unit of a barcode left in the price check box when its result is clicked', async () => {
    mockApi(routes);
    const { user } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });

    await user.keyboard('{F6}');
    const dialog = await screen.findByRole('dialog', { name: 'Price check' });
    const search = within(dialog).getByRole('combobox', { name: 'Search products' });
    await user.type(search, '8961000000028');
    await user.click(await within(dialog).findByRole('option', { name: /Excel Surf/ }));

    const price = within(dialog).getByRole('region', { name: 'Price' });
    expect(within(price).getByText('Promo').closest('li')).toHaveClass('font-semibold');
    expect(within(price).getByText('Regular').closest('li')).not.toHaveClass('font-semibold');
  });

  it('prices a typed weight in the price check', async () => {
    mockApi(routes);
    const { user } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });

    await user.keyboard('{F6}');
    const dialog = await screen.findByRole('dialog', { name: 'Price check' });
    await user.type(within(dialog).getByRole('combobox', { name: 'Search products' }), 'daal');
    await user.click(await within(dialog).findByRole('option', { name: /Daal Mash/ }));

    const price = within(dialog).getByRole('region', { name: 'Price' });
    expect(within(price).getByLabelText('Custom quantity price')).toHaveTextContent('-');
    await user.type(within(price).getByLabelText('Custom quantity'), '1.7');
    expect(within(price).getByLabelText('Custom quantity price')).toHaveTextContent('Rs 850');
  });

  it('sells the weight printed on a scale label at the rate', async () => {
    const fetchMock = mockApi({ ...scaleRoutes, 'POST /api/sales': saleCreated });
    const { user } = renderApp('/pos');
    const search = await screen.findByRole('combobox', { name: 'Search products' });

    await user.type(search, `${SCALE_LABEL}{Enter}`);

    const cart = screen.getByRole('list', { name: 'Cart' });
    expect(within(cart).getAllByRole('listitem')).toHaveLength(1);
    expect(cart).toHaveTextContent('Daal Mash');
    expect(cart).toHaveTextContent('1.235 kg');
    expect(cart).toHaveTextContent('Rs 617.50');
    const checkout = screen.getByRole('form', { name: 'Checkout' });

    await user.type(search, '2709999005000{Enter}');
    expect(await screen.findByText('No product has scale code 09999')).toBeInTheDocument();

    await user.click(within(checkout).getByRole('button', { name: 'Exact' }));
    await user.click(within(checkout).getByRole('button', { name: /Complete sale/ }));
    expect(await screen.findByRole('dialog', { name: 'Sale complete' })).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/sales').items).toEqual([
      { productId: daal.id, quantity: 1235 },
    ]);
  });

  it('shows the weight and price of a scale label in the price check', async () => {
    mockApi(scaleRoutes);
    const { user } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });

    await user.keyboard('{F6}');
    const dialog = await screen.findByRole('dialog', { name: 'Price check' });
    const search = within(dialog).getByRole('combobox', { name: 'Search products' });
    await user.type(search, `${SCALE_LABEL}{Enter}`);

    const price = within(dialog).getByRole('region', { name: 'Price' });
    expect(price).toHaveTextContent('Daal Mash');
    expect(within(price).getByLabelText('Custom quantity')).toHaveValue('1.235');
    expect(within(price).getByLabelText('Custom quantity price')).toHaveTextContent('Rs 617.50');

    await user.type(search, '2709999005000{Enter}');
    expect(within(dialog).getByText('No product has scale code 09999')).toBeInTheDocument();
  });

  it('opens the till for a super admin, with a way back to the app', async () => {
    mockApi({ ...routes, ...signedInAs(superAdmin) });
    renderApp('/pos');

    expect(await screen.findByRole('combobox', { name: 'Search products' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to app' })).toHaveAttribute('href', '/');
  });
});

describe('PosPage cost at the till', () => {
  // The catalog adds avgCost only for a user given the tillCost permission.
  const catalogWithCost = (products) => ({
    'GET /api/products/catalog': ok({
      products: products.map((product) => ({
        ...toCatalogProduct(product),
        avgCost: product.avgCost,
      })),
    }),
  });

  it('shows the cost of each line and the margin left after the discount', async () => {
    mockApi({ ...routes, ...catalogWithCost([daal, surf]) });
    const { user } = renderApp('/pos');

    await fillCart(user);
    const cart = screen.getByRole('list', { name: 'Cart' });
    expect(within(cart).getByRole('listitem', { name: 'Excel Surf' })).toHaveTextContent(
      'Cost Rs 400',
    );
    expect(within(cart).getByText('Cost Rs 200')).toBeInTheDocument();
    expect(within(cart).getByText('Cost Rs 600')).toBeInTheDocument();
    const costs = within(screen.getByLabelText('Cost and margin'));
    expect(costs.getByText('Rs 1,200')).toBeInTheDocument();
    expect(costs.getByText('Rs 250 (17.2%)')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Discount'), '50');
    expect(costs.getByText('Rs 200 (14.3%)')).toBeInTheDocument();
  });

  it('says when an item has no cost yet', async () => {
    mockApi({ ...routes, ...catalogWithCost([daal, { ...surf, avgCost: 0 }]) });
    const { user } = renderApp('/pos');

    const search = await screen.findByRole('combobox', { name: 'Search products' });
    await user.type(search, '8961000000028{Enter}');

    expect(await screen.findByText('Cost not known')).toBeInTheDocument();
    expect(
      within(screen.getByLabelText('Cost and margin')).getByText('Not known for every item'),
    ).toBeInTheDocument();
  });
});

describe('PosPage other payment methods', () => {
  const paidByJazzCash = ok(
    {
      sale: {
        ...saleCreated.body.data.sale,
        paymentMethod: 'jazzcash',
        paymentReference: 'TX-91',
        cashReceived: 0,
      },
      stock: saleCreated.body.data.stock,
    },
    201,
  );

  it('sells by JazzCash from the Other menu with a reference and prints it on the receipt', async () => {
    const fetchMock = mockApi({ ...routes, 'POST /api/sales': paidByJazzCash });
    const { user } = renderApp('/pos');

    await fillCart(user);
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    await user.click(within(checkout).getByRole('button', { name: 'Other' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'JazzCash',
      'Easypaisa',
      'Bank transfer',
      'Card',
    ]);
    await user.click(screen.getByRole('menuitem', { name: 'JazzCash' }));

    expect(within(checkout).getByText('Paid by JazzCash').nextSibling).toHaveTextContent('Rs 1,450');
    expect(within(checkout).queryByLabelText('Cash received (F4)')).not.toBeInTheDocument();
    expect(within(checkout).queryByRole('button', { name: 'Exact' })).not.toBeInTheDocument();
    expect(within(checkout).queryByText('Change')).not.toBeInTheDocument();
    await user.type(within(checkout).getByLabelText(/Reference/), ' TX-91 ');
    await user.keyboard('{F9}');

    const receipt = await screen.findByRole('dialog', { name: 'Sale complete' });
    expect(within(receipt).getByText('Paid by').nextSibling).toHaveTextContent(
      'JazzCash (Ref TX-91)',
    );
    expect(within(receipt).queryByText('Change')).not.toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/sales')).toEqual({
      clientRequestId: expect.any(String),
      items: expect.any(Array),
      discount: 0,
      paymentMethod: 'jazzcash',
      paymentReference: 'TX-91',
      expectedTotal: 145000,
    });
  });

  it('opens the menu with Alt+O and switches back to cash with the Cash button and F4', async () => {
    const fetchMock = mockApi({ ...routes, 'POST /api/sales': saleCreated });
    const { user } = renderApp('/pos');

    await fillCart(user);
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    await user.keyboard('{Alt>}o{/Alt}');
    await user.click(await screen.findByRole('menuitem', { name: 'Card' }));
    expect(within(checkout).getByText('Paid by Card')).toBeInTheDocument();
    await user.click(within(checkout).getByRole('button', { name: 'Cash' }));
    expect(within(checkout).getByLabelText('Cash received (F4)')).toBeInTheDocument();

    await user.click(within(checkout).getByRole('button', { name: 'Other' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Bank transfer' }));
    await user.keyboard('{F4}');
    expect(within(checkout).getByLabelText('Cash received (F4)')).toHaveFocus();
    await user.keyboard('2000');
    await user.keyboard('{F9}');

    expect(await screen.findByRole('dialog', { name: 'Sale complete' })).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/sales')).not.toHaveProperty('paymentMethod');
    expect(lastBody(fetchMock, 'POST', '/api/sales')).toMatchObject({ cashReceived: 200000 });
  });
});
