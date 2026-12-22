import { screen, waitFor, within } from '@testing-library/react';
import { mockApi, permissionsWith } from '@/test/mock-api';
import {
  apiError,
  biscuits,
  daal,
  manager,
  ok,
  onePage,
  signedInAs,
  superAdmin,
} from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';
import { onlineSizesOf, shop365Options, suggestShop365Item } from './online-links';

const shop365Products = [
  {
    id: 's365-soap',
    title: 'Lux Soap',
    isActive: true,
    price: 15000,
    sku: null,
    barcode: null,
    posRef: null,
    trackStock: false,
    stockQuantity: null,
    sizes: [],
  },
  {
    id: 's365-daal',
    title: 'Daal Mash',
    isActive: true,
    price: 48000,
    sku: null,
    barcode: null,
    posRef: null,
    trackStock: false,
    stockQuantity: null,
    sizes: [
      { id: 's365-daal-500', name: '500 g', price: 24000, sku: null, barcode: null, posRef: null },
      { id: 's365-daal-1kg', name: '1 kg', price: 48000, sku: null, barcode: null, posRef: null },
    ],
  },
];

const savedLink = {
  id: 'link-1',
  productId: daal.id,
  unitId: 'unit-500g',
  shop365: { productId: 's365-daal', sizeId: 's365-daal-500', title: 'Daal Mash', sizeName: '500 g' },
  sellOnline: true,
  buffer: 1000,
  fixedQuantity: null,
  onlineQuantity: 4,
  sentQuantity: null,
  sentAt: null,
  syncError: null,
};

const routes = (user, extra = {}) => ({
  ...signedInAs(user),
  'GET /api/products?page=1&status=active': ok({ products: [daal, biscuits], pagination: onePage(2) }),
  'GET /api/categories?status=all': ok({ categories: [] }),
  'GET /api/online-links/shop365-products': ok({ products: shop365Products }),
  [`GET /api/online-links/products/${daal.id}`]: ok({ links: [] }),
  ...extra,
});

