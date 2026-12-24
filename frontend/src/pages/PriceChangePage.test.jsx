import { screen, within } from '@testing-library/react';
import { mockApi, networkDown, permissionsWith, testUser } from '@/test/mock-api';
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

const PAGE = '/products/price-change';
const EMPTY_LIST = 'Scan a barcode or search a product to add it with all its units.';
const PRICE_ERROR = 'Enter a price from Rs 0.01 to Rs 100,000.';
const STORAGE_KEY = `price-change-list:${manager.id}`;
const routes = { ...signedInAs(manager), ...catalogRoute([daal, biscuits]) };

// A replayed request id answers 200 with the same body.
const created = (count, status = 201) =>
  ok(
    {
      priceChange: {
        id: 'price-change-1',
        number: 'PCH-000001',
        items: Array.from({ length: count }, () => ({})),
        createdBy: { id: manager.id, name: manager.name },
        createdAt: '2026-12-15T05:00:00.000Z',
      },
      products: [],
    },
    status,
  );

async function openPage(extraRoutes = {}) {
  const fetchMock = mockApi({ ...routes, ...extraRoutes });
  const utils = renderApp(PAGE);
  expect(await screen.findByRole('heading', { name: 'Price change' })).toBeInTheDocument();
  return { fetchMock, ...utils };
}

const search = () => screen.getByRole('combobox', { name: 'Search products' });
const priceInput = (label) => screen.getByLabelText(`New price of ${label}`);
const rowOf = (label) => priceInput(label).closest('tr');
const updateButton = () => screen.getByRole('button', { name: /^Update \d+ prices?$/ });

async function addByName(user, name) {
  await user.type(search(), name);
  await user.click(await screen.findByRole('option', { name: new RegExp(name) }));
}

// Waits for the catalog result, then presses Enter as a USB scanner does.
async function scan(user, barcode) {
  await user.type(search(), barcode);
  await screen.findByRole('option');
  await user.keyboard('{Enter}');
}

async function confirmUpdate(user, title) {
  await user.click(updateButton());
  const dialog = await screen.findByRole('alertdialog', { name: title });
  expect(
    within(dialog).getByText('The new prices apply at the till straight away.'),
  ).toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: 'Update prices' }));
}

const postedBodies = (fetchMock) =>
  fetchMock.mock.calls
    .filter(([url]) => url === '/api/products/price-changes')
    .map(([, options]) => JSON.parse(options.body));

