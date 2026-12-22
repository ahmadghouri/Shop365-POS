import { screen, within } from '@testing-library/react';
import { mockApi } from '@/test/mock-api';
import {
  apiError,
  catalogRoute,
  daal,
  lastBody,
  manager,
  ok,
  onePage,
  signedInAs,
  superAdmin,
} from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const daalRef = { id: daal.id, name: daal.name, unitType: 'weight' };
const managerRef = { id: manager.id, name: manager.name };

describe('MovementsPage', () => {
  it('shows each change with its sign and the balance after it', async () => {
    mockApi({
      ...signedInAs(manager),
      'GET /api/inventory/movements?page=1': ok({
        movements: [
          {
            id: 'movement-1',
            product: daalRef,
            location: 'shop',
            type: 'sale',
            quantity: -1500,
            balanceAfter: 1500,
            unitCost: null,
            reason: null,
            note: '',
            ref: null,
            createdBy: managerRef,
            createdAt: '2026-12-01T06:00:00.000Z',
          },
          {
            id: 'movement-2',
            product: daalRef,
            location: 'warehouse',
            type: 'adjustment',
            quantity: 2000,
            balanceAfter: 22000,
            unitCost: 41000,
            reason: 'stock_in',
            note: 'Opening delivery',
            ref: null,
            createdBy: managerRef,
            createdAt: '2026-12-01T05:00:00.000Z',
          },
          {
            id: 'movement-3',
            product: daalRef,
            location: 'shop',
            type: 'sale',
            quantity: -500,
            balanceAfter: 3000,
            unitCost: null,
            reason: null,
            note: '',
            ref: { kind: 'sale', id: 'sale-9' },
            onlineOrder: 'S365-B90001',
            createdBy: managerRef,
            createdAt: '2026-12-01T04:00:00.000Z',
          },
        ],
        pagination: onePage(3),
      }),
    });
    renderApp('/inventory/movements');

    const saleRow = (await screen.findByText('-1.5 kg')).closest('tr');
    expect(within(saleRow).getByText('Sale')).toBeInTheDocument();
    expect(within(saleRow).getByText('1.5 kg')).toBeInTheDocument();
    const stockInRow = screen.getByText('+2 kg').closest('tr');
    expect(within(stockInRow).getByText('Adjustment: Stock in')).toBeInTheDocument();
    expect(within(stockInRow).getByText('22 kg')).toBeInTheDocument();
    const onlineRow = screen.getByText('-500 g').closest('tr');
    expect(within(onlineRow).getByText('Sale (Shop365 online)')).toBeInTheDocument();
    expect(within(onlineRow).getByText('Shop365')).toBeInTheDocument();
    expect(within(onlineRow).getByText('Order S365-B90001')).toBeInTheDocument();
  });
});

