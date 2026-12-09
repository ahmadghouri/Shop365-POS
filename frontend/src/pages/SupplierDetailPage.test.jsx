import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { resizeImage } from '@/lib/image';
import { mockApi, permissionsWith, testUser } from '@/test/mock-api';
import {
  biscuits,
  catalogRoute,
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

const hbl = { bankName: 'HBL', accountTitle: 'Karachi Traders', accountNumber: '0042-7900' };

const supplier = {
  id: 'supplier-1',
  name: 'Karachi Traders',
  phone: '0300 1111111',
  address: 'Jodia Bazar',
  notes: '',
  bankAccounts: [hbl],
  isActive: true,
  openingBalance: 0,
  balance: 26000,
  createdAt: '2026-11-01T05:00:00.000Z',
};

const cash = {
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
const bank = { ...cash, id: 'account-bank', name: 'Meezan Bank', type: 'bank', balance: 9_000_000 };

const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: settings.timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

const payment = {
  id: 'payment-1',
  paymentNumber: 'PAY-000001',
  supplierId: 'supplier-1',
  amount: 10000,
  account: { id: bank.id, name: bank.name, type: 'bank' },
  method: 'bank',
  paidAt: '2026-12-01T05:00:00.000Z',
  paidTo: 'HBL, Karachi Traders, 0042-7900',
  reference: 'TXN-77',
  purchaseOrder: { id: 'po-1', poNumber: 'PO-000001' },
  attachments: [{ id: 'photo-1', contentType: 'image/webp' }],
  note: '',
  status: 'completed',
  voidReason: null,
};

const routes = {
  ...signedInAs(manager),
  'GET /api/suppliers/supplier-1': ok({ supplier }),
  'GET /api/suppliers/supplier-1/payments?page=1': ok({
    payments: [payment],
    pagination: onePage(1),
  }),
  [`GET /api/suppliers/supplier-1/statement?dateFrom=${today}&dateTo=${today}`]: ok({
    openingBalance: 0,
    entries: [
      {
        kind: 'purchase',
        reference: 'PO-000001',
        date: '2026-12-01T05:00:00.000Z',
        credit: 36000,
        debit: 0,
        balance: 36000,
      },
      {
        kind: 'payment',
        reference: 'PAY-000001',
        date: '2026-12-01T05:00:00.000Z',
        credit: 0,
        debit: 10000,
        balance: 26000,
      },
    ],
    closingBalance: 26000,
  }),
  'GET /api/purchase-orders?page=1&supplierId=supplier-1': ok({
    purchaseOrders: [
      {
        id: 'po-1',
        poNumber: 'PO-000001',
        supplier: { id: supplier.id, name: supplier.name },
        status: 'received',
        items: [],
        orderTotal: 72000,
        receivedTotal: 36000,
        expectedDate: null,
        createdAt: '2026-12-01T04:00:00.000Z',
      },
    ],
    pagination: onePage(1),
  }),
};

describe('SupplierDetailPage', () => {
  it('shows what we owe and the statement', async () => {
    mockApi(routes);
    renderApp('/suppliers/supplier-1');

    expect(await screen.findByRole('heading', { name: /Karachi Traders/ })).toBeInTheDocument();
    const details = screen.getByText('Bank accounts').closest('dl');
    expect(within(details).getByText('Balance').nextSibling).toHaveTextContent('UnpaidRs 260');
    expect(screen.getByText('Bank accounts').nextSibling).toHaveTextContent(
      'HBL, Karachi Traders, 0042-7900',
    );
    const statement = await screen.findByRole('table', { name: 'Statement' });
    expect(within(statement).getByText('Purchase received')).toBeInTheDocument();
    expect(within(statement).getByText('PAY-000001')).toBeInTheDocument();
  });

  it("lists the supplier's purchase orders", async () => {
    mockApi(routes);
    const { user } = renderApp('/suppliers/supplier-1');

    await user.click(await screen.findByRole('tab', { name: 'Purchase orders' }));

    const link = await screen.findByRole('link', { name: 'PO-000001' });
    expect(link).toHaveAttribute('href', '/purchase-orders/po-1');
    expect(within(link.closest('tr')).getByText('Rs 360')).toBeInTheDocument();
  });

  it('hides Void from a manager until the owner turns on voiding', async () => {
    mockApi(routes);
    const { user } = renderApp('/suppliers/supplier-1');

    await user.click(await screen.findByRole('tab', { name: 'Payments' }));

    const table = await screen.findByRole('table', { name: 'Payments' });
    expect(within(table).getByText('PAY-000001')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Void PAY-000001' })).not.toBeInTheDocument();
  });

  it('lets a manager given voiding void a payment with a reason', async () => {
    const fetchMock = mockApi({
      ...routes,
      ...signedInAs({
        ...manager,
        permissions: { ...manager.permissions, voidSupplierPayments: true },
      }),
      'POST /api/suppliers/supplier-1/payments/payment-1/void': ok({
        payment: { ...payment, status: 'voided', voidReason: 'Paid twice' },
      }),
    });
    const { user } = renderApp('/suppliers/supplier-1');

    await user.click(await screen.findByRole('tab', { name: 'Payments' }));
    expect(await screen.findByRole('button', { name: 'Record payment' })).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Void PAY-000001' }));
    const dialog = await screen.findByRole('dialog', { name: 'Void PAY-000001?' });
    await user.type(within(dialog).getByLabelText('Reason'), 'Paid twice');
    await user.click(within(dialog).getByRole('button', { name: 'Void payment' }));

    expect(await screen.findByText('PAY-000001 was voided.')).toBeInTheDocument();
    expect(
      lastBody(fetchMock, 'POST', '/api/suppliers/supplier-1/payments/payment-1/void'),
    ).toEqual({ reason: 'Paid twice' });
  });

  it('lets a super admin void a payment too', async () => {
    mockApi({ ...routes, ...signedInAs(superAdmin) });
    const { user } = renderApp('/suppliers/supplier-1');

    await user.click(await screen.findByRole('tab', { name: 'Payments' }));

    expect(await screen.findByRole('button', { name: 'Void PAY-000001' })).toBeInTheDocument();
  });
});

describe('SupplierDetailPage payments', () => {
  const paymentRoutes = {
    ...routes,
    'GET /api/money-accounts?status=active': ok({ accounts: [bank, cash] }),
    'POST /api/attachments': ok(
      { attachment: { id: 'photo-2', contentType: 'image/webp', size: 10 } },
      201,
    ),
    'POST /api/suppliers/supplier-1/payments': ok(
      { payment: { ...payment, id: 'payment-2', paymentNumber: 'PAY-000002' }, supplier },
      201,
    ),
  };

  async function openRecordDialog(user) {
    await user.click(await screen.findByRole('tab', { name: 'Payments' }));
    await user.click(await screen.findByRole('button', { name: 'Record payment' }));
    return screen.findByRole('dialog', { name: 'Record payment' });
  }

  it('shows where each payment came from and where it went', async () => {
    mockApi(routes);
    const { user } = renderApp('/suppliers/supplier-1');

    await user.click(await screen.findByRole('tab', { name: 'Payments' }));

    const table = await screen.findByRole('table', { name: 'Payments' });
    const row = within(table).getByText('PAY-000001').closest('tr');
    expect(within(row).getByText('Meezan Bank')).toBeInTheDocument();
    expect(within(row).getByText('HBL, Karachi Traders, 0042-7900')).toBeInTheDocument();
    expect(within(row).getByText('TXN-77')).toBeInTheDocument();
    expect(within(row).getByRole('link', { name: 'PO-000001' })).toHaveAttribute(
      'href',
      '/purchase-orders/po-1',
    );
    expect(within(row).getByRole('button', { name: 'Open photo 1' })).toBeInTheDocument();
    expect(within(row).getByText('Rs 100')).toBeInTheDocument();
  });

  it('records a payment from an account with who took it, when, the order and a photo', async () => {
    const fetchMock = mockApi(paymentRoutes);
    const { user } = renderApp('/suppliers/supplier-1');

    const dialog = await openRecordDialog(user);
    const account = within(dialog).getByRole('combobox', { name: 'From account' });
    expect(await within(account).findByText('Cash in shop (Cash, Rs 5,000)')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(within(dialog).getByText('Enter an amount')).toBeInTheDocument();
    const amount = within(dialog).getByLabelText('Amount');
    await user.type(amount, '300');
    expect(
      within(dialog).getByText('Rs 40 is more than we owe and is kept as an advance.'),
    ).toBeInTheDocument();
    await user.clear(amount);
    await user.type(amount, '100');
    expect(within(dialog).queryByText(/kept as an advance/)).not.toBeInTheDocument();
    await user.click(account);
    await user.click(await screen.findByRole('option', { name: 'Meezan Bank (Bank, Rs 90,000)' }));
    await user.click(within(dialog).getByRole('button', { name: 'HBL, Karachi Traders, 0042-7900' }));
    expect(within(dialog).getByLabelText('Paid to (optional)')).toHaveValue(
      'HBL, Karachi Traders, 0042-7900',
    );
    await user.type(within(dialog).getByLabelText('Reference (optional)'), ' TXN-9 ');
    fireEvent.change(within(dialog).getByLabelText('Date and time'), {
      target: { value: '2026-12-01T10:30' },
    });
    await user.click(within(dialog).getByRole('combobox', { name: 'For purchase order (optional)' }));
    await user.click(await screen.findByRole('option', { name: 'PO-000001 (received, Rs 360)' }));
    await user.type(within(dialog).getByLabelText('Note (optional)'), 'First part');
    await user.upload(
      within(dialog).getByLabelText('Photos (receipt, bank slip)'),
      new File(['raw'], 'slip.jpg', { type: 'image/jpeg' }),
    );
    expect(await within(dialog).findByRole('img', { name: 'Photo 1' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }));

    expect(await screen.findByText('Payment of Rs 100 recorded.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/suppliers/supplier-1/payments')).toEqual({
      clientRequestId: expect.any(String),
      accountId: 'account-bank',
      amount: 10000,
      paidAt: new Date('2026-12-01T10:30').toISOString(),
      paidTo: 'HBL, Karachi Traders, 0042-7900',
      reference: 'TXN-9',
      purchaseOrderId: 'po-1',
      note: 'First part',
      attachmentIds: ['photo-2'],
    });
  });

  it('pays from the first cash account at the current time by default', async () => {
    const fetchMock = mockApi(paymentRoutes);
    const { user } = renderApp('/suppliers/supplier-1');

    const dialog = await openRecordDialog(user);
    const paidAt = within(dialog).getByLabelText('Date and time');
    expect(paidAt.value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    const account = within(dialog).getByRole('combobox', { name: 'From account' });
    await within(account).findByText('Cash in shop (Cash, Rs 5,000)');
    await user.type(within(dialog).getByLabelText('Amount'), '50');
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }));

    expect(await screen.findByText('Payment of Rs 50 recorded.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/suppliers/supplier-1/payments')).toEqual({
      clientRequestId: expect.any(String),
      accountId: 'account-cash',
      amount: 5000,
      paidAt: expect.any(String),
      attachmentIds: [],
    });
  });

  it('asks for an account when there is no cash account to start from', async () => {
    const fetchMock = mockApi({
      ...paymentRoutes,
      'GET /api/money-accounts?status=active': ok({ accounts: [bank] }),
    });
    const { user } = renderApp('/suppliers/supplier-1');

    const dialog = await openRecordDialog(user);
    await user.type(within(dialog).getByLabelText('Amount'), '50');
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }));

    expect(within(dialog).getByText('Choose the account the money comes from')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/suppliers/supplier-1/payments',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('leaves out the purchase order for a cashier who cannot open orders', async () => {
    mockApi({
      ...paymentRoutes,
      ...signedInAs({
        ...testUser,
        permissions: permissionsWith(false, { sell: true, supplierPayments: true }),
      }),
    });
    const { user } = renderApp('/suppliers/supplier-1');

    const dialog = await openRecordDialog(user);

    expect(within(dialog).getByRole('combobox', { name: 'From account' })).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('combobox', { name: 'For purchase order (optional)' }),
    ).not.toBeInTheDocument();
  });
});

