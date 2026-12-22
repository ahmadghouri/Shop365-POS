import { screen, waitFor, within } from '@testing-library/react';
import { resizeImage } from '@/lib/image';
import { mockApi, permissionsWith } from '@/test/mock-api';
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

// jsdom has no canvas, so photo resizing is mocked.
jest.mock('@/lib/image', () => ({
  ...jest.requireActual('@/lib/image'),
  resizeImage: jest.fn(),
}));

beforeEach(() => {
  resizeImage.mockResolvedValue(new Blob(['webp-bytes'], { type: 'image/webp' }));
  URL.createObjectURL = jest.fn(() => 'blob:photo');
  URL.revokeObjectURL = jest.fn();
});

const cashAccount = {
  id: 'account-cash',
  name: 'Cash in shop',
  type: 'cash',
  bankName: '',
  accountTitle: '',
  accountNumber: '',
  openingBalance: 0,
  balance: 500_000,
  isActive: true,
  createdAt: '2026-11-01T05:00:00.000Z',
};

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
      kaatQuantity: 0,
      taxAmount: 0,
      location: 'warehouse',
      expiryDate: null,
    },
  ],
  taxes: [],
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
  'GET /api/money-accounts?status=active': ok({ accounts: [cashAccount] }),
};

describe('PurchaseOrderFormPage', () => {
  it('saves a draft where a scanned box adds its packets to a "Box of 8" line', async () => {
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
    expect(screen.getByLabelText('Quantity of Biscuits · Box of 8')).toHaveValue('16');
    await user.type(screen.getByLabelText('Cost of Biscuits · Box of 8 per piece'), '45');
    expect(screen.getByText('Total: Rs 720')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(await screen.findByRole('heading', { name: /PO-000001/ })).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/purchase-orders')).toEqual({
      supplierId: supplier.id,
      items: [{ productId: biscuits.id, unitId: 'unit-box', quantity: 16, unitCost: 4500 }],
      taxes: [],
      discount: null,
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
      await screen.findByText('Enter the quantity and cost for Daal Mash · 500 g.'),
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
    await user.type(screen.getByLabelText('Cost of Biscuits · Box of 8 per piece'), '45');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(await screen.findByText('Biscuits · Box of 8: Quantity is too large.')).toBeInTheDocument();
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
      taxes: [],
      discount: null,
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
      'POST /api/attachments': ok(
        { attachment: { id: 'photo-1', contentType: 'image/webp', size: 10 } },
        201,
      ),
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
    expect(within(dialog).queryByRole('combobox', { name: 'From account' })).not.toBeInTheDocument();
    const paid = within(dialog).getByLabelText('Paid now');
    await user.clear(paid);
    await user.type(paid, '100');
    const account = within(dialog).getByRole('combobox', { name: 'From account' });
    expect(await within(account).findByText('Cash in shop (Cash, Rs 5,000)')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Paid to (optional)'), 'Driver Aslam');
    await user.type(within(dialog).getByLabelText('Reference (optional)'), 'Slip 12');
    await user.upload(
      within(dialog).getByLabelText('Photos (receipt, bank slip)'),
      new File(['raw'], 'bill.jpg', { type: 'image/jpeg' }),
    );
    expect(await within(dialog).findByRole('img', { name: 'Photo 1' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Receive Rs 360' }));

    expect(await screen.findByText('PO-000001 was received into stock.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/purchase-orders/po-1/receive')).toEqual({
      items: [{ lineId: 'line-1', quantity: 8, unitCost: 4500, expiryDate: '2027-03-31' }],
      supplierInvoiceNo: 'INV-77',
      paidAmount: 10000,
      accountId: 'account-cash',
      paidTo: 'Driver Aslam',
      reference: 'Slip 12',
      attachmentIds: ['photo-1'],
      taxes: [],
      discount: null,
    });
  });

  it('asks for the account a payment comes from', async () => {
    const fetchMock = mockApi({
      ...routes,
      'GET /api/money-accounts?status=active': ok({ accounts: [] }),
    });
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });
    const paid = within(dialog).getByLabelText('Paid now');
    await user.clear(paid);
    await user.type(paid, '100');
    await user.click(within(dialog).getByRole('button', { name: 'Receive Rs 720' }));

    expect(
      await within(dialog).findByText('Choose the account the payment comes from.'),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/purchase-orders/po-1/receive',
      expect.anything(),
    );
  });

  it('receives with kaat and shows what goes into stock', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/purchase-orders/po-1/receive': ok({
        purchaseOrder: { ...order, status: 'received' },
        supplier,
      }),
    });
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });
    expect(within(dialog).getByText('In stock: 16 pcs')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Kaat of Biscuits'), '2');
    expect(within(dialog).getByText('In stock: 14 pcs')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Receive Rs 720' }));

    await waitFor(() =>
      expect(lastBody(fetchMock, 'POST', '/api/purchase-orders/po-1/receive')).toEqual({
        items: [{ lineId: 'line-1', quantity: 16, unitCost: 4500, kaatQuantity: 2 }],
        paidAmount: 0,
        taxes: [],
        discount: null,
      }),
    );
  });

  it('hides "Paid now" without the supplierPayments permission', async () => {
    const fetchMock = mockApi({
      ...routes,
      ...signedInAs({ ...manager, permissions: permissionsWith(true, { supplierPayments: false }) }),
      'POST /api/purchase-orders/po-1/receive': ok({
        purchaseOrder: { ...order, status: 'received' },
        supplier,
      }),
    });
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });
    expect(within(dialog).queryByLabelText('Paid now')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Receive Rs 720' }));

    await waitFor(() =>
      expect(lastBody(fetchMock, 'POST', '/api/purchase-orders/po-1/receive')).toMatchObject({
        paidAmount: 0,
      }),
    );
  });

  it('shows the server kaat error on its line', async () => {
    mockApi({
      ...routes,
      'POST /api/purchase-orders/po-1/receive': apiError(400, 'VALIDATION_ERROR', 'Invalid data', [
        {
          field: 'items.0.kaatQuantity',
          message: 'Kaat cannot be more than the received quantity',
        },
      ]),
    });
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });
    const kaat = within(dialog).getByLabelText('Kaat of Biscuits');
    await user.type(kaat, '20');
    await user.click(within(dialog).getByRole('button', { name: 'Receive Rs 720' }));

    expect(
      await within(dialog).findByText('Kaat cannot be more than the received quantity'),
    ).toBeInTheDocument();
    expect(kaat).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows the kaat of a received order per line', async () => {
    const received = {
      ...order,
      status: 'received',
      receivedTotal: 72000,
      items: [{ ...order.items[0], receivedQuantity: 16, receivedUnitCost: 4500, kaatQuantity: 2 }],
    };
    mockApi({ ...routes, 'GET /api/purchase-orders/po-1': ok({ purchaseOrder: received }) });
    renderApp('/purchase-orders/po-1');

    const lines = await screen.findByRole('table', { name: 'Order lines' });
    expect(within(lines).getByRole('columnheader', { name: 'Kaat' })).toBeInTheDocument();
    expect(within(lines).getByText('2 pcs')).toBeInTheDocument();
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

  it('does not offer Receive to a manager who cannot receive, even with ?receive=1', async () => {
    const permissions = { ...manager.permissions, receivePurchaseOrders: false };
    mockApi({ ...routes, ...signedInAs({ ...manager, permissions }) });
    renderApp('/purchase-orders/po-1?receive=1');

    expect(await screen.findByRole('button', { name: 'Cancel order' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Receive' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('refetches the signed-in user when the server says an action is turned off', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/purchase-orders/po-1/cancel': apiError(
        403,
        'PERMISSION_DENIED',
        'The owner has turned this off for your account.',
      ),
      'GET /api/auth/me': ok({
        user: { ...manager, permissions: { ...manager.permissions, purchaseOrders: false } },
      }),
    });
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Cancel this order?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel order' }));

    expect(
      await screen.findByText('The owner has turned this off for your account.'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument(),
    );
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/me', expect.anything());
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

describe('purchase taxes', () => {
  const taxed = {
    ...order,
    status: 'received',
    taxes: [{ name: 'GST', type: 'percent', value: 2000, amount: 14400 }],
    receivedTotal: 86400,
  };

  it('adds a tax on the order form and saves it with the draft', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/purchase-orders': ok({ purchaseOrder: { ...order, status: 'draft' } }, 201),
    });
    const { user } = renderApp('/purchase-orders/new');

    await user.click(await screen.findByRole('combobox', { name: 'Supplier' }));
    await user.click(await screen.findByRole('option', { name: 'Karachi Traders' }));
    await user.type(screen.getByRole('combobox', { name: 'Search products' }), '8964000000017{Enter}');
    await user.type(screen.getByLabelText('Cost of Biscuits · Box of 8 per piece'), '90');
    expect(screen.getByText('Total: Rs 720')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add tax' }));
    await user.type(screen.getByLabelText('Tax 1 name'), 'GST');
    await user.type(screen.getByLabelText('Tax 1 value'), '20');

    expect(screen.getByLabelText('Bill total')).toHaveTextContent(
      'SubtotalRs 720GST (20%)Rs 144TotalRs 864',
    );
    expect(screen.getByText('With tax: Rs 108')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() =>
      expect(lastBody(fetchMock, 'POST', '/api/purchase-orders')).toMatchObject({
        taxes: [{ name: 'GST', type: 'percent', value: 2000 }],
      }),
    );
  });

  it('starts the receive dialog with the order taxes', async () => {
    const ordered = { ...taxed, status: 'ordered', receivedTotal: null, orderTotal: 86400 };
    const fetchMock = mockApi({
      ...routes,
      'GET /api/purchase-orders/po-1': ok({ purchaseOrder: ordered }),
      'POST /api/purchase-orders/po-1/receive': ok({ purchaseOrder: taxed, supplier }),
    });
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });
    expect(within(dialog).getByLabelText('Tax 1 name')).toHaveValue('GST');
    expect(within(dialog).getByText('With tax: Rs 54')).toBeInTheDocument();
    const value = within(dialog).getByLabelText('Tax 1 value');
    await user.clear(value);
    await user.type(value, '10');
    await user.click(within(dialog).getByRole('button', { name: 'Receive Rs 792' }));

    await waitFor(() =>
      expect(lastBody(fetchMock, 'POST', '/api/purchase-orders/po-1/receive')).toMatchObject({
        taxes: [{ name: 'GST', type: 'percent', value: 1000 }],
      }),
    );
  });

  it('adds percent and fixed taxes on receiving and shows the cost with tax', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/purchase-orders/po-1/receive': ok({ purchaseOrder: taxed, supplier }),
    });
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });
    expect(within(dialog).queryByLabelText('Bill total')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Add tax' }));
    await user.type(within(dialog).getByLabelText('Tax 1 name'), 'GST');
    await user.type(within(dialog).getByLabelText('Tax 1 value'), '20');
    await user.click(within(dialog).getByRole('button', { name: 'Add tax' }));
    await user.type(within(dialog).getByLabelText('Tax 2 name'), 'Freight');
    await user.click(within(dialog).getByRole('combobox', { name: 'Tax 2 type' }));
    await user.click(await screen.findByRole('option', { name: 'Fixed amount' }));
    await user.type(within(dialog).getByLabelText('Tax 2 value'), '50');
    const quantity = within(dialog).getByLabelText('Received quantity of Biscuits');
    await user.clear(quantity);
    await user.type(quantity, '8');

    expect(within(dialog).getByLabelText('Bill total')).toHaveTextContent(
      'SubtotalRs 360GST (20%)Rs 72Freight (Rs 50)Rs 50TotalRs 482',
    );
    // (Rs 360 + Rs 122) over 8 pieces.
    expect(within(dialog).getByText('With tax: Rs 60.25')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Remove tax 2' }));
    expect(within(dialog).getByLabelText('Bill total')).toHaveTextContent('TotalRs 432');
    await user.click(within(dialog).getByRole('button', { name: 'Receive Rs 432' }));

    await waitFor(() =>
      expect(lastBody(fetchMock, 'POST', '/api/purchase-orders/po-1/receive')).toMatchObject({
        items: [{ lineId: 'line-1', quantity: 8, unitCost: 4500 }],
        taxes: [{ name: 'GST', type: 'percent', value: 2000 }],
      }),
    );
  });

  it('checks the taxes before sending', async () => {
    const fetchMock = mockApi(routes);
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });
    const receive = () => user.click(within(dialog).getByRole('button', { name: /^Receive Rs/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Add tax' }));
    await receive();
    expect(await within(dialog).findByText('Enter a name for each tax.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Tax 1 name'), 'GST');
    await receive();
    expect(await within(dialog).findByText('Enter the GST value.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Tax 1 value'), '120');
    await receive();
    expect(await within(dialog).findByText('A percent tax can be at most 100%.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Add tax' }));
    await user.type(within(dialog).getByLabelText('Tax 2 name'), 'gst');
    await receive();
    expect(
      await within(dialog).findByText('Each tax name can appear only once.'),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/purchase-orders/po-1/receive',
      expect.anything(),
    );
  });

  it('receives without taxes as before', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/purchase-orders/po-1/receive': ok({ purchaseOrder: order, supplier }),
    });
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });
    await user.click(within(dialog).getByRole('button', { name: 'Receive Rs 720' }));

    await waitFor(() =>
      expect(lastBody(fetchMock, 'POST', '/api/purchase-orders/po-1/receive')).toMatchObject({
        taxes: [],
      }),
    );
  });

  it('shows the tax lines and the cost per unit with tax and kaat of a received order', async () => {
    const received = {
      ...taxed,
      items: [
        {
          ...order.items[0],
          receivedQuantity: 16,
          receivedUnitCost: 4500,
          kaatQuantity: 4,
          taxAmount: 14400,
        },
      ],
    };
    mockApi({ ...routes, 'GET /api/purchase-orders/po-1': ok({ purchaseOrder: received }) });
    renderApp('/purchase-orders/po-1');

    const lines = await screen.findByRole('table', { name: 'Order lines' });
    expect(within(lines).getByRole('columnheader', { name: 'Cost incl. tax' })).toBeInTheDocument();
    // Rs 864 over the 12 pieces stocked.
    expect(within(lines).getByText('Rs 72')).toBeInTheDocument();
    expect(screen.getByLabelText('Bill total')).toHaveTextContent(
      'SubtotalRs 720GST (20%)Rs 144TotalRs 864',
    );
  });
});

