import { screen, within } from '@testing-library/react';
import { mockApi } from '@/test/mock-api';
import { biscuits, catalogRoute, daal, manager, ok, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const supplier = { id: 'supplier-1', name: 'Karachi Traders', isActive: true, balance: 0 };

const purchase = (overrides) => ({
  purchaseOrderId: 'po-7',
  lineId: 'line-7',
  poNumber: 'PO-000007',
  supplier: { id: 'supplier-2', name: 'Lahore Mills' },
  receivedAt: '2026-11-20T06:00:00.000Z',
  unitLabel: null,
  unitType: 'weight',
  quantity: 20000,
  kaatQuantity: 0,
  unitCost: 42000,
  total: 840000,
  taxAmount: 0,
  ...overrides,
});

const newest = purchase();
const older = purchase({
  purchaseOrderId: 'po-3',
  lineId: 'line-3',
  poNumber: 'PO-000003',
  unitLabel: '500 g',
  supplier: { id: supplier.id, name: supplier.name },
  receivedAt: '2026-11-01T06:00:00.000Z',
  quantity: 50000,
  kaatQuantity: 2000,
  unitCost: 40000,
  total: 2000000,
  taxAmount: 200000,
});

const history = (purchases, page, totalPages) =>
  ok({ purchases, pagination: { page, limit: 20, total: 21, totalPages } });

const routes = {
  ...signedInAs(manager),
  ...catalogRoute([daal, biscuits]),
  'GET /api/suppliers?limit=100&status=active': ok({ suppliers: [supplier] }),
  [`GET /api/purchase-orders/last-purchases?productIds=${daal.id}`]: ok({
    lastPurchases: { [daal.id]: newest },
  }),
  [`GET /api/purchase-orders/last-purchases?productIds=${biscuits.id}%2C${daal.id}`]: ok({
    lastPurchases: { [daal.id]: newest },
  }),
  [`GET /api/purchase-orders/purchase-history?productId=${daal.id}&page=1`]: history(
    [newest, older],
    1,
    2,
  ),
  [`GET /api/purchase-orders/purchase-history?productId=${daal.id}&page=2`]: history(
    [
      purchase({
        purchaseOrderId: 'po-1',
        lineId: 'line-1',
        poNumber: 'PO-000001',
        receivedAt: '2026-10-01T06:00:00.000Z',
      }),
    ],
    2,
    2,
  ),
};

describe('Purchase history on purchase orders', () => {
  beforeEach(() => mockApi(routes));

  it('shows the last cost on each line and every past purchase in History', async () => {
    const { user } = renderApp('/purchase-orders/new');

    const search = await screen.findByRole('combobox', { name: 'Search products' });
    await user.type(search, 'daal');
    await user.click(await screen.findByRole('option', { name: /Daal Mash/ }));
    expect(await screen.findByText('Rs 420/kg')).toBeInTheDocument();
    expect(screen.getByText('20-Nov-2026')).toBeInTheDocument();
    await user.type(search, '8964000000017{Enter}');
    expect(await screen.findByText('Not bought before')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Purchase history of Daal Mash' }));
    const dialog = await screen.findByRole('dialog', { name: 'Purchase history: Daal Mash' });
    const [, first, second] = within(dialog).getAllByRole('row');
    expect(first).toHaveTextContent('20-Nov-2026');
    expect(first).toHaveTextContent('Lahore MillsPO-000007');
    expect(first).toHaveTextContent('20 kg');
    expect(first).toHaveTextContent('Rs 420/kg');
    expect(first).toHaveTextContent('Rs 8,400');
    expect(second).toHaveTextContent('01-Nov-2026');
    expect(second).toHaveTextContent('Karachi TradersPO-000003');
    // Bought as "500 g" packs.
    expect(second).toHaveTextContent('50 kg500 gKaat 2 kg');
    expect(second).toHaveTextContent('Rs 400/kg');
    expect(second).toHaveTextContent('Rs 20,000+ Rs 2,000 tax');

    await user.click(within(dialog).getByRole('button', { name: /Next/ }));
    expect(await within(dialog).findByText('PO-000001')).toBeInTheDocument();
    expect(within(dialog).getByText('Page 2 of 2 (21 total)')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // The form keeps its lines.
    expect(screen.getByLabelText('Quantity of Biscuits · Box of 8')).toHaveValue('8');
  });
});

describe('Purchase history while receiving', () => {
  it('shows the last cost of each line in the receive dialog', async () => {
    const order = {
      id: 'po-9',
      poNumber: 'PO-000009',
      supplier: { id: supplier.id, name: supplier.name },
      status: 'ordered',
      items: [
        {
          id: 'line-1',
          productId: daal.id,
          productName: daal.name,
          unitType: 'weight',
          quantity: 10000,
          unitCost: 43000,
          receivedQuantity: null,
          receivedUnitCost: null,
          kaatQuantity: 0,
          taxAmount: 0,
          location: 'warehouse',
          expiryDate: null,
        },
      ],
      taxes: [],
      orderTotal: 430000,
      receivedTotal: null,
      supplierInvoiceNo: '',
      expectedDate: null,
      notes: '',
      createdBy: { id: manager.id, name: manager.name },
      orderedAt: '2026-12-01T05:00:00.000Z',
      receivedAt: null,
      receivedBy: null,
      cancelledAt: null,
      createdAt: '2026-12-01T04:00:00.000Z',
    };
    mockApi({ ...routes, 'GET /api/purchase-orders/po-9': ok({ purchaseOrder: order }) });
    const { user } = renderApp('/purchase-orders/po-9');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000009' });
    expect(await within(dialog).findByText('Rs 420/kg')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Purchase history of Daal Mash' })).toBeInTheDocument();
  });
});
