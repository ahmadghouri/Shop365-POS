import { screen, within } from '@testing-library/react';
import { mockApi } from '@/test/mock-api';
import {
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
