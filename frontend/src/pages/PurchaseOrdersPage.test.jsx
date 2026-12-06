import { screen, waitFor, within } from '@testing-library/react';
import { mockApi } from '@/test/mock-api';
import { manager, ok, onePage, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const karachiTraders = { id: 'supplier-1', name: 'Karachi Traders', isActive: true, balance: 0 };
const lahoreFoods = { id: 'supplier-2', name: 'Lahore Foods', isActive: false, balance: 0 };

const orderedPo = {
  id: 'po-1',
  poNumber: 'PO-000001',
  supplier: { id: karachiTraders.id, name: karachiTraders.name },
  status: 'ordered',
  items: [],
  taxes: [],
  orderTotal: 72000,
  receivedTotal: null,
  expectedDate: '2026-12-10T00:00:00.000Z',
  createdAt: '2026-12-01T12:00:00.000Z',
};
const receivedPo = {
  ...orderedPo,
  id: 'po-2',
  poNumber: 'PO-000002',
  supplier: { id: lahoreFoods.id, name: lahoreFoods.name },
  status: 'received',
  orderTotal: 40000,
  receivedTotal: 36000,
  expectedDate: null,
};
const draftPo = {
  ...orderedPo,
  id: 'po-3',
  poNumber: 'PO-000003',
  status: 'draft',
  orderTotal: 50000,
};

const listResponse = (purchaseOrders) =>
  ok({ purchaseOrders, pagination: onePage(purchaseOrders.length) });

const routes = {
  ...signedInAs(manager),
  'GET /api/suppliers?limit=100&status=all': ok({ suppliers: [karachiTraders, lahoreFoods] }),
  'GET /api/purchase-orders?page=1': listResponse([draftPo, orderedPo, receivedPo]),
};

const rowOf = (link) => within(link.closest('tr'));

async function findOrderRows() {
  const table = await screen.findByRole('table', { name: 'Purchase orders' });
  await within(table).findByText('PO-000001');
}

describe('PurchaseOrdersPage', () => {
  it('lists orders with their status and total', async () => {
    mockApi(routes);
    renderApp('/purchase-orders');

    await findOrderRows();
    const orderedLink = screen.getByRole('link', { name: 'PO-000001' });
    expect(orderedLink).toHaveAttribute('href', '/purchase-orders/po-1');
    expect(rowOf(orderedLink).getByText('Karachi Traders')).toBeInTheDocument();
    expect(rowOf(orderedLink).getByText('Ordered')).toBeInTheDocument();
    expect(rowOf(orderedLink).getByText('Rs 720')).toBeInTheDocument();
    expect(rowOf(orderedLink).getByText('10-Dec-2026')).toBeInTheDocument();
    // A received order shows what was received, not what was ordered.
    const receivedRow = rowOf(screen.getByRole('link', { name: 'PO-000002' }));
    expect(receivedRow.getByText('Received')).toBeInTheDocument();
    expect(receivedRow.getByText('Rs 360')).toBeInTheDocument();
  });

  it('filters by status and supplier', async () => {
    const fetchMock = mockApi({
      ...routes,
      'GET /api/purchase-orders?page=1&status=received': listResponse([receivedPo]),
      'GET /api/purchase-orders?page=1&status=received&supplierId=supplier-1': listResponse([]),
    });
    const { user } = renderApp('/purchase-orders');

    await findOrderRows();
    await user.click(screen.getByRole('combobox', { name: 'Filter by status' }));
    await user.click(await screen.findByRole('option', { name: 'Received' }));
    await waitFor(() => expect(screen.queryByText('PO-000001')).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'PO-000002' })).toBeInTheDocument();

    // Inactive suppliers stay in the filter so their old orders can be found.
    await user.click(screen.getByRole('combobox', { name: 'Filter by supplier' }));
    expect(await screen.findByRole('option', { name: 'Lahore Foods' })).toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'Karachi Traders' }));

    expect(await screen.findByText('No purchase orders match your filters.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/purchase-orders?page=1&status=received&supplierId=supplier-1',
      expect.anything(),
    );
  });

  it('offers the actions each status allows', async () => {
    mockApi(routes);
    const { user } = renderApp('/purchase-orders');

    await findOrderRows();
    await user.click(screen.getByRole('button', { name: 'Actions for PO-000003' }));
    const draftMenu = await screen.findByRole('menu');
    expect(within(draftMenu).getByRole('menuitem', { name: 'Edit' })).toHaveAttribute(
      'href',
      '/purchase-orders/po-3/edit',
    );
    expect(within(draftMenu).getByRole('menuitem', { name: 'Mark as ordered' })).toBeInTheDocument();
    expect(within(draftMenu).getByRole('menuitem', { name: 'Receive' })).toHaveAttribute(
      'href',
      '/purchase-orders/po-3?receive=1',
    );
    expect(within(draftMenu).getByRole('menuitem', { name: 'Cancel order' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Actions for PO-000001' }));
    const orderedMenu = await screen.findByRole('menu');
    expect(within(orderedMenu).queryByRole('menuitem', { name: 'Edit' })).not.toBeInTheDocument();
    expect(
      within(orderedMenu).queryByRole('menuitem', { name: 'Mark as ordered' }),
    ).not.toBeInTheDocument();
    expect(within(orderedMenu).getByRole('menuitem', { name: 'Receive' })).toBeInTheDocument();
    expect(within(orderedMenu).getByRole('menuitem', { name: 'Cancel order' })).toBeInTheDocument();
    // A received order has nothing left to do.
    expect(
      screen.queryByRole('button', { name: 'Actions for PO-000002' }),
    ).not.toBeInTheDocument();
  });

  it('marks a draft as ordered from the list after confirmation', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/purchase-orders/po-3/order': ok({ purchaseOrder: { ...draftPo, status: 'ordered' } }),
    });
    const { user } = renderApp('/purchase-orders');

    await findOrderRows();
    await user.click(screen.getByRole('button', { name: 'Actions for PO-000003' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mark as ordered' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Mark as ordered?' });
    await user.click(within(dialog).getByRole('button', { name: 'Mark as ordered' }));

    expect(await screen.findByText('PO-000003 is marked as ordered.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/purchase-orders/po-3/order',
      expect.objectContaining({ method: 'POST' }),
    );
    // The list stays open.
    expect(screen.getByRole('heading', { name: 'Purchase orders' })).toBeInTheDocument();
  });

  it('opens an order when any part of its row is clicked', async () => {
    mockApi({
      ...routes,
      'GET /api/purchase-orders/po-1': ok({ purchaseOrder: orderedPo }),
    });
    const { user } = renderApp('/purchase-orders');

    await findOrderRows();
    await user.click(screen.getByText('Rs 720'));

    expect(await screen.findByRole('heading', { name: /^PO-000001/ })).toBeInTheDocument();
  });

  it('links to a new order and to direct stock-in', async () => {
    mockApi(routes);
    renderApp('/purchase-orders');

    expect(await screen.findByRole('link', { name: 'New purchase order' })).toHaveAttribute(
      'href',
      '/purchase-orders/new',
    );
    expect(screen.getByRole('link', { name: 'Direct stock-in' })).toHaveAttribute(
      'href',
      '/purchase-orders/new?direct=1',
    );
  });

  it('leaves out Receive and direct stock-in for a manager who cannot receive', async () => {
    const permissions = { ...manager.permissions, receivePurchaseOrders: false };
    mockApi({ ...routes, ...signedInAs({ ...manager, permissions }) });
    const { user } = renderApp('/purchase-orders');

    await findOrderRows();
    await user.click(screen.getByRole('button', { name: 'Actions for PO-000001' }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Cancel order' })).toBeInTheDocument();
    expect(within(menu).queryByRole('menuitem', { name: 'Receive' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Direct stock-in' })).not.toBeInTheDocument();
  });
});
