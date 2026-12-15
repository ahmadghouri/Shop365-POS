import { screen, within } from '@testing-library/react';
import { mockApi } from '@/test/mock-api';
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

const CREATED_AT = '2026-12-01T05:00:00.000Z';
const managerRef = { id: manager.id, name: manager.name };

const countLine = (product, systemQuantity, extra = {}) => ({
  productId: product.id,
  productName: product.name,
  unitType: product.unitType,
  systemQuantity,
  countedQuantity: null,
  variance: null,
  unitCost: null,
  varianceValue: null,
  ...extra,
});

const summary = (overrides = {}) => ({
  itemCount: 2,
  countedCount: 0,
  shortageCount: 0,
  excessCount: 0,
  shortageValue: 0,
  excessValue: 0,
  netValue: 0,
  ...overrides,
});

const openCount = {
  id: 'count-1',
  countNumber: 'CNT-000001',
  location: 'shop',
  category: null,
  status: 'open',
  note: '',
  summary: summary(),
  items: [countLine(biscuits, 16), countLine(daal, 3000)],
  createdBy: managerRef,
  createdAt: CREATED_AT,
  completedAt: null,
  completedBy: null,
  cancelledAt: null,
};

describe('StockCountsPage', () => {
  it('starts a count of the chosen location and opens it', async () => {
    const fetchMock = mockApi({
      ...signedInAs(manager),
      ...catalogRoute(),
      'GET /api/inventory/counts?page=1': ok({ counts: [], pagination: onePage(0) }),
      'GET /api/categories?status=all': ok({ categories: [] }),
      'POST /api/inventory/counts': ok({ count: openCount }, 201),
      'GET /api/inventory/counts/count-1': ok({ count: openCount }),
    });
    const { user } = renderApp('/inventory/counts');

    await user.click(await screen.findByRole('button', { name: 'New count' }));
    const dialog = await screen.findByRole('dialog', { name: 'New stock count' });
    await user.click(within(dialog).getByRole('button', { name: 'Start count' }));

    expect(await screen.findByRole('heading', { name: /CNT-000001/ })).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/inventory/counts')).toEqual({
      clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      location: 'shop',
    });
  });

  it('hides New count from a manager without the stock permission', async () => {
    const noStock = { ...manager, permissions: { ...manager.permissions, stock: false } };
    mockApi({
      ...signedInAs(noStock),
      'GET /api/inventory/counts?page=1': ok({ counts: [], pagination: onePage(0) }),
    });
    renderApp('/inventory/counts');

    expect(await screen.findByText('No stock counts yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New count' })).not.toBeInTheDocument();
  });
});