describe('PriceChangePage', () => {
  it('adds a product by name with all its units, and one unit by scanning or typing its barcode', async () => {
    const { user } = await openPage();
    expect(screen.getByText(EMPTY_LIST)).toBeInTheDocument();

    // Picked by name: its own price and its 500 g unit, at once.
    await addByName(user, 'Daal Mash');
    expect(priceInput('Daal Mash per kg')).toHaveFocus();
    expect(within(rowOf('Daal Mash per kg')).getByText('per kg')).toBeInTheDocument();
    expect(within(rowOf('Daal Mash per kg')).getByText('Rs 500')).toBeInTheDocument();
    expect(within(rowOf('Daal Mash · 500 g')).getByText('2000000000015')).toBeInTheDocument();
    expect(within(rowOf('Daal Mash · 500 g')).getByText('Rs 250')).toBeInTheDocument();

    await scan(user, '8964000000017');
    expect(priceInput('Biscuits · Box of 8')).toHaveFocus();
    const box = rowOf('Biscuits · Box of 8');
    expect(within(box).getByText('Box of 8')).toBeInTheDocument();
    expect(within(box).getByText('8964000000017')).toBeInTheDocument();
    expect(within(box).getByText('Rs 400')).toBeInTheDocument();

    // Typing a listed unit's barcode finds its row instead of adding it again.
    await user.type(search(), '2000000000015');
    await user.click(await screen.findByRole('option', { name: /Daal Mash/ }));
    expect(priceInput('Daal Mash · 500 g')).toHaveFocus();

    // New rows go on top; a product's rows keep their order.
    expect(
      screen.getAllByRole('textbox', { name: /^New price of/ }).map((input) => input.id),
    ).toEqual([
      `new-price-${biscuits.id}:unit-box`,
      `new-price-${daal.id}:`,
      `new-price-${daal.id}:unit-500g`,
    ]);
    expect(screen.queryByText(EMPTY_LIST)).not.toBeInTheDocument();
  });

  it("lists a single item's barcode as its own price and a promo barcode as the promo's", async () => {
    const surf = {
      ...biscuits,
      id: 'product-surf',
      name: 'Excel Surf',
      salePrice: 50000,
      units: [
        { id: 'unit-regular', label: 'Regular', quantity: 1, barcode: '8961000000011', priceOverride: null, price: 50000 },
        { id: 'unit-promo', label: 'Promo', quantity: 1, barcode: '8961000000028', priceOverride: 45000, price: 45000 },
      ],
    };
    const { user } = await openPage(catalogRoute([surf]));

    await scan(user, '8961000000011');
    const own = rowOf('Excel Surf per piece');
    expect(within(own).getByText('8961000000011')).toBeInTheDocument();
    expect(within(own).getByText('Rs 500')).toBeInTheDocument();
    await scan(user, '8961000000028');
    expect(within(rowOf('Excel Surf · Promo')).getByText('Rs 450')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove Excel Surf per piece' }));
    // Picked by name, its own price shows the barcode of the single item sold at it.
    await addByName(user, 'Excel Surf');
    expect(
      within(rowOf('Excel Surf per piece')).getByText('8961000000011'),
    ).toBeInTheDocument();

    await user.type(priceInput('Excel Surf per piece'), '550');
    // The promo has its own price, so a new sale price leaves it alone.
    expect(screen.queryByText(/^Also changes/)).not.toBeInTheDocument();
  });

  it('finds a listed item again, shows changes and auto unit prices, removes a row', async () => {
    const { user } = await openPage();

    await addByName(user, 'Daal Mash');
    await user.type(priceInput('Daal Mash per kg'), '550');
    expect(within(rowOf('Daal Mash per kg')).getByText('+Rs 50 (+10%)')).toBeInTheDocument();
    expect(
      within(rowOf('Daal Mash per kg')).getByText('Also changes: 500 g Rs 250 → Rs 275'),
    ).toBeInTheDocument();

    await addByName(user, 'Biscuits');
    await user.type(priceInput('Biscuits per piece'), '45');
    expect(within(rowOf('Biscuits per piece')).getByText('−Rs 5 (−10%)')).toBeInTheDocument();
    await user.clear(priceInput('Biscuits per piece'));
    await user.type(priceInput('Biscuits per piece'), '50');
    expect(rowOf('Biscuits per piece').cells[4]).toHaveTextContent(/^$/);

    // Found again: not added twice, but highlighted and focused with its typed price.
    await addByName(user, 'Daal Mash');
    expect(screen.getAllByLabelText('New price of Daal Mash per kg')).toHaveLength(1);
    expect(priceInput('Daal Mash per kg')).toHaveFocus();
    expect(priceInput('Daal Mash per kg')).toHaveValue('550');
    expect(rowOf('Daal Mash per kg')).toHaveAttribute('data-state', 'selected');

    // A unit given its own new price no longer follows the sale price.
    await scan(user, '2000000000015');
    await user.type(priceInput('Daal Mash · 500 g'), '260');
    expect(within(rowOf('Daal Mash per kg')).queryByText(/Also changes/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove Daal Mash per kg' }));
    expect(screen.queryByLabelText('New price of Daal Mash per kg')).not.toBeInTheDocument();
    expect(priceInput('Daal Mash · 500 g')).toBeInTheDocument();
  });

  it('counts changed prices, blocks invalid ones and sends only the changed ones', async () => {
    const { user, fetchMock } = await openPage({
      'POST /api/products/price-changes': created(2),
    });
    expect(updateButton()).toHaveTextContent('Update 0 prices');
    expect(updateButton()).toBeDisabled();

    await addByName(user, 'Daal Mash');
    expect(updateButton()).toBeDisabled();
    // Not an amount, then an amount the server does not take.
    for (const text of ['5.5.0', '0', '100001']) {
      await user.clear(priceInput('Daal Mash per kg'));
      await user.type(priceInput('Daal Mash per kg'), text);
      expect(screen.getByText(PRICE_ERROR)).toBeInTheDocument();
      expect(priceInput('Daal Mash per kg')).toHaveAttribute('aria-invalid', 'true');
      expect(updateButton()).toBeDisabled();
    }
    await user.clear(priceInput('Daal Mash per kg'));
    await user.type(priceInput('Daal Mash per kg'), '550');
    expect(screen.queryByText(PRICE_ERROR)).not.toBeInTheDocument();
    expect(updateButton()).toHaveTextContent('Update 1 price');
    expect(updateButton()).toBeEnabled();

    // Left empty, or the same as now: not counted and not sent.
    await addByName(user, 'Biscuits');
    await user.type(priceInput('Biscuits per piece'), '50');
    await scan(user, '2000000000015');
    await scan(user, '8964000000017');
    await user.type(priceInput('Biscuits · Box of 8'), '420');
    expect(updateButton()).toHaveTextContent('Update 2 prices');

    await confirmUpdate(user, 'Update 2 prices?');

    expect(await screen.findByText('Updated 2 prices (PCH-000001).')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/products/price-changes')).toEqual({
      clientRequestId: expect.any(String),
      items: [
        { productId: biscuits.id, unitId: 'unit-box', price: 42000, expectedPrice: 40000 },
        { productId: daal.id, unitId: null, price: 55000, expectedPrice: 50000 },
      ],
    });
    expect(screen.getByText(EMPTY_LIST)).toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    // The till's catalog loads again with the new prices.
    expect(
      fetchMock.mock.calls.filter(([url]) => url === '/api/products/catalog/details'),
    ).toHaveLength(2);
  });

  it('takes the server price of rows someone else changed, keeping the typed ones', async () => {
    const { user } = await openPage({
      'POST /api/products/price-changes': apiError(
        409,
        'PRICES_CHANGED',
        'Some prices were changed by someone else.',
        [{ productId: daal.id, unitId: null, currentPrice: 52000 }],
      ),
    });
    await addByName(user, 'Daal Mash');
    await user.type(priceInput('Daal Mash per kg'), '550');
    await scan(user, '8964000000017');
    await user.type(priceInput('Biscuits · Box of 8'), '420');

    await confirmUpdate(user, 'Update 2 prices?');

    expect(
      await screen.findByText('Some prices were changed by someone else.'),
    ).toBeInTheDocument();
    const daalRow = rowOf('Daal Mash per kg');
    expect(
      within(daalRow).getByText('Price changed by someone else. Check and update again.'),
    ).toBeInTheDocument();
    expect(within(daalRow).getByText('Rs 520')).toBeInTheDocument();
    expect(within(daalRow).getByText('+Rs 30 (+5.8%)')).toBeInTheDocument();
    expect(priceInput('Daal Mash per kg')).toHaveValue('550');
    expect(
      within(rowOf('Biscuits · Box of 8')).queryByText(/Price changed by someone else/),
    ).not.toBeInTheDocument();
    expect(priceInput('Biscuits · Box of 8')).toHaveValue('420');
  });

  it('sends the same request id again after a network error', async () => {
    let attempts = 0;
    const { user, fetchMock } = await openPage({
      'POST /api/products/price-changes': () => {
        attempts += 1;
        // The first update reached the server, so the retry is a replay.
        return attempts === 1 ? networkDown() : created(1, 200);
      },
    });
    await addByName(user, 'Daal Mash');
    await user.type(priceInput('Daal Mash per kg'), '550');

    await confirmUpdate(user, 'Update 1 price?');
    expect(
      await screen.findByText('Unable to reach the server. Check your connection.'),
    ).toBeInTheDocument();
    expect(priceInput('Daal Mash per kg')).toHaveValue('550');

    await confirmUpdate(user, 'Update 1 price?');
    expect(await screen.findByText('Updated 1 price (PCH-000001).')).toBeInTheDocument();
    const [first, second] = postedBodies(fetchMock);
    expect(second.clientRequestId).toBe(first.clientRequestId);
  });

  it('sends a new request id when the prices change after a network error', async () => {
    let attempts = 0;
    const { user, fetchMock } = await openPage({
      'POST /api/products/price-changes': () => {
        attempts += 1;
        return attempts === 1 ? networkDown() : created(1);
      },
    });
    await addByName(user, 'Daal Mash');
    await user.type(priceInput('Daal Mash per kg'), '550');
    await confirmUpdate(user, 'Update 1 price?');
    expect(
      await screen.findByText('Unable to reach the server. Check your connection.'),
    ).toBeInTheDocument();

    // A replay of the old id would answer with the old update and drop this price.
    await user.clear(priceInput('Daal Mash per kg'));
    await user.type(priceInput('Daal Mash per kg'), '560');
    await confirmUpdate(user, 'Update 1 price?');
    expect(await screen.findByText('Updated 1 price (PCH-000001).')).toBeInTheDocument();
    const [first, second] = postedBodies(fetchMock);
    expect(second.clientRequestId).not.toBe(first.clientRequestId);
    expect(second.items).toEqual([
      { productId: daal.id, unitId: null, price: 56000, expectedPrice: 50000 },
    ]);
  });

  it('warns, without blocking, when a new price is below cost', async () => {
    const { user, fetchMock } = await openPage({
      'GET /api/products/product-daal': ok({ product: daal }),
      'POST /api/products/price-changes': created(2),
    });
    await addByName(user, 'Daal Mash');
    // Rs 400 per kg, so Rs 200 for the 500 g unit.
    await user.type(priceInput('Daal Mash per kg'), '350');
    expect(
      await within(rowOf('Daal Mash per kg')).findByText('Below cost Rs 400, a loss of Rs 50'),
    ).toBeInTheDocument();
    await user.type(priceInput('Daal Mash · 500 g'), '180');
    expect(
      within(rowOf('Daal Mash · 500 g')).getByText('Below cost Rs 200, a loss of Rs 20'),
    ).toBeInTheDocument();
    await user.clear(priceInput('Daal Mash · 500 g'));
    await user.type(priceInput('Daal Mash · 500 g'), '210');
    expect(within(rowOf('Daal Mash · 500 g')).queryByText(/Below cost/)).not.toBeInTheDocument();
    expect(updateButton()).toBeEnabled();

    await user.click(updateButton());
    const dialog = await screen.findByRole('alertdialog', { name: 'Update 2 prices?' });
    expect(
      within(dialog).getByText(
        '1 price is below cost and will sell at a loss. The new prices apply at the till straight away.',
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Update prices' }));
    expect(await screen.findByText('Updated 2 prices (PCH-000001).')).toBeInTheDocument();
    expect(postedBodies(fetchMock)).toHaveLength(1);
  });

  it('does not load costs for staff who may not see them', async () => {
    const pricing = {
      ...testUser,
      permissions: permissionsWith(false, { sell: true, catalog: true }),
    };
    const fetchMock = mockApi({
      ...signedInAs(pricing),
      ...catalogRoute(),
      'GET /api/products/product-daal': ok({ product: daal }),
    });
    const { user } = renderApp(PAGE);
    await screen.findByRole('heading', { name: 'Price change' });
    await addByName(user, 'Daal Mash');
    await user.type(priceInput('Daal Mash per kg'), '350');

    expect(screen.queryByText(/Below cost/)).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/products/product-daal')).toBe(false);
  });

  it('brings a saved list up to date with the catalog', async () => {
    const savedRow = (fields) => ({
      unitId: null,
      unitLabel: null,
      barcode: null,
      newPrice: 60000,
      conflict: false,
      ...fields,
    });
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        // Saved at Rs 450 and named differently; the catalog now has Rs 500.
        savedRow({ productId: daal.id, productName: 'Old name', unitType: 'weight', currentPrice: 45000 }),
        savedRow({ productId: 'product-gone', productName: 'Gone Rice', unitType: 'weight', currentPrice: 30000 }),
      ]),
    );
    await openPage();

    // Shown with its saved name until the catalog loads.
    await screen.findByLabelText('New price of Daal Mash per kg');
    const daalRow = rowOf('Daal Mash per kg');
    expect(within(daalRow).getByText('Rs 500')).toBeInTheDocument();
    expect(within(daalRow).getByText('+Rs 100 (+20%)')).toBeInTheDocument();
    const goneRow = rowOf('Gone Rice per kg');
    expect(
      within(goneRow).getByText('No longer for sale. Remove it from the list.'),
    ).toBeInTheDocument();
    // Only the product still for sale is counted.
    expect(updateButton()).toHaveTextContent('Update 1 price');
  });

  it('keeps the list after a reload until it is cleared', async () => {
    const { user, unmount } = await openPage();
    await addByName(user, 'Daal Mash');
    await user.type(priceInput('Daal Mash per kg'), '550');
    unmount();

    const { user: next } = renderApp(PAGE);
    expect(await screen.findByLabelText('New price of Daal Mash per kg')).toHaveValue('550');
    expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull();

    await next.click(screen.getByRole('button', { name: 'Clear list' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Clear the list?' });
    await next.click(within(dialog).getByRole('button', { name: 'Clear list' }));
    expect(await screen.findByText(EMPTY_LIST)).toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('opens from the Products page header and goes back to it', async () => {
    mockApi({
      ...routes,
      'GET /api/products?page=1&status=active': ok({
        products: [daal, biscuits],
        pagination: onePage(2),
      }),
      'GET /api/categories?status=all': ok({ categories: [] }),
    });
    const { user } = renderApp('/products');

    await screen.findByRole('heading', { name: 'Products' });
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Price change' }));
    expect(await screen.findByRole('heading', { name: 'Price change' })).toBeInTheDocument();

    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Products' }));
    expect(await screen.findByRole('heading', { name: 'Products' })).toBeInTheDocument();
  });

  it('goes back to the previous page from the header Back button', async () => {
    mockApi({
      ...routes,
      'GET /api/products?page=1&status=active': ok({
        products: [daal, biscuits],
        pagination: onePage(2),
      }),
      'GET /api/categories?status=all': ok({ categories: [] }),
    });
    const { user } = renderApp('/products');
    await screen.findByRole('heading', { name: 'Products' });
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Price change' }));
    await screen.findByRole('heading', { name: 'Price change' });

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: 'Products' })).toBeInTheDocument();
  });

  it('goes to the dashboard from Back when the page was opened directly', async () => {
    const { user } = await openPage();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(
      await screen.findByRole('heading', { name: `Welcome, ${manager.name}` }),
    ).toBeInTheDocument();
    // The dashboard is home: there is nothing to go back to.
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
  });

  it('is only for staff with the catalog permission', async () => {
    mockApi({ ...signedInAs(testUser), ...catalogRoute() });
    const { unmount } = renderApp(PAGE);

    expect(
      await screen.findByRole('heading', { name: `Welcome, ${testUser.name}` }),
    ).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Price change' })).not.toBeInTheDocument();
    unmount();

    const pricing = {
      ...testUser,
      permissions: permissionsWith(false, { sell: true, catalog: true }),
    };
    mockApi({ ...signedInAs(pricing), ...catalogRoute() });
    renderApp(PAGE);

    expect(await screen.findByRole('heading', { name: 'Price change' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', {
        name: 'Price change',
      }),
    ).toBeInTheDocument();
  });
});