describe('SupplierDetailPage bank accounts', () => {
  it('edits the bank accounts the supplier is paid into', async () => {
    const fetchMock = mockApi({
      ...routes,
      'PATCH /api/suppliers/supplier-1': ok({ supplier }),
    });
    const { user } = renderApp('/suppliers/supplier-1');

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit supplier' });
    const first = within(dialog).getByRole('group', { name: 'Bank account 1' });
    expect(within(first).getByLabelText('Bank or wallet')).toHaveValue('HBL');
    await user.click(within(dialog).getByRole('button', { name: 'Add bank account' }));
    const second = within(dialog).getByRole('group', { name: 'Bank account 2' });
    await user.type(within(second).getByLabelText('Bank or wallet'), 'JazzCash');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(second).getByText('Enter the account number or title')).toBeInTheDocument();

    await user.type(within(second).getByLabelText('Account number or IBAN'), ' 0300 1234567 ');
    await user.click(within(first).getByRole('button', { name: 'Remove bank account 1' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(lastBody(fetchMock, 'PATCH', '/api/suppliers/supplier-1')).toMatchObject({
        bankAccounts: [{ bankName: 'JazzCash', accountTitle: '', accountNumber: '0300 1234567' }],
      }),
    );
  });
});

describe('SupplierDetailPage returns', () => {
  const supplierReturn = {
    id: 'return-1',
    returnNumber: 'RET-000001',
    supplier: { id: supplier.id, name: supplier.name },
    location: 'warehouse',
    items: [{ productId: daal.id, productName: daal.name, unitType: 'weight', quantity: 2000, unitCost: 42000 }],
    total: 84000,
    reason: 'Torn bags',
    createdBy: { id: manager.id, name: manager.name },
    createdAt: '2026-12-01T06:00:00.000Z',
  };
  const returnRoutes = {
    ...routes,
    ...catalogRoute([daal, biscuits]),
    'GET /api/suppliers/supplier-1/returns?page=1': ok({
      returns: [supplierReturn],
      pagination: onePage(1),
    }),
  };

  it('shows a return as a statement row and what the supplier owes us', async () => {
    mockApi({
      ...returnRoutes,
      'GET /api/suppliers/supplier-1': ok({ supplier: { ...supplier, balance: -58000 } }),
      [`GET /api/suppliers/supplier-1/statement?dateFrom=${today}&dateTo=${today}`]: ok({
        openingBalance: 26000,
        entries: [
          {
            kind: 'return',
            reference: 'RET-000001',
            date: supplierReturn.createdAt,
            credit: 0,
            debit: 84000,
            balance: -58000,
          },
        ],
        closingBalance: -58000,
      }),
    });
    renderApp('/suppliers/supplier-1');

    const details = (await screen.findByText('Bank accounts')).closest('dl');
    expect(within(details).getByText('Balance').nextSibling).toHaveTextContent('AdvanceRs 580');
    const statement = await screen.findByRole('table', { name: 'Statement' });
    const row = within(statement).getByText('RET-000001').closest('tr');
    expect(within(row).getByText('Returned to supplier')).toBeInTheDocument();
    expect(within(row).getByText('Rs 840')).toBeInTheDocument();
    expect(within(row).getByText('Advance Rs 580')).toBeInTheDocument();
  });

  it('lists returns and records one with the exact body', async () => {
    const fetchMock = mockApi({
      ...returnRoutes,
      'POST /api/suppliers/supplier-1/returns': ok(
        { supplierReturn: { ...supplierReturn, id: 'return-2', returnNumber: 'RET-000002' }, supplier },
        201,
      ),
    });
    const { user } = renderApp('/suppliers/supplier-1');

    await user.click(await screen.findByRole('tab', { name: 'Returns' }));
    const table = await screen.findByRole('table', { name: 'Returns' });
    const row = within(table).getByText('RET-000001').closest('tr');
    expect(within(row).getByText('Rs 840')).toBeInTheDocument();
    expect(within(row).getByText('Torn bags')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Print debit note RET-000001' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Return items' }));
    const dialog = await screen.findByRole('dialog', { name: 'Return items to Karachi Traders' });
    await user.click(within(dialog).getByRole('combobox', { name: 'Return from' }));
    await user.click(await screen.findByRole('option', { name: 'Shop' }));
    await user.type(
      within(dialog).getByRole('combobox', { name: 'Search products' }),
      '8964000000017{Enter}',
    );
    await user.type(within(dialog).getByLabelText('Cost of Biscuits per piece'), '45');
    await user.type(within(dialog).getByLabelText('Reason (optional)'), ' Expired ');
    await user.click(within(dialog).getByRole('button', { name: 'Record return' }));

    expect(await screen.findByText('Return RET-000002 is recorded.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/suppliers/supplier-1/returns')).toEqual({
      clientRequestId: expect.any(String),
      location: 'shop',
      items: [{ productId: biscuits.id, quantity: 8, unitCost: 4500 }],
      reason: 'Expired',
    });
  });

  it.each(['purchaseOrders', 'supplierPayments'])(
    'hides "Return items" without the %s permission',
    async (key) => {
      mockApi({
        ...returnRoutes,
        ...signedInAs({ ...manager, permissions: permissionsWith(true, { [key]: false }) }),
      });
      const { user } = renderApp('/suppliers/supplier-1');

      await user.click(await screen.findByRole('tab', { name: 'Returns' }));

      expect(await screen.findByRole('table', { name: 'Returns' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Return items' })).not.toBeInTheDocument();
    },
  );
});
