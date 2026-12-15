import { screen, waitFor, within } from '@testing-library/react';
import { mockApi, permissionsWith } from '@/test/mock-api';
import { lastBody, manager, ok, settings, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

// Drafted when oil ran low: 10 sold in 30 days, so 12 ordered at the last cost of Rs 300.
const draft = {
  id: 'po-auto-1',
  poNumber: 'PO-000007',
  supplier: { id: 'supplier-1', name: 'Ahmed Traders' },
  status: 'draft',
  source: 'auto',
  items: [
    {
      id: 'line-1',
      productId: 'oil',
      productName: 'Cooking Oil',
      unitId: null,
      unitLabel: null,
      unitType: 'piece',
      quantity: 12,
      unitCost: 30000,
      receivedQuantity: null,
      receivedUnitCost: null,
      kaatQuantity: 0,
      taxAmount: 0,
      location: 'warehouse',
      expiryDate: null,
      stock: { warehouse: 4, shop: 16, total: 20 },
      soldQuantity: 10,
    },
  ],
  taxes: [],
  orderTotal: 360000,
  receivedTotal: null,
  supplierInvoiceNo: '',
  expectedDate: null,
  notes: 'Drafted automatically when the stock ran low.',
  createdBy: null,
  orderedAt: null,
  receivedAt: null,
  receivedBy: null,
  cancelledAt: null,
  createdAt: '2026-12-09T07:00:00.000Z',
};

const lowProducts = [
  {
    productId: 'salt',
    name: 'Salt',
    unitType: 'piece',
    stock: { warehouse: 2, shop: 0, total: 2 },
    soldQuantity: 3,
    quantity: 4,
    supplier: null,
    reason: 'no_supplier',
  },
  {
    productId: 'sugar',
    name: 'Sugar',
    unitType: 'weight',
    stock: { warehouse: 3000, shop: 0, total: 3000 },
    soldQuantity: 5000,
    quantity: 6000,
    supplier: { id: 'supplier-1', name: 'Ahmed Traders' },
    reason: null,
  },
];

const autoOrders = (purchaseOrders, extraPercent = 20) =>
  ok({ salesDays: 30, extraPercent, purchaseOrders, lowProducts });

const EXTRA_PERCENT_PATH = '/api/purchase-orders/auto/extra-percent';

describe('AutoOrdersPage', () => {
  it('shows each draft with the stock and sales behind it, and the low products on no order', async () => {
    mockApi({ ...signedInAs(manager), 'GET /api/purchase-orders/auto': autoOrders([draft]) });
    renderApp('/purchase-orders/auto');

    const card = (await screen.findByRole('heading', { name: 'Ahmed Traders' })).closest(
      '[data-slot="card"]',
    );
    const line = within(card).getByRole('cell', { name: 'Cooking Oil' }).closest('tr');
    expect(line).toHaveTextContent('4 pcs warehouse, 16 pcs shop');
    expect(line).toHaveTextContent('10 pcs');
    expect(line).toHaveTextContent('12 pcs');
    expect(line).toHaveTextContent('Rs 300');
    expect(card).toHaveTextContent('Order totalRs 3,600');
    expect(within(card).getByRole('link', { name: 'PO-000007' })).toHaveAttribute(
      'href',
      '/purchase-orders/po-auto-1',
    );
    expect(within(card).getByRole('link', { name: 'Edit' })).toHaveAttribute(
      'href',
      '/purchase-orders/po-auto-1/edit',
    );
    expect(screen.getByText(/last 30 days' sales plus 20%/)).toBeInTheDocument();

    const low = screen.getByRole('heading', { name: 'Low stock on no order' }).closest(
      '[data-slot="card"]',
    );
    expect(within(low).getByRole('cell', { name: 'Salt' }).closest('tr')).toHaveTextContent(
      'Never received from a supplier',
    );
    expect(within(low).getByRole('cell', { name: 'Sugar' }).closest('tr')).toHaveTextContent(
      'Check low stock now drafts 6 kg.',
    );
    expect(screen.getByRole('link', { name: 'Auto orders' }).closest('li')).toHaveTextContent(
      'Auto orders1',
    );
  });

  it('moves a draft to the purchase orders once it is marked as ordered', async () => {
    let drafts = [draft];
    const fetchMock = mockApi({
      ...signedInAs(manager),
      'GET /api/purchase-orders/auto': () => autoOrders(drafts),
      'POST /api/purchase-orders/po-auto-1/order': () => {
        drafts = [];
        return ok({ purchaseOrder: { ...draft, status: 'ordered' } });
      },
    });
    const { user } = renderApp('/purchase-orders/auto');

    await user.click(await screen.findByRole('button', { name: 'Mark as ordered' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Mark as ordered?' });
    await user.click(within(dialog).getByRole('button', { name: 'Mark as ordered' }));

    expect(await screen.findByText('No automatic drafts to check.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/purchase-orders/po-auto-1/order',
      expect.objectContaining({ method: 'POST' }),
    );
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Auto orders' }).closest('li')).toHaveTextContent(
        /^Auto orders$/,
      ),
    );
  });

  it('drafts the low products on request', async () => {
    mockApi({
      ...signedInAs(manager),
      'GET /api/purchase-orders/auto': autoOrders([]),
      'POST /api/purchase-orders/auto/check': ok({ drafted: 1 }),
    });
    const { user } = renderApp('/purchase-orders/auto');

    await user.click(await screen.findByRole('button', { name: 'Check low stock now' }));

    expect(await screen.findByText('1 product(s) added to drafts.')).toBeInTheDocument();
  });

  it('shows the extra percent and saves a new one for the next drafts', async () => {
    let extraPercent = 20;
    const fetchMock = mockApi({
      ...signedInAs(manager),
      'GET /api/purchase-orders/auto': () => autoOrders([], extraPercent),
      [`PUT ${EXTRA_PERCENT_PATH}`]: ({ body }) => {
        extraPercent = body.extraPercent;
        return ok({ settings: { ...settings, reorderExtraPercent: extraPercent } });
      },
    });
    const { user } = renderApp('/purchase-orders/auto');

    const input = await screen.findByLabelText('Extra on top of sales (%)');
    expect(input).toHaveValue(20);
    await user.clear(input);
    await user.type(input, '201');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Enter a whole number from 0 to 200')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'PUT', EXTRA_PERCENT_PATH)).toBeUndefined();

    await user.clear(input);
    await user.type(input, '30');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('New drafts will order the sales plus 30%.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'PUT', EXTRA_PERCENT_PATH)).toEqual({ extraPercent: 30 });
    expect(await screen.findByText(/last 30 days' sales plus 30%/)).toBeInTheDocument();
    expect(screen.getByLabelText('Extra on top of sales (%)')).toHaveValue(30);
  });

  it('lets a manager without purchase orders only look', async () => {
    mockApi({
      ...signedInAs({ ...manager, permissions: permissionsWith(true, { purchaseOrders: false }) }),
      'GET /api/purchase-orders/auto': autoOrders([draft]),
    });
    renderApp('/purchase-orders/auto');

    expect(await screen.findByRole('heading', { name: 'Ahmed Traders' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as ordered' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check low stock now' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.getByText(/last 30 days' sales plus 20%/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Extra on top of sales (%)')).not.toBeInTheDocument();
  });
});