describe('StockCountPage', () => {
  it('adds scanned units, saves typed counts and completes the count', async () => {
    const fetchMock = mockApi({
      ...signedInAs(manager),
      ...catalogRoute(),
      'GET /api/inventory/counts/count-1': ok({ count: openCount }),
      'PATCH /api/inventory/counts/count-1/lines': ok({ count: openCount }),
      'POST /api/inventory/counts/count-1/complete': ok({
        count: { ...openCount, status: 'completed' },
      }),
    });
    const { user } = renderApp('/inventory/counts/count-1');

    const search = await screen.findByRole('combobox', { name: 'Search products' });
    // Two scans of the 500 g barcode count 1 kg.
    await user.type(search, '2000000000015{Enter}');
    await user.type(search, '2000000000015{Enter}');
    expect(screen.getByLabelText('Counted Daal Mash')).toHaveValue('1');
    expect(screen.getByText('Daal Mash: +500 g = 1 kg')).toBeInTheDocument();
    expect(screen.getByText('-2 kg')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Counted Biscuits'), '18');

    await user.click(screen.getByRole('button', { name: 'Save (2)' }));
    expect(await screen.findByText('Count saved.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'PATCH', '/api/inventory/counts/count-1/lines')).toEqual({
      items: [
        { productId: daal.id, countedQuantity: 1000 },
        { productId: biscuits.id, countedQuantity: 18 },
      ],
    });

    await user.click(screen.getByRole('button', { name: 'Complete count' }));
    await user.click(await screen.findByRole('button', { name: 'Complete count' }));
    expect(
      await screen.findByText('Count CNT-000001 is complete. Stock now matches the counted lines.'),
    ).toBeInTheDocument();
  });

  it('shows the shortage and excess of a completed count', async () => {
    mockApi({
      ...signedInAs(manager),
      'GET /api/inventory/counts/count-1': ok({
        count: {
          ...openCount,
          status: 'completed',
          completedAt: CREATED_AT,
          completedBy: managerRef,
          summary: summary({
            countedCount: 2,
            shortageCount: 1,
            excessCount: 1,
            shortageValue: 10_000,
            excessValue: 10_000,
            netValue: 0,
          }),
          items: [
            countLine(biscuits, 16, { countedQuantity: 18, variance: 2, unitCost: 5000, varianceValue: 10_000 }),
            countLine(daal, 3000, { countedQuantity: 2750, variance: -250, unitCost: 40_000, varianceValue: -10_000 }),
          ],
        },
      }),
    });
    renderApp('/inventory/counts/count-1');

    expect(await screen.findByText('1 lines, -Rs 100')).toBeInTheDocument();
    expect(screen.getByText('1 lines, +Rs 100')).toBeInTheDocument();
    const daalRow = screen.getByText('Daal Mash').closest('tr');
    expect(within(daalRow).getByText('-250 g')).toBeInTheDocument();
    expect(within(daalRow).getByText('-Rs 100')).toBeInTheDocument();
    const biscuitsRow = screen.getByText('Biscuits').closest('tr');
    expect(within(biscuitsRow).getByText('+2 pcs')).toBeInTheDocument();
  });
});

describe('ConvertStockDialog', () => {
  const atta = { ...daal, id: 'product-atta', name: 'Atta (loose)', units: [] };
  const bag = {
    ...biscuits,
    id: 'product-bag',
    name: 'Atta 50 kg bag',
    units: [],
    avgCost: 500_000,
    conversion: { toProductId: atta.id, quantity: 50_000 },
  };
  const routes = {
    ...signedInAs(manager),
    ...catalogRoute([bag, atta]),
    'GET /api/products?page=1&status=active': ok({ products: [bag], pagination: onePage(1) }),
    'GET /api/categories?status=all': ok({ categories: [] }),
  };

  async function openConvert(user) {
    await user.click(await screen.findByRole('button', { name: 'Actions for Atta 50 kg bag' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Convert stock' }));
    return screen.findByRole('dialog', { name: 'Convert stock: Atta 50 kg bag' });
  }

  it('pre-fills the saved recipe, previews the cost and converts', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/inventory/conversions': ok({ conversion: { conversionNumber: 'CNV-000001' } }, 201),
    });
    const { user } = renderApp('/products');

    const dialog = await openConvert(user);
    expect(await within(dialog).findByLabelText('Quantity of Atta (loose)')).toHaveValue('50');
    const preview = within(dialog).getByLabelText('Cost preview');
    expect(within(preview).getByText('Rs 5,000')).toBeInTheDocument();
    expect(within(preview).getByText('Rs 100/kg')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Convert' }));

    expect(await screen.findByText('Conversion CNV-000001 is done.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/inventory/conversions')).toEqual({
      clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      location: 'warehouse',
      from: { productId: bag.id, quantity: 1 },
      to: { productId: atta.id, quantity: 50_000 },
    });
  });

  it('names the product that is short', async () => {
    mockApi({
      ...routes,
      'POST /api/inventory/conversions': apiError(409, 'INSUFFICIENT_STOCK', 'Not enough stock', [
        { productId: bag.id, location: 'warehouse', available: 0 },
      ]),
    });
    const { user } = renderApp('/products');

    const dialog = await openConvert(user);
    await within(dialog).findByLabelText('Quantity of Atta (loose)');
    await user.click(within(dialog).getByRole('button', { name: 'Convert' }));

    expect(
      await within(dialog).findByText(
        'Not enough stock: Atta 50 kg bag (only 0 pcs in the warehouse).',
      ),
    ).toBeInTheDocument();
  });

  it('is hidden from a manager without the stock permission', async () => {
    const noStock = { ...manager, permissions: { ...manager.permissions, stock: false } };
    mockApi({ ...routes, ...signedInAs(noStock) });
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Atta 50 kg bag' }));
    expect(await screen.findByRole('menuitem', { name: 'Print labels' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Convert stock' })).not.toBeInTheDocument();
  });
});

describe('ConversionsPage', () => {
  const side = (productName, unitType, quantity, unitCost) => ({
    productId: `product-${unitType}`,
    productName,
    unitType,
    quantity,
    unitCost,
  });

  it('lists conversions with the value and the new cost', async () => {
    mockApi({
      ...signedInAs(manager),
      'GET /api/inventory/conversions?page=1': ok({
        conversions: [
          {
            id: 'conversion-1',
            conversionNumber: 'CNV-000001',
            location: 'warehouse',
            from: side('Atta 50 kg bag', 'piece', 1, 500_000),
            to: side('Atta (loose)', 'weight', 50_000, 10_000),
            value: 500_000,
            expiryDate: null,
            note: '',
            createdBy: managerRef,
            createdAt: CREATED_AT,
          },
        ],
        pagination: onePage(1),
      }),
    });
    renderApp('/inventory/conversions');

    const row = (await screen.findByText('CNV-000001')).closest('tr');
    expect(within(row).getByText(/Atta 50 kg bag 1 pc → Atta \(loose\)/)).toBeInTheDocument();
    expect(within(row).getByText('Rs 5,000')).toBeInTheDocument();
    expect(within(row).getByText('Rs 100/kg')).toBeInTheDocument();
  });
});

describe('cost hidden without the reports permission', () => {
  const noReports = { ...manager, permissions: { ...manager.permissions, reports: false } };
  const completed = {
    ...openCount,
    status: 'completed',
    completedAt: CREATED_AT,
    completedBy: managerRef,
    summary: { itemCount: 2, countedCount: 1, shortageCount: 1, excessCount: 0 },
    items: [
      {
        productId: daal.id,
        productName: daal.name,
        unitType: daal.unitType,
        systemQuantity: 3000,
        countedQuantity: 2750,
        variance: -250,
      },
    ],
  };

  it('lists counts without the variance value column', async () => {
    mockApi({
      ...signedInAs(noReports),
      'GET /api/inventory/counts?page=1': ok({ counts: [completed], pagination: onePage(1) }),
    });
    renderApp('/inventory/counts');

    expect(await screen.findByText('CNT-000001')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Variance' })).not.toBeInTheDocument();
  });

  it('shows a completed count with quantities only', async () => {
    mockApi({
      ...signedInAs(noReports),
      'GET /api/inventory/counts/count-1': ok({ count: completed }),
    });
    renderApp('/inventory/counts/count-1');

    expect(await screen.findByText('1 lines')).toBeInTheDocument();
    expect(within(screen.getByText('Daal Mash').closest('tr')).getByText('-250 g')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Value' })).not.toBeInTheDocument();
    expect(screen.queryByText('Net variance')).not.toBeInTheDocument();
    expect(screen.queryByText(/Rs/)).not.toBeInTheDocument();
  });

  it('converts stock without a cost preview', async () => {
    const atta = { ...daal, id: 'product-atta', name: 'Atta (loose)', units: [] };
    const bag = {
      ...biscuits,
      id: 'product-bag',
      name: 'Atta 50 kg bag',
      units: [],
      conversion: { toProductId: atta.id, quantity: 50_000 },
    };
    delete bag.avgCost;
    delete bag.lastCost;
    mockApi({
      ...signedInAs(noReports),
      ...catalogRoute([bag, atta]),
      'GET /api/products?page=1&status=active': ok({ products: [bag], pagination: onePage(1) }),
      'GET /api/categories?status=all': ok({ categories: [] }),
    });
    const { user } = renderApp('/products');

    await user.click(await screen.findByRole('button', { name: 'Actions for Atta 50 kg bag' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Convert stock' }));
    const dialog = await screen.findByRole('dialog', { name: 'Convert stock: Atta 50 kg bag' });
    expect(await within(dialog).findByLabelText('Quantity of Atta (loose)')).toHaveValue('50');
    expect(within(dialog).queryByLabelText('Cost preview')).not.toBeInTheDocument();
  });

  it('lists conversions without value and new cost', async () => {
    mockApi({
      ...signedInAs(noReports),
      'GET /api/inventory/conversions?page=1': ok({
        conversions: [
          {
            id: 'conversion-1',
            conversionNumber: 'CNV-000001',
            location: 'warehouse',
            from: { productId: 'product-bag', productName: 'Atta 50 kg bag', unitType: 'piece', quantity: 1 },
            to: { productId: 'product-atta', productName: 'Atta (loose)', unitType: 'weight', quantity: 50_000 },
            expiryDate: null,
            note: '',
            createdBy: managerRef,
            createdAt: CREATED_AT,
          },
        ],
        pagination: onePage(1),
      }),
    });
    renderApp('/inventory/conversions');

    expect(await screen.findByText('CNV-000001')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Value' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'New cost' })).not.toBeInTheDocument();
  });
});