describe('TransfersPage', () => {
  const routes = {
    ...signedInAs(manager),
    ...catalogRoute(),
    'GET /api/inventory/transfers?page=1': ok({ transfers: [], pagination: onePage(0) }),
  };

  async function scanIntoTransfer(user) {
    await user.click(await screen.findByRole('button', { name: 'New transfer' }));
    const dialog = await screen.findByRole('dialog', { name: 'New transfer' });
    const search = await within(dialog).findByRole('combobox', { name: 'Search products' });
    await user.type(search, '2000000000015{Enter}');
    await user.type(search, '2000000000015{Enter}');
    return dialog;
  }

  it('moves scanned units from the warehouse to the shop', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/inventory/transfers': ok({ transfer: { transferNumber: 'TRF-000001' } }, 201),
    });
    const { user } = renderApp('/inventory/transfers');

    const dialog = await scanIntoTransfer(user);
    // Two scans of the 500 g barcode make one 1 kg line.
    expect(within(dialog).getByLabelText('Quantity of Daal Mash')).toHaveValue('1');
    await user.click(within(dialog).getByRole('button', { name: 'Move to shop' }));

    expect(await screen.findByText('Transfer TRF-000001 is done.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/inventory/transfers')).toEqual({
      clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      from: 'warehouse',
      to: 'shop',
      items: [{ productId: daal.id, quantity: 1000 }],
    });
  });

  it('names the products that are short', async () => {
    mockApi({
      ...routes,
      'POST /api/inventory/transfers': apiError(409, 'INSUFFICIENT_STOCK', 'Not enough stock', [
        { productId: daal.id, location: 'warehouse', available: 200 },
      ]),
    });
    const { user } = renderApp('/inventory/transfers');

    const dialog = await scanIntoTransfer(user);
    await user.click(within(dialog).getByRole('button', { name: 'Move to shop' }));

    expect(
      await within(dialog).findByText('Not enough stock: Daal Mash (only 200 g in the warehouse).'),
    ).toBeInTheDocument();
  });

  it('names the product the server refuses to transfer', async () => {
    mockApi({
      ...routes,
      'POST /api/inventory/transfers': apiError(
        400,
        'SHOP_ONLY_PRODUCT',
        'Shop-only products cannot be transferred',
        [{ productId: daal.id, productName: daal.name }],
      ),
    });
    const { user } = renderApp('/inventory/transfers');

    const dialog = await scanIntoTransfer(user);
    await user.click(within(dialog).getByRole('button', { name: 'Move to shop' }));

    expect(
      await within(dialog).findByText('Shop-only products cannot be transferred: Daal Mash.'),
    ).toBeInTheDocument();
  });

  it('does not add a shop-only product', async () => {
    mockApi({ ...routes, ...catalogRoute([{ ...daal, shopOnly: true }]) });
    const { user } = renderApp('/inventory/transfers');

    await user.click(await screen.findByRole('button', { name: 'New transfer' }));
    const dialog = await screen.findByRole('dialog', { name: 'New transfer' });
    const search = await within(dialog).findByRole('combobox', { name: 'Search products' });
    await user.type(search, '2000000000015{Enter}');

    expect(
      await screen.findByText('Daal Mash is kept in the shop only, so it cannot be transferred.'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Quantity of Daal Mash')).not.toBeInTheDocument();
  });

  it('clears the search on Esc and keeps the dialog with its lines', async () => {
    mockApi(routes);
    const { user } = renderApp('/inventory/transfers');

    const dialog = await scanIntoTransfer(user);
    const search = within(dialog).getByRole('combobox', { name: 'Search products' });
    await user.type(search, 'bisc{Escape}');

    expect(search).toHaveValue('');
    expect(screen.getByRole('dialog', { name: 'New transfer' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Quantity of Daal Mash')).toHaveValue('1');

    // With an empty search, Esc closes the dialog as usual.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'New transfer' })).not.toBeInTheDocument();
  });

  it('asks for products before sending', async () => {
    const fetchMock = mockApi(routes);
    const { user } = renderApp('/inventory/transfers');

    await user.click(await screen.findByRole('button', { name: 'New transfer' }));
    const dialog = await screen.findByRole('dialog', { name: 'New transfer' });
    await user.click(within(dialog).getByRole('button', { name: 'Move to shop' }));

    expect(await within(dialog).findByText('Add at least one product.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/inventory/transfers')).toBeUndefined();
  });
});

describe('ExpiryPage', () => {
  const expiredBatchRoutes = {
    'GET /api/inventory/batches?page=1&status=expired': ok({
      batches: [
        {
          id: 'batch-1',
          product: daalRef,
          location: 'shop',
          expiryDate: '2026-11-30T00:00:00.000Z',
          quantity: 750,
          receivedAt: '2026-10-01T05:00:00.000Z',
        },
      ],
      pagination: onePage(1),
    }),
  };
  const expiredWriteOff = (status) => ({
    writeOff: { id: 'wo-1', writeOffNumber: 'WO-000004', status, items: [] },
  });

  it('sends a manager\'s expired batch for approval as a write-off', async () => {
    const fetchMock = mockApi({
      ...signedInAs(manager),
      ...expiredBatchRoutes,
      'POST /api/write-offs': ok(expiredWriteOff('pending'), 201),
    });
    const { user } = renderApp('/inventory/expiry');

    const row = (await screen.findByText('Daal Mash')).closest('tr');
    expect(within(row).getByText('750 g')).toBeInTheDocument();
    expect(within(row).getByText('30-Nov-2026')).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Remove Daal Mash batch' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Ask to remove expired stock?' });
    await user.click(within(dialog).getByRole('button', { name: 'Send for approval' }));

    expect(
      await screen.findByText(
        'WO-000004 is sent for approval. The stock goes out once it is approved.',
      ),
    ).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/write-offs')).toEqual({
      clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      items: [
        { productId: daal.id, location: 'shop', quantity: 750, reason: 'expiry', batchId: 'batch-1' },
      ],
    });
  });

  it('removes an expired batch at once for the owner', async () => {
    mockApi({
      ...signedInAs(superAdmin),
      ...expiredBatchRoutes,
      'POST /api/write-offs': ok(expiredWriteOff('approved'), 201),
    });
    const { user } = renderApp('/inventory/expiry');

    const row = (await screen.findByText('Daal Mash')).closest('tr');
    await user.click(within(row).getByRole('button', { name: 'Remove Daal Mash batch' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove expired stock?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove stock' }));

    expect(
      await screen.findByText('750 g of Daal Mash was removed as expired (WO-000004).'),
    ).toBeInTheDocument();
  });
});