async function openSellOnline(user) {
  await user.click(await screen.findByRole('button', { name: 'Actions for Daal Mash' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Sell online' }));
  return screen.findByRole('dialog', { name: 'Sell online: Daal Mash' });
}

describe('Products → Sell online', () => {
  it('is hidden from a manager until the owner turns on the online store', async () => {
    mockApi(routes(manager));
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Daal Mash' }));

    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Sell online' })).not.toBeInTheDocument();
  });

  it('links a size to the suggested Shop365 item with its rules', async () => {
    const fetchMock = mockApi(
      routes(superAdmin, {
        [`PUT /api/online-links/products/${daal.id}`]: ok({ links: [savedLink] }),
      }),
    );
    const { user } = renderApp('/products');
    const dialog = await openSellOnline(user);

    expect(within(dialog).getByText('Not linked')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Link' }));
    // Suggested by the same product name and size name.
    expect(within(dialog).getByRole('combobox', { name: 'Shop365 item' })).toHaveTextContent(
      'Daal Mash, 500 g',
    );
    await user.clear(within(dialog).getByLabelText('Kept for the shop'));
    await user.type(within(dialog).getByLabelText('Kept for the shop'), '1000');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await within(dialog).findByText('Shop365: Daal Mash, 500 g')).toBeInTheDocument();
    expect(within(dialog).getByText('4')).toBeInTheDocument();
    const put = fetchMock.mock.calls.find(([, options]) => options?.method === 'PUT');
    expect(JSON.parse(put[1].body)).toEqual({
      unitId: 'unit-500g',
      shop365ProductId: 's365-daal',
      shop365SizeId: 's365-daal-500',
      title: 'Daal Mash',
      sizeName: '500 g',
      sellOnline: true,
      buffer: 1000,
      fixedQuantity: null,
    });
  });

  it('opens to a manager with the online store on, and shows a Shop365 refusal', async () => {
    const onlineManager = { ...manager, permissions: permissionsWith(true) };
    mockApi(
      routes(onlineManager, {
        [`PUT /api/online-links/products/${daal.id}`]: apiError(
          409,
          'PRODUCT_NOT_FOUND',
          'This item is no longer on Shop365. Load the Shop365 products again and pick another.',
        ),
      }),
    );
    const { user } = renderApp('/products');
    const dialog = await openSellOnline(user);

    await user.click(within(dialog).getByRole('button', { name: 'Link' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(
      await within(dialog).findByText(/This item is no longer on Shop365/),
    ).toBeInTheDocument();
  });

  it('says when Shop365 no longer tracks a linked item', async () => {
    mockApi(
      routes(superAdmin, {
        [`GET /api/online-links/products/${daal.id}`]: ok({
          links: [{ ...savedLink, syncError: 'ITEM_NOT_TRACKED' }],
        }),
      }),
    );
    const { user } = renderApp('/products');
    const dialog = await openSellOnline(user);

    expect(
      await within(dialog).findByText(/Shop365 no longer tracks this item/),
    ).toBeInTheDocument();
  });

  it('asks to connect first when the POS is not connected', async () => {
    mockApi(
      routes(superAdmin, {
        'GET /api/online-links/shop365-products': apiError(
          409,
          'NOT_CONNECTED',
          'Connect this POS to Shop365 first (Settings, Online store)',
        ),
      }),
    );
    const { user } = renderApp('/products');
    const dialog = await openSellOnline(user);

    expect(
      await within(dialog).findByText('Connect this POS to Shop365 first (Settings, Online store)'),
    ).toBeInTheDocument();
  });
});

async function waitForPut(fetchMock, url) {
  let put;
  await waitFor(() => {
    put = fetchMock.mock.calls.find(([called, options]) => called === url && options?.method === 'PUT');
    expect(put).toBeDefined();
  });
  return put;
}

const catalogOf = (fields = {}) => ({
  productId: daal.id,
  enabled: false,
  shop365ProductId: null,
  sentAt: null,
  syncError: null,
  ...fields,
});

describe('Products → Sell online → Shop365 product', () => {
  it('switches on creating the product on Shop365', async () => {
    const fetchMock = mockApi(
      routes(superAdmin, {
        [`GET /api/online-links/catalog/products/${daal.id}`]: ok({ catalog: catalogOf() }),
        'PUT /api/online-links/catalog': ok({ catalog: [catalogOf({ enabled: true })] }),
      }),
    );
    const { user } = renderApp('/products');
    const dialog = await openSellOnline(user);

    const toggle = await within(dialog).findByRole('switch', {
      name: 'Create and update on Shop365 automatically',
    });
    expect(toggle).not.toBeChecked();
    expect(within(dialog).getByText(/Switch on to create this product on Shop365/)).toBeInTheDocument();

    await user.click(toggle);

    const put = fetchMock.mock.calls.find(([url]) => url === '/api/online-links/catalog');
    expect(JSON.parse(put[1].body)).toEqual({ productIds: [daal.id], enabled: true });
  });

  it('says where the product stands on Shop365', async () => {
    mockApi(
      routes(superAdmin, {
        [`GET /api/online-links/catalog/products/${daal.id}`]: ok({
          catalog: catalogOf({ enabled: true, shop365ProductId: 's365-new', sentAt: '2026-12-17T10:00:00.000Z' }),
        }),
      }),
    );
    const { user } = renderApp('/products');
    const dialog = await openSellOnline(user);

    expect(
      await within(dialog).findByText(/On Shop365\. Its name, sizes and prices follow the POS/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('switch', { name: /Shop365 automatically/ })).toBeChecked();
  });

  it('keeps the Shop365 item of a size the sync linked, and only changes its rules', async () => {
    const autoLink = {
      ...savedLink,
      shop365: { productId: 's365-new', sizeId: 's365-new-500', title: 'Daal Mash', sizeName: '500 g' },
    };
    const fetchMock = mockApi(
      routes(superAdmin, {
        [`GET /api/online-links/products/${daal.id}`]: ok({ links: [autoLink] }),
        [`GET /api/online-links/catalog/products/${daal.id}`]: ok({
          catalog: catalogOf({ enabled: true, shop365ProductId: 's365-new', sentAt: '2026-12-17T10:00:00.000Z' }),
        }),
        [`PUT /api/online-links/products/${daal.id}`]: ok({ links: [autoLink] }),
      }),
    );
    const { user } = renderApp('/products');
    const dialog = await openSellOnline(user);

    expect(await within(dialog).findByText('Linked automatically')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Unlink' })).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Online rules' }));
    expect(within(dialog).queryByRole('combobox', { name: 'Shop365 item' })).not.toBeInTheDocument();
    expect(within(dialog).getByText('Shop365 item: Daal Mash, 500 g (linked automatically)')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    const put = await waitForPut(fetchMock, `/api/online-links/products/${daal.id}`);
    expect(JSON.parse(put[1].body)).toMatchObject({
      unitId: 'unit-500g',
      shop365ProductId: 's365-new',
      shop365SizeId: 's365-new-500',
    });
  });

  it('explains why a product could not be sent', async () => {
    mockApi(
      routes(superAdmin, {
        [`GET /api/online-links/catalog/products/${daal.id}`]: ok({
          catalog: catalogOf({ enabled: true, syncError: 'NO_SALE_SIZES' }),
        }),
      }),
    );
    const { user } = renderApp('/products');
    const dialog = await openSellOnline(user);

    expect(
      await within(dialog).findByText('Add a sale unit (for example 1 kg) to this product first (Edit).'),
    ).toBeInTheDocument();
  });

  it('sends the chosen products to Shop365 from the product list', async () => {
    const fetchMock = mockApi(
      routes(superAdmin, {
        'PUT /api/online-links/catalog': ok({ catalog: [catalogOf({ enabled: true })] }),
      }),
    );
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('checkbox', { name: 'Select Daal Mash' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select Biscuits' }));
    await user.click(screen.getByRole('button', { name: 'Sell on Shop365 (2)' }));

    expect(
      await screen.findByText('2 products go to Shop365 within a minute, hidden until a photo is added there.'),
    ).toBeInTheDocument();
    const put = fetchMock.mock.calls.find(([url]) => url === '/api/online-links/catalog');
    expect(JSON.parse(put[1].body)).toEqual({ productIds: [daal.id, biscuits.id], enabled: true });
  });

  it('hides the Shop365 button from a manager without the online store', async () => {
    mockApi(routes(manager));
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('checkbox', { name: 'Select Daal Mash' }));

    expect(screen.getByRole('button', { name: /Print labels/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sell on Shop365/ })).not.toBeInTheDocument();
  });
});

describe('online link helpers', () => {
  const options = shop365Options(shop365Products);

  it('lists one piece first for piece products, and only sizes for weight products', () => {
    expect(onlineSizesOf(biscuits).map((size) => size.label)).toEqual(['1 piece', 'Box of 8']);
    expect(onlineSizesOf(daal).map((size) => size.label)).toEqual(['500 g']);
  });

  it('offers products without sizes, and each size', () => {
    expect(options.map((option) => option.label)).toEqual([
      'Lux Soap',
      'Daal Mash, 500 g',
      'Daal Mash, 1 kg',
    ]);
  });

  it('suggests by barcode first, then by name, and skips linked items', () => {
    const [daal500] = onlineSizesOf(daal);
    const byBarcode = options.map((option) =>
      option.label === 'Daal Mash, 1 kg' ? { ...option, barcode: daal500.barcode } : option,
    );
    const linked = options.map((option) =>
      option.label === 'Daal Mash, 500 g' ? { ...option, linked: true } : option,
    );

    expect(suggestShop365Item(daal, daal500, byBarcode).label).toBe('Daal Mash, 1 kg');
    expect(suggestShop365Item(daal, daal500, options).label).toBe('Daal Mash, 500 g');
    expect(suggestShop365Item(daal, daal500, linked)).toBeNull();
  });
});
