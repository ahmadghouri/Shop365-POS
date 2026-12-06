import { screen, within } from '@testing-library/react';
import { mockApi, permissionsWith } from '@/test/mock-api';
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

const supplier = {
  id: 'supplier-1',
  name: 'Karachi Traders',
  phone: '0300 1111111',
  address: 'Jodia Bazar',
  notes: '',
  isActive: true,
  openingBalance: 0,
  balance: 26000,
  createdAt: '2026-11-01T05:00:00.000Z',
};

const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: settings.timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

const payment = {
  id: 'payment-1',
  paymentNumber: 'PAY-000001',
  amount: 10000,
  paidAt: '2026-12-01T05:00:00.000Z',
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
    expect(screen.getByText('We owe').nextSibling).toHaveTextContent('Rs 260');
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

  it('lets the manager void a payment with a reason', async () => {
    const fetchMock = mockApi({
      ...routes,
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

    expect((await screen.findByText('They owe us')).nextSibling).toHaveTextContent('Rs 580');
    const statement = await screen.findByRole('table', { name: 'Statement' });
    const row = within(statement).getByText('RET-000001').closest('tr');
    expect(within(row).getByText('Returned to supplier')).toBeInTheDocument();
    expect(within(row).getByText('Rs 840')).toBeInTheDocument();
    expect(within(row).getByText('-Rs 580')).toBeInTheDocument();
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