describe('purchase discount', () => {
  it('adds a percent discount on the order form and saves it with the draft', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/purchase-orders': ok({ purchaseOrder: { ...order, status: 'draft' } }, 201),
    });
    const { user } = renderApp('/purchase-orders/new');

    await user.click(await screen.findByRole('combobox', { name: 'Supplier' }));
    await user.click(await screen.findByRole('option', { name: 'Karachi Traders' }));
    await user.type(screen.getByRole('combobox', { name: 'Search products' }), '8964000000017{Enter}');
    await user.type(screen.getByLabelText('Cost of Biscuits · Box of 8 per piece'), '90');
    await user.type(screen.getByLabelText('Discount value'), '10');

    expect(screen.getByLabelText('Bill total')).toHaveTextContent(
      'SubtotalRs 720Discount (10%)-Rs 72TotalRs 648',
    );
    expect(screen.getByText('After discount: Rs 81')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() =>
      expect(lastBody(fetchMock, 'POST', '/api/purchase-orders')).toMatchObject({
        discount: { type: 'percent', value: 1000 },
      }),
    );
  });

  it('takes a fixed discount on receiving and shows the cost after it', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/purchase-orders/po-1/receive': ok({ purchaseOrder: order, supplier }),
    });
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });
    await user.click(within(dialog).getByRole('combobox', { name: 'Discount type' }));
    await user.click(await screen.findByRole('option', { name: 'Fixed amount' }));
    await user.type(within(dialog).getByLabelText('Discount value'), '100');

    expect(within(dialog).getByLabelText('Bill total')).toHaveTextContent(
      'SubtotalRs 720Discount (Rs 100)-Rs 100TotalRs 620',
    );
    // Rs 620 over 16 pieces.
    expect(within(dialog).getByText('After discount: Rs 38.75')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Receive Rs 620' }));

    await waitFor(() =>
      expect(lastBody(fetchMock, 'POST', '/api/purchase-orders/po-1/receive')).toMatchObject({
        discount: { type: 'fixed', value: 10000 },
      }),
    );
  });

  it('does not send a fixed discount above the goods total', async () => {
    const fetchMock = mockApi(routes);
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });
    await user.click(within(dialog).getByRole('combobox', { name: 'Discount type' }));
    await user.click(await screen.findByRole('option', { name: 'Fixed amount' }));
    await user.type(within(dialog).getByLabelText('Discount value'), '800');
    await user.click(within(dialog).getByRole('button', { name: /^Receive Rs/ }));

    expect(
      await within(dialog).findByText('The discount cannot be more than the goods total.'),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/purchase-orders/po-1/receive',
      expect.anything(),
    );
  });

  it('shows the discount of a received order', async () => {
    const received = {
      ...order,
      status: 'received',
      discount: { type: 'percent', value: 1000, amount: 7200 },
      receivedTotal: 64800,
      items: [{ ...order.items[0], receivedQuantity: 16, receivedUnitCost: 4500, discountAmount: 7200 }],
    };
    mockApi({ ...routes, 'GET /api/purchase-orders/po-1': ok({ purchaseOrder: received }) });
    renderApp('/purchase-orders/po-1');

    const lines = await screen.findByRole('table', { name: 'Order lines' });
    expect(
      within(lines).getByRole('columnheader', { name: 'Cost after discount' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Rs 72 (10%)')).toBeInTheDocument();
    expect(
      within(lines).getByRole('columnheader', { name: 'Total after discount' }),
    ).toBeInTheDocument();
    // Rs 720 less the Rs 72 discount.
    expect(within(lines).getByText('Rs 648')).toBeInTheDocument();
    expect(screen.getByLabelText('Bill total')).toHaveTextContent(
      'SubtotalRs 720Discount (10%)-Rs 72TotalRs 648',
    );
  });
});

describe('cost above sale price', () => {
  it('warns on the order form when a line costs more than the product sells for', async () => {
    mockApi(routes);
    const { user } = renderApp('/purchase-orders/new');

    await user.type(await screen.findByRole('combobox', { name: 'Search products' }), '8964000000017{Enter}');
    const cost = screen.getByLabelText('Cost of Biscuits · Box of 8 per piece');
    await user.type(cost, '45');
    expect(screen.queryByRole('alert', { name: 'Cost above sale price' })).not.toBeInTheDocument();

    await user.clear(cost);
    await user.type(cost, '60');
    // Biscuits sell at Rs 50 each.
    expect(screen.getByRole('alert', { name: 'Cost above sale price' })).toHaveTextContent(
      'Biscuits · Box of 8: cost Rs 60 is above the sale price Rs 50, a loss of Rs 10.',
    );
    // It only warns: the draft can still be saved.
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });

  it('warns while receiving when the cost after tax goes above the sale price', async () => {
    mockApi(routes);
    const { user } = renderApp('/purchase-orders/po-1');

    await user.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });
    expect(within(dialog).queryByRole('alert', { name: 'Cost above sale price' })).not.toBeInTheDocument();

    // Rs 45 plus 20% tax is Rs 54 each.
    await user.click(within(dialog).getByRole('button', { name: 'Add tax' }));
    await user.type(within(dialog).getByLabelText('Tax 1 name'), 'GST');
    await user.type(within(dialog).getByLabelText('Tax 1 value'), '20');
    expect(within(dialog).getByRole('alert', { name: 'Cost above sale price' })).toHaveTextContent(
      'Biscuits: cost Rs 54 is above the sale price Rs 50, a loss of Rs 4.',
    );
  });
});

