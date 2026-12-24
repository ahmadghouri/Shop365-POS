import { screen, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import {
  apiError,
  catalogRoute,
  daal,
  findSaleDone,
  lastBody,
  ok,
  onePage,
  printLastReceipt,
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

    expect(await findSaleDone()).toBeInTheDocument();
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
      allowShortStock: true,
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

    await findSaleDone();
    const receipt = await printLastReceipt(user);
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

  it('adds the unit of an extra barcode, like its main one', async () => {
    const withExtra = {
      ...surf,
      units: [surf.units[0], { ...surf.units[1], extraBarcodes: ['8961000000035'] }],
    };
    mockApi({ ...routes, ...catalogRoute([daal, withExtra]) });
    const { user } = renderApp('/pos');
    const search = await screen.findByRole('combobox', { name: 'Search products' });

    await user.type(search, '8961000000035{Enter}');

    const cart = screen.getByRole('list', { name: 'Cart' });
    expect(await within(cart).findByText('Promo · Rs 450 (Rs 50 off)')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Excel Surf' })).not.toBeInTheDocument();

    await user.keyboard('{F8}');
    const list = await screen.findByRole('dialog', { name: 'Product list' });
    await user.type(within(list).getByRole('combobox'), '00000035');
    expect(within(list).getAllByRole('option').map((option) => option.textContent)).toEqual([
      expect.stringContaining('Excel Surf'),
    ]);
  });

  it('takes a scan into the search box after a click elsewhere, without F2', async () => {
    mockApi(routes);
    const { user } = renderApp('/pos');
    const search = await screen.findByRole('combobox', { name: 'Search products' });
    expect(search).toHaveFocus();

    await user.click(document.body);
    expect(search).not.toHaveFocus();
    await user.keyboard('8961000000028{Enter}');

    expect(search).toHaveFocus();
    const cart = screen.getByRole('list', { name: 'Cart' });
    expect(await within(cart).findByText('Promo · Rs 450 (Rs 50 off)')).toBeInTheDocument();
  });

  it('changes the quantity of the last scanned item with F10, then goes back to the search box', async () => {
    mockApi(routes);
    const { user } = renderApp('/pos');
    const search = await screen.findByRole('combobox', { name: 'Search products' });

    await user.keyboard('{F10}');
    expect(await screen.findByText(/Scan an item first, then press F10/)).toBeInTheDocument();

    await user.type(search, '8961000000028{Enter}');
    await user.keyboard('{F10}');
    const count = screen.getByLabelText('Count of Excel Surf');
    expect(count).toHaveFocus();
    await user.keyboard('3{Enter}');

    expect(screen.getByLabelText('Count of Excel Surf')).toHaveValue('3');
    expect(search).toHaveFocus();
  });

  it('shows the bill just sold with Ctrl+P', async () => {
    mockApi({ ...routes, 'POST /api/sales': saleCreated });
    const { user } = renderApp('/pos');
    await fillCart(user);
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    await user.click(within(checkout).getByRole('button', { name: 'Exact' }));
    await user.keyboard('{F9}');
    await findSaleDone();

    await user.keyboard('{Control>}p{/Control}');
    const bill = await screen.findByRole('dialog', { name: 'Previous bill' });
    expect(bill).toHaveTextContent('INV-000001');
    expect(within(bill).getByRole('button', { name: 'Print receipt' })).toBeInTheDocument();
  });

  it('loads the newest till sale of this user with Ctrl+P after a reload', async () => {
    const { sale } = saleCreated.body.data;
    mockApi({
      ...routes,
      [`GET /api/sales?page=1&limit=1&cashierId=${testUser.id}&channel=till`]: ok({
        sales: [{ id: sale.id, invoiceNo: sale.invoiceNo }],
        pagination: onePage(1),
      }),
      [`GET /api/sales/${sale.id}`]: ok({ sale }),
    });
    const { user } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });

    await user.keyboard('{Control>}p{/Control}');
    const bill = await screen.findByRole('dialog', { name: 'Previous bill' });
    expect(bill).toHaveTextContent('INV-000001');
  });

  it('says so when Ctrl+P finds no previous bill', async () => {
    mockApi({
      ...routes,
      [`GET /api/sales?page=1&limit=1&cashierId=${testUser.id}&channel=till`]: ok({
        sales: [],
        pagination: onePage(0),
      }),
    });
    const { user } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });

    await user.keyboard('{Control>}p{/Control}');
    expect(await screen.findByText('There is no previous bill yet.')).toBeInTheDocument();
  });

  it('lists the products with F8 and adds the one picked', async () => {
    mockApi(routes);
    const { user } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });

    await user.keyboard('{F8}');
    const dialog = await screen.findByRole('dialog', { name: 'Product list' });
    expect(within(dialog).getAllByRole('option').map((option) => option.textContent)).toEqual([
      expect.stringContaining('Daal Mash'),
      expect.stringContaining('Excel Surf'),
    ]);
    expect(within(dialog).getByText('2 products')).toBeInTheDocument();

    await user.type(within(dialog).getByRole('combobox', { name: 'Filter products' }), 'surf');
    expect(within(dialog).getAllByRole('option')).toHaveLength(1);
    await user.click(within(dialog).getByRole('option', { name: /Excel Surf/ }));

    expect(screen.queryByRole('dialog', { name: 'Product list' })).not.toBeInTheDocument();
    expect(await screen.findByRole('dialog', { name: 'Excel Surf' })).toBeInTheDocument();
  });

  it('loads the product details and the shop stock apart and puts them together', async () => {
    const split = catalogRoute([daal, surf]);
    // Surf was added after the stock was read, so it has no stock row yet.
    const stock = split['GET /api/products/catalog/stock'].body.data.stock;
    const fetchMock = mockApi({
      ...routes,
      ...split,
      'GET /api/products/catalog/stock': ok({
        stock: [{ ...stock[0], shopQuantity: 1250 }],
      }),
    });
    const { user } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });

    await user.keyboard('{F8}');
    const dialog = await screen.findByRole('dialog', { name: 'Product list' });
    const [daalRow, surfRow] = within(dialog).getAllByRole('option');
    expect(daalRow).toHaveTextContent('1.25 kg in shop');
    expect(surfRow).toHaveTextContent('0 pcs in shop');
    const urls = fetchMock.mock.calls.map(([url]) => url);
    expect(urls).toContain('/api/products/catalog/details');
    expect(urls).not.toContain('/api/products/catalog');
  });

  it('keeps typing in the cash box instead of the search box', async () => {
    mockApi(routes);
    const { user } = renderApp('/pos');
    const search = await screen.findByRole('combobox', { name: 'Search products' });
    await user.type(search, '8961000000028{Enter}');
    const cash = screen.getByLabelText('Cash received (F4)');

    await user.click(cash);
    await user.keyboard('500');

    expect(cash).toHaveValue('500');
    expect(search).toHaveValue('');
  });

  it('adds a single-pack piece product directly without opening the unit dialog', async () => {
    const attaBag = {
      ...surf,
      id: 'product-atta-bag',
      name: 'Atta 50 kg bag',
      units: [{ id: 'unit-bag', label: 'Bag', quantity: 1, price: 560000 }],
      stock: { warehouse: { quantity: 0 }, shop: { quantity: 0 } },
    };
    mockApi({
      ...routes,
      ...catalogRoute([attaBag]),
    });
    const { user } = renderApp('/pos');
    const search = await screen.findByRole('combobox', { name: 'Search products' });

    await user.type(search, 'Atta 50 kg bag');
    await user.click(await screen.findByRole('option', { name: /Atta 50 kg bag/ }));

    expect(screen.queryByRole('dialog', { name: 'Atta 50 kg bag' })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Cart' })).getByText('Bag · Rs 5,600'),
    ).toBeInTheDocument();
  });

  it('takes the exact amount when cash is empty, and Alt+Enter completes and prints', async () => {
    let printedText = null;
    const print = jest.spyOn(window, 'print').mockImplementation(() => {
      printedText = document.querySelector('.print-area')?.textContent;
    });
    const fetchMock = mockApi({ ...routes, 'POST /api/sales': saleCreated });
    const { user } = renderApp('/pos');

    await fillCart(user);
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    expect(within(checkout).getByRole('button', { name: /Complete & print/ })).toBeEnabled();
    await user.keyboard('{Alt>}{Enter}{/Alt}');

    expect(await findSaleDone()).toBeInTheDocument();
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

  it('sells from the warehouse without asking when shop stock is short', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/sales': (request) =>
        request.body.allowShortStock ? saleCreated : daalShortage(5000),
    });
    const { user } = renderApp('/pos');

    await completeShortSale(user);
    expect(await findSaleDone()).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    // One request: the till allows short stock up front instead of after a refusal.
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/sales')).toHaveLength(1);
    expect(lastBody(fetchMock, 'POST', '/api/sales')).toMatchObject({
      allowShortStock: true,
      expectedTotal: 145000,
    });
  });

  it('sells even when total stock is short, without asking', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/sales': (request) =>
        request.body.allowShortStock ? saleCreated : daalShortage(400),
    });
    const { user } = renderApp('/pos');

    await completeShortSale(user);
    expect(await findSaleDone()).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    // One request: the till allows short stock up front instead of after a refusal.
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/sales')).toHaveLength(1);
    expect(lastBody(fetchMock, 'POST', '/api/sales')).toMatchObject({
      allowShortStock: true,
      expectedTotal: 145000,
    });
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
    expect(await findSaleDone()).toBeInTheDocument();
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
  const catalogWithCost = (products) =>
    catalogRoute(products, (product) => ({
      ...toCatalogProduct(product),
      avgCost: product.avgCost,
    }));

  it('shows no cost in the cart or the checkout', async () => {
    mockApi({ ...routes, ...catalogWithCost([daal, surf]) });
    const { user } = renderApp('/pos');

    await fillCart(user);

    expect(screen.queryByText(/^Cost /)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Cost and margin')).not.toBeInTheDocument();
  });

  async function priceCheckSurf(user) {
    await screen.findByRole('combobox', { name: 'Search products' });
    await user.keyboard('{F6}');
    const dialog = await screen.findByRole('dialog', { name: 'Price check' });
    await user.type(within(dialog).getByRole('combobox', { name: 'Search products' }), '8961000000028{Enter}');
    return dialog;
  }

  it('shows only the cost in Price check, while F7 is held down', async () => {
    mockApi({ ...routes, ...catalogWithCost([daal, surf]) });
    const { user } = renderApp('/pos');
    const dialog = await priceCheckSurf(user);
    expect(within(dialog).queryByLabelText('Cost')).not.toBeInTheDocument();

    await user.keyboard('{F7>}');
    expect(within(dialog).getByLabelText('Cost')).toHaveTextContent('Cost Rs 400');
    expect(within(dialog).queryByText(/Margin/)).not.toBeInTheDocument();
    await user.keyboard('{/F7}');

    expect(within(dialog).queryByLabelText('Cost')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /cost/i })).not.toBeInTheDocument();
  });

  it('stops the owner from discounting an item or the bill below its cost', async () => {
    // The promo surf sells at Rs 450 and costs Rs 400.
    mockApi({ ...routes, ...signedInAs(superAdmin), ...catalogWithCost([daal, surf]) });
    const { user } = renderApp('/pos');
    const search = await screen.findByRole('combobox', { name: 'Search products' });
    await user.type(search, '8961000000028{Enter}');

    await user.click(screen.getByRole('button', { name: 'Discount on Excel Surf' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discount on Excel Surf' });
    await user.type(within(dialog).getByLabelText('Discount'), '60');
    expect(within(dialog).getByText('This takes the item below its cost. Give less.')).toBeInTheDocument();
    await user.keyboard('{Escape}');

    const checkout = screen.getByRole('form', { name: 'Checkout' });
    await user.type(within(checkout).getByLabelText('Discount'), '60');
    expect(within(checkout).getByText('This takes the bill below its cost. Give less.')).toBeInTheDocument();
    await user.clear(within(checkout).getByLabelText('Discount'));
    await user.type(within(checkout).getByLabelText('Discount'), '50');
    expect(within(checkout).queryByText(/below its cost/)).not.toBeInTheDocument();
  });

  it("highlights the item when the server finds a discount below a cost the till does not know", async () => {
    mockApi({
      ...routes,
      'GET /api/settings': ok({ settings: { ...settings, maxCashierDiscountPercent: 100 } }),
      'POST /api/sales': apiError(400, 'DISCOUNT_BELOW_COST', 'The discount on Excel Surf takes it below its cost. Give less.', [
        { productId: surf.id },
      ]),
    });
    const { user } = renderApp('/pos');
    const search = await screen.findByRole('combobox', { name: 'Search products' });
    await user.type(search, '8961000000028{Enter}');
    await user.click(screen.getByRole('button', { name: 'Discount on Excel Surf' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discount on Excel Surf' });
    await user.type(within(dialog).getByLabelText('Discount'), '100');
    await user.click(within(dialog).getByRole('button', { name: 'Apply' }));

    const checkout = screen.getByRole('form', { name: 'Checkout' });
    await user.click(within(checkout).getByRole('button', { name: 'Exact' }));
    await user.click(within(checkout).getByRole('button', { name: /Complete sale/ }));

    expect(
      await screen.findByText('The discount on Excel Surf takes it below its cost. Give less.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'Excel Surf' })).toHaveTextContent(
      'The discount takes it below its cost',
    );
  });

  it('says when the cost is not known yet', async () => {
    mockApi({ ...routes, ...catalogWithCost([daal, { ...surf, avgCost: 0 }]) });
    const { user } = renderApp('/pos');
    const dialog = await priceCheckSurf(user);

    await user.keyboard('{F7>}');

    expect(within(dialog).getByLabelText('Cost')).toHaveTextContent('Cost not known yet');
  });

  it('has no cost at all without the cost permission', async () => {
    mockApi(routes);
    const { user } = renderApp('/pos');
    const dialog = await priceCheckSurf(user);

    await user.keyboard('{F7>}');

    expect(within(dialog).queryByLabelText('Cost')).not.toBeInTheDocument();
  });
});

describe('PosPage item discount', () => {
  async function openSurfDiscount(user) {
    const search = await screen.findByRole('combobox', { name: 'Search products' });
    // The promo unit, Rs 450.
    await user.type(search, '8961000000028{Enter}');
    const cart = screen.getByRole('list', { name: 'Cart' });
    await user.click(within(cart).getByRole('button', { name: 'Discount on Excel Surf' }));
    return screen.findByRole('dialog', { name: 'Discount on Excel Surf' });
  }

  it('lets a cashier give up to the shop limit off one item and sends it with the line', async () => {
    const fetchMock = mockApi({ ...routes, 'POST /api/sales': saleCreated });
    const { user } = renderApp('/pos');

    const dialog = await openSurfDiscount(user);
    expect(within(dialog).getByText(/You can give at most 5% \(Rs 22\.50\)/)).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Discount'), '30');
    expect(
      within(dialog).getByText('Cashiers can give at most 5% (Rs 22.50) off this item. Ask a manager for more.'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Apply' }));
    expect(screen.getByRole('dialog', { name: 'Discount on Excel Surf' })).toBeInTheDocument();

    await user.clear(within(dialog).getByLabelText('Discount'));
    await user.type(within(dialog).getByLabelText('Discount'), '20');
    await user.click(within(dialog).getByRole('button', { name: 'Apply' }));

    const line = screen.getByRole('listitem', { name: 'Excel Surf' });
    expect(line).toHaveTextContent('Discount Rs 20, was Rs 450');
    expect(line).toHaveTextContent('Rs 430');
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    expect(within(checkout).getByText('Rs 430', { selector: 'output' })).toBeInTheDocument();
    await user.click(within(checkout).getByRole('button', { name: 'Exact' }));
    await user.click(within(checkout).getByRole('button', { name: /Complete sale/ }));

    await findSaleDone();
    expect(lastBody(fetchMock, 'POST', '/api/sales').items).toEqual([
      { productId: surf.id, unitId: 'unit-promo', count: 1, discount: 2000 },
    ]);
  });

  it('lets the owner take an item down to 0, and blocks the sale when a count cut makes it too much', async () => {
    mockApi({ ...routes, ...signedInAs(superAdmin) });
    const { user } = renderApp('/pos');

    const search = await screen.findByRole('combobox', { name: 'Search products' });
    await user.type(search, '8961000000028{Enter}');
    const dialog = await openSurfDiscount(user);
    expect(within(dialog).queryByText(/You can give at most/)).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Discount'), '900');
    await user.click(within(dialog).getByRole('button', { name: 'Apply' }));
    expect(screen.getByRole('listitem', { name: 'Excel Surf' })).toHaveTextContent('Rs 0');

    await user.click(screen.getByRole('button', { name: 'Decrease Excel Surf' }));

    expect(
      screen.getByText('The discount is more than the price of this item.'),
    ).toBeInTheDocument();
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    expect(within(checkout).getByRole('button', { name: /Complete sale/ })).toBeDisabled();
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

    await findSaleDone();
    const receipt = await printLastReceipt(user);
    expect(within(receipt).getByText('Paid by').nextSibling).toHaveTextContent(
      'JazzCash (Ref TX-91)',
    );
    expect(within(receipt).queryByText('Balance')).not.toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/sales')).toEqual({
      clientRequestId: expect.any(String),
      items: expect.any(Array),
      discount: 0,
      paymentMethod: 'jazzcash',
      paymentReference: 'TX-91',
      expectedTotal: 145000,
      allowShortStock: true,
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

    expect(await findSaleDone()).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/sales')).not.toHaveProperty('paymentMethod');
    expect(lastBody(fetchMock, 'POST', '/api/sales')).toMatchObject({ cashReceived: 200000 });
  });
});
