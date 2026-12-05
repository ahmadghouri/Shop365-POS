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
  signedInAs,
} from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const supplier = { id: 'supplier-1', name: 'Karachi Traders', isActive: true, balance: 0 };

const order = {
  id: 'po-1',
  poNumber: 'PO-000001',
  supplier: { id: supplier.id, name: supplier.name },
  status: 'ordered',
  items: [
    {
      id: 'line-1',
      productId: biscuits.id,
      productName: biscuits.name,
      unitType: 'piece',
      quantity: 16,
      unitCost: 4500,
      receivedQuantity: null,
      receivedUnitCost: null,
      location: 'warehouse',
      expiryDate: null,
    },
  ],
  orderTotal: 72000,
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

const routes = {
  ...signedInAs(manager),
  ...catalogRoute([daal, biscuits]),
  'GET /api/suppliers?limit=100&status=active': ok({ suppliers: [supplier] }),
  'GET /api/purchase-orders/po-1': ok({ purchaseOrder: order }),
};

describe('PurchaseOrderFormPage', () => {
  it('saves a draft where a scanned box adds its packets', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/purchase-orders': ok({ purchaseOrder: { ...order, status: 'draft' } }, 201),
    });
    const { user } = renderApp('/purchase-orders/new');

    await user.click(await screen.findByRole('combobox', { name: 'Supplier' }));
    await user.click(await screen.findByRole('option', { name: 'Karachi Traders' }));
    const search = screen.getByRole('combobox', { name: 'Search products' });
    await user.type(search, '8964000000017{Enter}');
    await user.type(search, '8964000000017{Enter}');
    expect(screen.getByLabelText('Quantity of Biscuits')).toHaveValue('16');
    await user.type(screen.getByLabelText('Cost of Biscuits per piece'), '45');
    expect(screen.getByText('Total: Rs 720')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(await screen.findByRole('heading', { name: /PO-000001/ })).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/purchase-orders')).toEqual({
      supplierId: supplier.id,
      items: [{ productId: biscuits.id, quantity: 16, unitCost: 4500 }],
      notes: '',
    });
  });

  it('asks for a supplier and a cost before saving', async () => {
    const fetchMock = mockApi(routes);
    const { user } = renderApp('/purchase-orders/new');

    await user.click(await screen.findByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Choose a supplier.')).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: 'Supplier' }));
    await user.click(await screen.findByRole('option', { name: 'Karachi Traders' }));
    await user.type(screen.getByRole('combobox', { name: 'Search products' }), '2000000000015{Enter}');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(
      await screen.findByText('Enter the quantity and cost for Daal Mash.'),
    ).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/purchase-orders')).toBeUndefined();
  });

  it('names the line the server rejects', async () => {
    mockApi({
      ...routes,
      'POST /api/purchase-orders': apiError(
        400,
        'VALIDATION_ERROR',
        'Please check the highlighted fields',
        [{ field: 'items.0.quantity', message: 'Quantity is too large' }],
      ),
    });
    const { user } = renderApp('/purchase-orders/new');

    await user.click(await screen.findByRole('combobox', { name: 'Supplier' }));
    await user.click(await screen.findByRole('option', { name: 'Karachi Traders' }));
    await user.type(screen.getByRole('combobox', { name: 'Search products' }), '8964000000017{Enter}');
    await user.type(screen.getByLabelText('Cost of Biscuits per piece'), '45');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(await screen.findByText('Biscuits: Quantity is too large.')).toBeInTheDocument();
  });

  it('leaves out an unchanged supplier when saving a draft', async () => {
    const draft = { ...order, status: 'draft' };
    const fetchMock = mockApi({
      ...routes,
      // The draft's supplier was deactivated, so it is not in the active list.
      'GET /api/suppliers?limit=100&status=active': ok({ suppliers: [] }),
      'GET /api/purchase-orders/po-1': ok({ purchaseOrder: draft }),
      'PATCH /api/purchase-orders/po-1': ok({ purchaseOrder: draft }),
    });
    const { user } = renderApp('/purchase-orders/po-1/edit');

    await user.click(await screen.findByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('heading', { name: /^PO-000001/ })).toBeInTheDocument();
    expect(lastBody(fetchMock, 'PATCH', '/api/purchase-orders/po-1')).toEqual({
      items: [{ productId: biscuits.id, quantity: 16, unitCost: 4500 }],
      notes: '',
      expectedDate: null,
    });
  });
});

describe('PurchaseOrderDetailPage', () => {
  it('receives a delivery with a changed quantity, expiry and part payment', async () => {
    const received = { ...order, status: 'received' };
    const fetchMock = mockApi({
      ...routes,
      'POST /api/purchase-orders/po-1/receive': ok({ purchaseOrder: received, supplier }),
    });
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });
    expect(within(dialog).getByText('To warehouse')).toBeInTheDocument();
    const quantity = within(dialog).getByLabelText('Received quantity of Biscuits');
    await user.clear(quantity);
    await user.type(quantity, '8');
    await user.click(within(dialog).getByLabelText('Expiry date of Biscuits'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Choose the Year' }), '2027');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Choose the Month' }), '2');
    await user.click(screen.getByRole('button', { name: /March 31st, 2027/ }));
    await user.type(within(dialog).getByLabelText('Supplier invoice number (optional)'), 'INV-77');
    const paid = within(dialog).getByLabelText('Paid now');
    await user.clear(paid);
    await user.type(paid, '100');
    await user.click(within(dialog).getByRole('button', { name: 'Receive Rs 360' }));

    expect(await screen.findByText('PO-000001 was received into stock.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/purchase-orders/po-1/receive')).toEqual({
      items: [{ lineId: 'line-1', quantity: 8, unitCost: 4500, expiryDate: '2027-03-31' }],
      supplierInvoiceNo: 'INV-77',
      paidAmount: 10000,
    });
  });

  it('names the products that can no longer be received', async () => {
    mockApi({
      ...routes,
      'POST /api/purchase-orders/po-1/receive': apiError(
        400,
        'PRODUCT_UNAVAILABLE',
        'Some products are missing or inactive',
        [{ productId: biscuits.id }],
      ),
    });
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });
    await user.click(within(dialog).getByRole('button', { name: 'Receive Rs 720' }));

    expect(
      await within(dialog).findByText('Some products are missing or inactive: Biscuits.'),
    ).toBeInTheDocument();
  });

  it('shows where stock goes from the product as it is now', async () => {
    mockApi({ ...routes, ...catalogRoute([daal, { ...biscuits, shopOnly: true }]) });
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });

    expect(await within(dialog).findByText('To shop')).toBeInTheDocument();
  });

  it('opens the receive dialog at once for direct stock-in', async () => {
    mockApi(routes);
    renderApp('/purchase-orders/po-1?receive=1');

    expect(await screen.findByRole('dialog', { name: 'Receive PO-000001' })).toBeInTheDocument();
  });

  it('cancels an order after confirmation', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/purchase-orders/po-1/cancel': ok({
        purchaseOrder: { ...order, status: 'cancelled' },
      }),
    });
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Cancel this order?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel order' }));

    expect(await screen.findByText('PO-000001 was cancelled.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/purchase-orders/po-1/cancel',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
