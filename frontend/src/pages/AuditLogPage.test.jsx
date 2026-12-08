import { screen, within } from '@testing-library/react';
import { mockApi } from '@/test/mock-api';
import { manager, ok, onePage, signedInAs, superAdmin } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const priceChange = {
  id: 'log-1',
  actor: { id: superAdmin.id, name: superAdmin.name },
  action: 'product.update',
  entityType: 'product',
  entityId: 'product-1',
  entityLabel: 'Daal Mash',
  changes: [
    { field: 'salePrice', from: 48000, to: 50000 },
    { field: 'isActive', from: true, to: false },
    { field: 'stock.shop', from: 0, to: 6000, unitType: 'weight' },
  ],
  createdAt: '2026-12-02T05:00:00.000Z',
};
const payment = {
  id: 'log-2',
  actor: { id: manager.id, name: manager.name },
  action: 'supplier_payment.create',
  entityType: 'supplier_payment',
  entityId: 'payment-1',
  entityLabel: 'PAY-000001 (Karachi Traders)',
  changes: [{ field: 'amount', from: null, to: 100000 }],
  createdAt: '2026-12-02T06:00:00.000Z',
};
/** A sale synced from an offline till, which charged the older price of a unit. */
const offlinePrice = {
  id: 'log-3',
  actor: { id: manager.id, name: manager.name },
  action: 'sale.offline_price',
  entityType: 'sale',
  entityId: 'sale-9',
  entityLabel: 'INV-000009',
  changes: [{ field: 'Daal Mash 500 g', from: 25000, to: 24000 }],
  createdAt: '2026-12-02T07:00:00.000Z',
};

const routes = {
  ...signedInAs(superAdmin),
  'GET /api/admin/users?limit=100': ok({ users: [superAdmin, manager], pagination: onePage(2) }),
  'GET /api/audit-logs?page=1': ok({
    entries: [offlinePrice, payment, priceChange],
    pagination: onePage(3),
  }),
  'GET /api/audit-logs?page=1&action=product.update': ok({
    entries: [priceChange],
    pagination: onePage(1),
  }),
};

// The whole app renders, so the first load can take a while.
const LOAD = { timeout: 5000 };

const rowFor = (text) => within(screen.getByText(text).closest('tr'));

describe('AuditLogPage', () => {
  it('shows who changed what and when, with the changed fields', async () => {
    mockApi(routes);
    renderApp('/audit-log');

    expect(await screen.findByText('Daal Mash', {}, LOAD)).toBeInTheDocument();
    const row = rowFor('Daal Mash');
    expect(row.getByText(superAdmin.name)).toBeInTheDocument();
    expect(row.getByText('Product changed')).toBeInTheDocument();
    expect(row.getByText('Price: Rs 480 → Rs 500')).toBeInTheDocument();
    expect(row.getByText('Active: Yes → No')).toBeInTheDocument();
    expect(row.getByText('Shop stock: 0 g → 6 kg')).toBeInTheDocument();
    expect(row.getByText('02-Dec-2026, 10:00 am')).toBeInTheDocument();
    expect(rowFor('PAY-000001 (Karachi Traders)').getByText('Amount: Rs 1,000')).toBeInTheDocument();
    const offlineRow = rowFor('INV-000009');
    expect(offlineRow.getByText('Offline sale at an older price')).toBeInTheDocument();
    expect(offlineRow.getByText('Daal Mash 500 g: Rs 250 → Rs 240')).toBeInTheDocument();
  });

  it('filters by action', async () => {
    const fetchMock = mockApi(routes);
    const { user } = renderApp('/audit-log');

    await screen.findByText('PAY-000001 (Karachi Traders)', {}, LOAD);
    await user.click(screen.getByRole('combobox', { name: 'Filter by action' }));
    await user.click(await screen.findByRole('option', { name: 'Product changed' }));

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/audit-logs?page=1&action=product.update',
      expect.anything(),
    );
    await screen.findByText('Daal Mash');
    expect(screen.queryByText('PAY-000001 (Karachi Traders)')).not.toBeInTheDocument();
  });

  it('keeps managers out', async () => {
    mockApi(signedInAs(manager));
    renderApp('/audit-log');

    expect(await screen.findByRole('heading', { name: /Welcome/ }, LOAD)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Audit log' })).not.toBeInTheDocument();
  });
});
