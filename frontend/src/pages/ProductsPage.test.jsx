import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import {
  apiError,
  biscuits,
  daal,
  lastBody,
  manager,
  ok,
  onePage,
  settings,
  signedInAs,
  superAdmin,
} from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const routes = {
  ...signedInAs(manager),
  'GET /api/products?page=1&status=active': ok({ products: [daal, biscuits], pagination: onePage(2) }),
  'GET /api/categories?status=all': ok({
    categories: [
      { id: 'category-daal', name: 'Daal', isActive: true },
      { id: 'category-rice', name: 'Rice', isActive: true },
    ],
  }),
};

describe('ProductsPage', () => {
  it('lists products with their price and stock at both locations', async () => {
    mockApi(routes);
    renderApp('/products');

    const row = (await screen.findByText('Daal Mash')).closest('tr');
    expect(within(row).getByText('Rs 500/kg')).toBeInTheDocument();
    expect(within(row).getByText('20 kg')).toBeInTheDocument();
    // 3 kg in the shop is at or below the 5 kg alert.
    expect(within(row).getByText('3 kg')).toBeInTheDocument();
    const biscuitRow = screen.getByText('Biscuits').closest('tr');
    expect(within(biscuitRow).getByText('80 pcs')).toBeInTheDocument();
    expect(within(row).getByText('Low stock')).toBeInTheDocument();
    expect(screen.getByText('Box of 8')).toBeInTheDocument();
  });

  async function openDelete(user) {
    await user.click(await screen.findByRole('button', { name: 'Actions for Daal Mash' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    return screen.findByRole('dialog', { name: 'Delete Daal Mash?' });
  }

  it('deletes a product that was never used', async () => {
    const fetchMock = mockApi({ ...routes, [`DELETE /api/products/${daal.id}`]: { status: 204 } });
    const { user } = renderApp('/products');

    const dialog = await openDelete(user);
    await user.click(within(dialog).getByRole('button', { name: 'Delete product' }));

    expect(await screen.findByText('Daal Mash was deleted.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([url, options]) => url === `/api/products/${daal.id}` && options.method === 'DELETE',
      ),
    ).toBe(true);
  });

  it('offers to deactivate a product that is in use instead of deleting it', async () => {
    const fetchMock = mockApi({
      ...routes,
      [`DELETE /api/products/${daal.id}`]: apiError(409, 'PRODUCT_IN_USE', 'In use'),
      [`PATCH /api/products/${daal.id}`]: ok({ product: { ...daal, isActive: false } }),
    });
    const { user } = renderApp('/products');

    const dialog = await openDelete(user);
    await user.click(within(dialog).getByRole('button', { name: 'Delete product' }));
    expect(
      await within(dialog).findByText(/Daal Mash has stock, sales, orders or stock history/),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate instead' }));

    expect(await screen.findByText('Daal Mash was deactivated.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'PATCH', `/api/products/${daal.id}`)).toEqual({ isActive: false });
  });

  it('marks stock sold below zero as minus stock', async () => {
    const minusBiscuits = {
      ...biscuits,
      stock: { ...biscuits.stock, warehouse: { quantity: -3, lowStockThreshold: 10 } },
    };
    mockApi({
      ...routes,
      'GET /api/products?page=1&status=active': ok({ products: [minusBiscuits], pagination: onePage(1) }),
    });
    renderApp('/products');

    const row = (await screen.findByText('Biscuits')).closest('tr');
    expect(within(row).getByText('-3 pcs')).toBeInTheDocument();
    expect(within(row).getByText('Minus stock')).toBeInTheDocument();
  });

  it('adds a product with an auto-priced unit and a generated barcode', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/products/barcodes': ok({ barcode: '2000000000022' }, 201),
      'POST /api/products': ok({ product: { ...daal, id: 'product-rice' } }, 201),
    });
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Add product' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add product' });
    await user.type(within(dialog).getByLabelText('Name'), 'Chawal Basmati');
    await user.click(within(dialog).getByRole('combobox', { name: 'Category' }));
    await user.click(await screen.findByRole('option', { name: 'Rice' }));
    await user.type(within(dialog).getByLabelText('Sale price per kg'), '400');
    await user.click(within(dialog).getByRole('button', { name: '500 g' }));

    const unit = within(dialog).getByRole('group', { name: 'Unit 1' });
    expect(within(unit).getByLabelText('Label')).toHaveValue('500 g');
    expect(within(unit).getByLabelText('Price')).toHaveAttribute('placeholder', 'Auto: Rs 200');
    await user.click(within(unit).getByRole('button', { name: 'Generate' }));
    expect(await within(unit).findByDisplayValue('2000000000022')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Add product' }));

    expect(await screen.findByText('Chawal Basmati was added.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/products')).toEqual({
      name: 'Chawal Basmati',
      categoryId: 'category-rice',
      unitType: 'weight',
      shopOnly: false,
      salePrice: 40000,
      units: [
        {
          label: '500 g',
          quantity: 500,
          barcode: '2000000000022',
          extraBarcodes: [],
          priceOverride: null,
        },
      ],
      lowStockThreshold: { warehouse: 0, shop: 0 },
    });
  });

  it('keeps both barcodes when Generate is clicked on two units at once', async () => {
    const barcodes = ['2000000000022', '2000000000039'];
    mockApi({
      ...routes,
      'POST /api/products/barcodes': () => ok({ barcode: barcodes.shift() }, 201),
    });
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Add product' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add product' });
    await user.click(within(dialog).getByRole('button', { name: '250 g' }));
    await user.click(within(dialog).getByRole('button', { name: '500 g' }));
    const first = within(dialog).getByRole('group', { name: 'Unit 1' });
    const second = within(dialog).getByRole('group', { name: 'Unit 2' });
    // Synchronous clicks, so the second request starts before the first one answers.
    fireEvent.click(within(first).getByRole('button', { name: 'Generate' }));
    fireEvent.click(within(second).getByRole('button', { name: 'Generate' }));

    await waitFor(() => {
      expect(within(first).getByLabelText('Barcode')).toHaveValue('2000000000022');
      expect(within(second).getByLabelText('Barcode')).toHaveValue('2000000000039');
    });
  });

  it('shows a threshold the server rejects on its field until it is changed', async () => {
    mockApi({
      ...routes,
      'PATCH /api/products/product-daal': apiError(
        400,
        'VALIDATION_ERROR',
        'Please check the highlighted fields',
        [{ field: 'lowStockThreshold.warehouse', message: 'Threshold is too large' }],
      ),
    });
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Daal Mash' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Daal Mash' });
    const threshold = within(dialog).getByLabelText('Low stock alert: warehouse');
    await user.clear(threshold);
    await user.type(threshold, '2000');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(threshold).toHaveAccessibleDescription('Threshold is too large'));
    expect(threshold).toHaveAttribute('aria-invalid', 'true');

    await user.clear(threshold);
    await user.type(threshold, '20');
    expect(within(dialog).queryByText('Threshold is too large')).not.toBeInTheDocument();
  });

  it('marks a barcode that another product already uses', async () => {
    mockApi({
      ...routes,
      'PATCH /api/products/product-daal': {
        status: 409,
        body: {
          error: {
            code: 'BARCODE_TAKEN',
            message: 'A barcode is already in use',
            details: [{ barcode: '2000000000015' }],
          },
        },
      },
    });
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Daal Mash' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Daal Mash' });
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    const unit = within(dialog).getByRole('group', { name: 'Unit 1' });
    expect(await within(unit).findByText('This barcode is already in use')).toBeInTheDocument();
    // Scale barcodes are off, so there is no scale code to set.
    expect(within(dialog).queryByLabelText('Scale code (optional)')).not.toBeInTheDocument();
  });

  it('adds extra barcodes to a unit and drops empty ones', async () => {
    const fetchMock = mockApi({
      ...routes,
      'PATCH /api/products/product-daal': ok({ product: daal }),
    });
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Daal Mash' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Daal Mash' });
    const unit = within(dialog).getByRole('group', { name: 'Unit 1' });
    await user.click(within(unit).getByRole('button', { name: 'Add extra barcode' }));
    await user.type(within(unit).getByLabelText('Extra barcode 1 of 500 g'), ' 8961111111111 ');
    await user.click(within(unit).getByRole('button', { name: 'Add extra barcode' }));
    await user.click(within(unit).getByRole('button', { name: 'Add extra barcode' }));
    await user.type(within(unit).getByLabelText('Extra barcode 3 of 500 g'), 'OLD-PACK');
    await user.click(within(unit).getByRole('button', { name: 'Remove extra barcode 3 of 500 g' }));
    await user.click(within(unit).getByRole('button', { name: 'Add extra barcode' }));
    await user.type(within(unit).getByLabelText('Extra barcode 3 of 500 g'), 'OLD-2');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(lastBody(fetchMock, 'PATCH', '/api/products/product-daal')?.units).toEqual([
        expect.objectContaining({
          id: 'unit-500g',
          barcode: '2000000000015',
          extraBarcodes: ['8961111111111', 'OLD-2'],
        }),
      ]),
    );
  });

  it('marks an extra barcode that another product already uses', async () => {
    const withExtra = {
      ...daal,
      units: [{ ...daal.units[0], extraBarcodes: ['OLD-1', 'TAKEN-1'] }],
    };
    mockApi({
      ...routes,
      'GET /api/products?page=1&status=active': ok({ products: [withExtra], pagination: onePage(1) }),
      'PATCH /api/products/product-daal': {
        status: 409,
        body: {
          error: {
            code: 'BARCODE_TAKEN',
            message: 'A barcode is already in use',
            details: [{ barcode: 'taken-1' }],
          },
        },
      },
    });
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Daal Mash' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Daal Mash' });
    const unit = within(dialog).getByRole('group', { name: 'Unit 1' });
    expect(within(unit).getByLabelText('Extra barcode 1 of 500 g')).toHaveValue('OLD-1');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    const taken = within(unit).getByLabelText('Extra barcode 2 of 500 g');
    await waitFor(() => expect(taken).toHaveAttribute('aria-invalid', 'true'));
    expect(within(unit).getByText('This barcode is already in use')).toBeInTheDocument();
    expect(within(unit).getByLabelText('Extra barcode 1 of 500 g')).not.toHaveAttribute('aria-invalid');
  });

  it('asks for the main barcode before extra ones', async () => {
    const fetchMock = mockApi(routes);
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Daal Mash' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Daal Mash' });
    const unit = within(dialog).getByRole('group', { name: 'Unit 1' });
    await user.clear(within(unit).getByLabelText('Barcode'));
    await user.click(within(unit).getByRole('button', { name: 'Add extra barcode' }));
    await user.type(within(unit).getByLabelText('Extra barcode 1 of 500 g'), 'OLD-1');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await within(unit).findByText('Add the main barcode before extra ones')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'PATCH', '/api/products/product-daal')).toBeUndefined();
  });

  it('sends the scale code of a weight product and marks one that is taken', async () => {
    const message = 'Another product already uses this scale code';
    const fetchMock = mockApi({
      ...routes,
      'GET /api/settings': ok({
        settings: { ...settings, scaleBarcode: { ...settings.scaleBarcode, enabled: true } },
      }),
      'PATCH /api/products/product-daal': apiError(409, 'SCALE_CODE_TAKEN', message, [
        { field: 'scaleCode', message },
      ]),
    });
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Daal Mash' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Daal Mash' });
    const scaleCode = within(dialog).getByLabelText('Scale code (optional)');
    await user.type(scaleCode, '01234');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(scaleCode).toHaveAccessibleDescription(message));
    expect(lastBody(fetchMock, 'PATCH', '/api/products/product-daal')).toMatchObject({
      scaleCode: 1234,
    });
  });

  it('adds stock with a cost and an expiry date', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/inventory/adjustments': ok(
        { movement: {}, stock: { productId: daal.id, location: 'warehouse', quantity: 22000 } },
        201,
      ),
    });
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Daal Mash' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Adjust stock' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adjust stock: Daal Mash' });
    await user.type(within(dialog).getByLabelText('Quantity to add'), '2');
    await user.type(within(dialog).getByLabelText('Cost per kg (optional)'), '410');
    await user.click(within(dialog).getByLabelText('Expiry date (optional)'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Choose the Year' }), '2027');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Choose the Month' }), '0');
    await user.click(screen.getByRole('button', { name: /January 31st, 2027/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Save adjustment' }));

    expect(await screen.findByText('Daal Mash: 22 kg now in the warehouse.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/inventory/adjustments')).toEqual({
      clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      productId: daal.id,
      location: 'warehouse',
      mode: 'delta',
      quantity: 2000,
      reason: 'stock_in',
      unitCost: 41000,
      expiryDate: '2027-01-31',
    });
  });

  it('lets a super admin add a product and use every row action', async () => {
    mockApi({ ...routes, ...signedInAs(superAdmin) });
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Daal Mash' }));

    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Adjust stock' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Print labels' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Stock history' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Product report' })).toHaveAttribute(
      'href',
      `/inventory/stock/${daal.id}`,
    );
    expect(screen.getByRole('button', { name: 'Add product' })).toBeInTheDocument();
  });

  it('hides add and edit from a manager without the catalog permission', async () => {
    const noCatalog = { ...manager, permissions: { ...manager.permissions, catalog: false } };
    mockApi({ ...routes, ...signedInAs(noCatalog) });
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Daal Mash' }));

    expect(await screen.findByRole('menuitem', { name: 'Adjust stock' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add product' })).not.toBeInTheDocument();
  });

  it('hides the product report from a manager without the reports permission', async () => {
    const noReports = { ...manager, permissions: { ...manager.permissions, reports: false } };
    mockApi({ ...routes, ...signedInAs(noReports) });
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Daal Mash' }));

    expect(await screen.findByRole('menuitem', { name: 'Stock history' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Product report' })).not.toBeInTheDocument();
  });

  it('is not available to cashiers', async () => {
    mockApi(signedInAs(testUser));
    renderApp('/products');

    expect(await screen.findByRole('heading', { name: `Welcome, ${testUser.name}` })).toBeInTheDocument();
  });
});