describe('purchase order pack lines', () => {
  /** One stock and one cost; the company's "Regular" and "Offer" barcodes are its two packs. */
  const surf = {
    ...biscuits,
    id: 'product-surf',
    name: 'Surf Excel',
    category: { id: 'category-soap', name: 'Soap' },
    units: [
      { id: 'unit-regular', label: 'Regular', quantity: 1, barcode: '8961000000011', price: 5000 },
      { id: 'unit-offer', label: 'Offer', quantity: 1, barcode: '8961000000028', price: 4700 },
    ],
  };
  const packRoutes = { ...routes, ...catalogRoute([daal, biscuits, surf]) };
  const surfLine = (overrides) => ({
    ...order.items[0],
    productId: surf.id,
    productName: surf.name,
    unitId: null,
    unitLabel: null,
    ...overrides,
  });

  it('keeps a line per scanned or chosen pack, next to a plain line', async () => {
    const fetchMock = mockApi({
      ...packRoutes,
      'POST /api/purchase-orders': ok({ purchaseOrder: { ...order, status: 'draft' } }, 201),
    });
    const { user } = renderApp('/purchase-orders/new');

    await user.click(await screen.findByRole('combobox', { name: 'Supplier' }));
    await user.click(await screen.findByRole('option', { name: 'Karachi Traders' }));
    const search = screen.getByRole('combobox', { name: 'Search products' });
    await user.type(search, '8961000000028{Enter}');
    await user.type(search, '8961000000028{Enter}');
    await user.type(search, 'surf');
    await user.click(await screen.findByRole('option', { name: /Surf Excel/ }));
    expect(screen.getByLabelText('Quantity of Surf Excel · Offer')).toHaveValue('2');
    expect(screen.getByLabelText('Quantity of Surf Excel')).toHaveValue('');

    // The plain line cannot become a second Offer line, but it can become the Regular one.
    await user.click(screen.getByRole('combobox', { name: 'Pack of Surf Excel' }));
    await user.click(await screen.findByRole('option', { name: 'Offer' }));
    expect(await screen.findByText('Surf Excel · Offer is already on the list.')).toBeInTheDocument();
    await user.click(screen.getByRole('combobox', { name: 'Pack of Surf Excel' }));
    await user.click(await screen.findByRole('option', { name: 'Regular' }));
    await user.type(screen.getByLabelText('Quantity of Surf Excel · Regular'), '12');
    await user.type(search, '8961000000011{Enter}');
    expect(screen.getByLabelText('Quantity of Surf Excel · Regular')).toHaveValue('13');

    // Picking the product again adds a plain line.
    await user.type(search, 'surf');
    await user.click(await screen.findByRole('option', { name: /Surf Excel/ }));
    await user.type(screen.getByLabelText('Quantity of Surf Excel'), '5');
    for (const name of ['Surf Excel · Offer', 'Surf Excel · Regular', 'Surf Excel']) {
      await user.type(screen.getByLabelText(`Cost of ${name} per piece`), '40');
    }
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() =>
      expect(lastBody(fetchMock, 'POST', '/api/purchase-orders')).toEqual({
        supplierId: supplier.id,
        items: [
          { productId: surf.id, unitId: 'unit-offer', quantity: 2, unitCost: 4000 },
          { productId: surf.id, unitId: 'unit-regular', quantity: 13, unitCost: 4000 },
          { productId: surf.id, quantity: 5, unitCost: 4000 },
        ],
        taxes: [],
        discount: null,
        notes: '',
      }),
    );
  });

  it('sets the pack whose barcode was typed when the product is picked from the list', async () => {
    mockApi(packRoutes);
    const { user } = renderApp('/purchase-orders/new');

    // A scanner that sends no Enter leaves the code in the box; the result is then clicked.
    const search = await screen.findByRole('combobox', { name: 'Search products' });
    await user.type(search, '8961000000028');
    await user.click(await screen.findByRole('option', { name: /Surf Excel/ }));
    await user.type(search, '8961000000011');
    await user.click(await screen.findByRole('option', { name: /Surf Excel/ }));
    await user.type(search, 'surf');
    await user.click(await screen.findByRole('option', { name: /Surf Excel/ }));

    expect(screen.getByLabelText('Quantity of Surf Excel · Offer')).toHaveValue('1');
    expect(screen.getByLabelText('Quantity of Surf Excel · Regular')).toHaveValue('1');
    expect(screen.getByLabelText('Quantity of Surf Excel')).toHaveValue('');
  });

  it('names the pack the server no longer has', async () => {
    mockApi({
      ...packRoutes,
      'POST /api/purchase-orders': apiError(
        400,
        'UNIT_NOT_FOUND',
        'Some packs no longer exist for their product',
        [{ productId: surf.id, unitId: 'unit-offer' }],
      ),
    });
    const { user } = renderApp('/purchase-orders/new');

    await user.click(await screen.findByRole('combobox', { name: 'Supplier' }));
    await user.click(await screen.findByRole('option', { name: 'Karachi Traders' }));
    await user.type(screen.getByRole('combobox', { name: 'Search products' }), '8961000000028{Enter}');
    await user.type(screen.getByLabelText('Cost of Surf Excel · Offer per piece'), '40');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(
      await screen.findByText('Some packs no longer exist for their product: Surf Excel · Offer.'),
    ).toBeInTheDocument();
  });

  it('shows the pack of each line on the order and while receiving', async () => {
    const packOrder = {
      ...order,
      items: [
        surfLine({ id: 'line-1', quantity: 5, unitCost: 4000 }),
        surfLine({
          id: 'line-2',
          unitId: 'unit-offer',
          unitLabel: 'Offer',
          quantity: 24,
          unitCost: 3800,
        }),
      ],
      orderTotal: 20000 + 91200,
    };
    const fetchMock = mockApi({
      ...packRoutes,
      'GET /api/purchase-orders/po-1': ok({ purchaseOrder: packOrder }),
      'POST /api/purchase-orders/po-1/receive': ok({
        purchaseOrder: { ...packOrder, status: 'received' },
        supplier,
      }),
    });
    const { user } = renderApp('/purchase-orders/po-1');

    const lines = await screen.findByRole('table', { name: 'Order lines' });
    expect(within(lines).getByRole('cell', { name: 'Surf Excel' })).toBeInTheDocument();
    expect(within(lines).getByRole('cell', { name: 'Surf Excel · Offer' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive PO-000001' });
    const offer = within(dialog).getByLabelText('Received quantity of Surf Excel · Offer');
    await user.clear(offer);
    await user.type(offer, '20');
    await user.click(within(dialog).getByRole('button', { name: 'Receive Rs 960' }));

    expect(await screen.findByText('PO-000001 was received into stock.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/purchase-orders/po-1/receive').items).toEqual([
      { lineId: 'line-1', quantity: 5, unitCost: 4000 },
      { lineId: 'line-2', quantity: 20, unitCost: 3800 },
    ]);
  });
});

describe('retail price on the order form', () => {
  it('shows each line\'s sale price and the chosen pack\'s price', async () => {
    mockApi(routes);
    const { user } = renderApp('/purchase-orders/new');

    const search = await screen.findByRole('combobox', { name: 'Search products' });
    await user.type(search, '8964000000017{Enter}');
    await user.type(search, '2000000000015{Enter}');
    expect(screen.getByRole('columnheader', { name: 'Retail price' })).toBeInTheDocument();

    const rows = screen.getAllByRole('row');
    const boxRow = rows.find((row) => within(row).queryByLabelText('Quantity of Biscuits · Box of 8'));
    const daalRow = rows.find((row) => within(row).queryByLabelText('Quantity of Daal Mash · 500 g'));
    // Biscuits sell at Rs 50 a packet, the box of 8 at Rs 400; daal at Rs 500/kg, 500 g at Rs 250.
    expect(boxRow).toHaveTextContent('Rs 50Box of 8: Rs 400');
    expect(daalRow).toHaveTextContent('Rs 500/kg500 g: Rs 250');
  });
});

describe('unit cost with 4 decimals', () => {
  it('takes a cost like 44.443 and explains a cost with too many decimals', async () => {
    mockApi(routes);
    const { user } = renderApp('/purchase-orders/new');

    await user.type(await screen.findByRole('combobox', { name: 'Search products' }), '8964000000017{Enter}');
    const cost = screen.getByLabelText('Cost of Biscuits · Box of 8 per piece');
    // 8 packets at Rs 44.443 is Rs 355.544, shown to the paisa.
    await user.type(cost, '44.443');
    expect(screen.getByText('Total: Rs 355.54')).toBeInTheDocument();
    expect(screen.queryByText(/up to 4 decimals/)).not.toBeInTheDocument();

    await user.clear(cost);
    await user.type(cost, '44.44431');
    expect(screen.getByText('Use a number with up to 4 decimals, like 44.4430.')).toBeInTheDocument();
    expect(cost).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Total: Rs 0')).toBeInTheDocument();
  });
});

describe('order lines from the keyboard', () => {
  it('focuses a new line and moves between quantity, cost and the search', async () => {
    mockApi(routes);
    const { user } = renderApp('/purchase-orders/new');

    const search = await screen.findByRole('combobox', { name: 'Search products' });
    await user.type(search, 'Biscuits');
    await user.click(await screen.findByRole('option', { name: /Biscuits/ }));
    const quantity = screen.getByLabelText('Quantity of Biscuits');
    const cost = screen.getByLabelText('Cost of Biscuits per piece');
    await waitFor(() => expect(quantity).toHaveFocus());

    await user.keyboard('12{ArrowRight}');
    expect(cost).toHaveFocus();
    await user.keyboard('44.443{ArrowLeft}');
    // The caret is not at the start yet, so Left moves inside the text.
    expect(cost).toHaveFocus();
    await user.keyboard('{Home}{ArrowLeft}');
    expect(quantity).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(cost).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(search).toHaveFocus();
    // Enter moved on instead of sending the half-filled order.
    expect(quantity).toHaveValue('12');
    expect(screen.getByText('Total: Rs 533.32')).toBeInTheDocument();
  });

  it('focuses the cost of a scanned pack, whose quantity is already set', async () => {
    mockApi(routes);
    const { user } = renderApp('/purchase-orders/new');

    await user.type(await screen.findByRole('combobox', { name: 'Search products' }), '8964000000017{Enter}');
    await waitFor(() => expect(screen.getByLabelText('Cost of Biscuits · Box of 8 per piece')).toHaveFocus());
  });

  it('names the plain choice and hides the pack picker when there is nothing to choose', async () => {
    const cola = {
      ...biscuits,
      id: 'product-cola',
      name: 'Cola',
      units: [{ id: 'unit-cola', label: '1 pc', quantity: 1, barcode: '8961000000035', price: 11_000 }],
    };
    mockApi({ ...routes, ...catalogRoute([daal, biscuits, cola]) });
    const { user } = renderApp('/purchase-orders/new');

    const search = await screen.findByRole('combobox', { name: 'Search products' });
    await user.type(search, '8961000000035{Enter}');
    expect(screen.getByLabelText('Quantity of Cola')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Pack of Cola' })).not.toBeInTheDocument();

    await user.type(search, 'Biscuits');
    await user.click(await screen.findByRole('option', { name: /Biscuits/ }));
    expect(screen.getByRole('combobox', { name: 'Pack of Biscuits' })).toHaveTextContent('Single piece');
  });
});
