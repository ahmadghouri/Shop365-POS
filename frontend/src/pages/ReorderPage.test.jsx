import { screen, waitFor, within } from '@testing-library/react';
import { mockApi, permissionsWith } from '@/test/mock-api';
import { manager, ok, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const tea = {
  productId: 'product-tea',
  name: 'Tea',
  unitType: 'piece',
  unit: { label: 'Box of 12', quantity: 12 },
  units: [],
  stock: { warehouse: 10, shop: 0, total: 10 },
  lowStockThreshold: { warehouse: 0, shop: 0 },
  avgDaily: 2,
  suggestedQuantity: 24,
  lastSupplier: { id: 'supplier-1', name: 'Karachi Traders' },
  lastCost: 900,
};
const sugar = {
  ...tea,
  productId: 'product-sugar',
  name: 'Sugar',
  unit: null,
  stock: { warehouse: 0, shop: 4, total: 4 },
  avgDaily: 0,
  suggestedQuantity: 16,
  lastSupplier: null,
  lastCost: 700,
};
const created = { purchaseOrder: { id: 'po-1', poNumber: 'PO-000001' } };

const routes = {
  ...signedInAs(manager),
  'GET /api/reports/reorder?days=14': ok({ days: 14, salesDays: 30, products: [sugar, tea] }),
  'GET /api/suppliers?limit=100&status=active': ok({
    suppliers: [
      { id: 'supplier-1', name: 'Karachi Traders' },
      { id: 'supplier-2', name: 'Lahore Foods' },
    ],
  }),
  'POST /api/purchase-orders': ok(created, 201),
  'GET /api/purchase-orders?status=draft': ok({ purchaseOrders: [], pagination: null }),
};

// The whole app renders, so the first load can take a while.
const LOAD = { timeout: 5000 };

const rowFor = (name) => within(screen.getByText(name).closest('tr'));

describe('ReorderPage', () => {
  it('shows suggested quantities in whole units with the last supplier and cost', async () => {
    mockApi(routes);
    renderApp('/reorder');

    await screen.findByText('Tea', {}, LOAD);
    expect(rowFor('Tea').getByText('24 pcs (2 × Box of 12)')).toBeInTheDocument();
    expect(rowFor('Tea').getByText('Karachi Traders')).toBeInTheDocument();
    expect(rowFor('Tea').getByText('Rs 9 per piece')).toBeInTheDocument();
    expect(rowFor('Sugar').getByText('16 pcs')).toBeInTheDocument();
  });

  it('asks for a supplier, then creates one draft order per supplier', async () => {
    const fetchMock = mockApi(routes);
    const { user } = renderApp('/reorder');

    await screen.findByText('Tea', {}, LOAD);
    await user.click(screen.getByRole('checkbox', { name: 'Select all products' }));
    await user.click(screen.getByRole('button', { name: 'Create draft orders' }));
    expect(await screen.findByText('Choose a supplier for Sugar.')).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: 'Supplier for Sugar' }));
    await user.click(await screen.findByRole('option', { name: 'Lahore Foods' }));
    await user.click(screen.getByRole('button', { name: 'Create draft orders' }));

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST' && options.body),
      ).toHaveLength(2),
    );
    const bodies = fetchMock.mock.calls
      .filter(([url, options]) => url === '/api/purchase-orders' && options?.method === 'POST')
      .map(([, options]) => JSON.parse(options.body));
    expect(bodies).toEqual([
      {
        supplierId: 'supplier-2',
        items: [{ productId: 'product-sugar', quantity: 16, unitCost: 700 }],
      },
      {
        supplierId: 'supplier-1',
        items: [{ productId: 'product-tea', quantity: 24, unitCost: 900 }],
      },
    ]);
  });

  it('hides ordering without the purchase orders permission', async () => {
    mockApi({
      ...routes,
      ...signedInAs({ ...manager, permissions: permissionsWith(true, { purchaseOrders: false }) }),
    });
    renderApp('/reorder');

    await screen.findByText('Tea', {}, LOAD);
    expect(screen.queryByRole('button', { name: 'Create draft orders' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
