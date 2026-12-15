import { screen, waitFor, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import { lastBody, manager, ok, onePage, settings, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: settings.timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

const aslam = {
  id: 'customer-1',
  name: 'Aslam',
  phone: '0300 1234567',
  address: 'Main Bazar',
  notes: '',
  creditLimit: 100000,
  balance: 30000,
  isActive: true,
  createdAt: '2026-12-01T05:00:00.000Z',
};
const bilal = { ...aslam, id: 'customer-2', name: 'Bilal', phone: '', creditLimit: 0, balance: 0 };

const payment = {
  id: 'payment-1',
  paymentNumber: 'KP-000001',
  customerId: aslam.id,
  amount: 10000,
  method: 'cash',
  paidAt: '2026-12-01T07:00:00.000Z',
  note: '',
  status: 'completed',
  voidedAt: null,
  voidReason: null,
  createdBy: { id: testUser.id, name: testUser.name },
  createdAt: '2026-12-01T07:00:00.000Z',
};

const detailRoutes = {
  'GET /api/customers/customer-1': ok({ customer: aslam }),
  [`GET /api/customers/customer-1/statement?dateFrom=${today}&dateTo=${today}`]: ok({
    customer: aslam,
    openingBalance: 0,
    entries: [
      {
        date: '2026-12-01T06:00:00.000Z',
        kind: 'sale',
        reference: 'INV-000001',
        debit: 40000,
        credit: 0,
        balance: 40000,
      },
      {
        date: '2026-12-01T07:00:00.000Z',
        kind: 'payment',
        reference: 'KP-000001',
        debit: 0,
        credit: 10000,
        balance: 30000,
      },
    ],
    closingBalance: 30000,
  }),
  'GET /api/customers/customer-1/payments?page=1': ok({
    payments: [payment],
    pagination: onePage(1),
  }),
};

describe('CustomersPage', () => {
  it('lists customers with what they owe and filters those who owe money', async () => {
    const fetchMock = mockApi({
      ...signedInAs(testUser),
      'GET /api/customers?page=1&status=active': ok({
        customers: [aslam, bilal],
        pagination: onePage(2),
      }),
      'GET /api/customers?page=1&status=active&hasBalance=true': ok({
        customers: [aslam],
        pagination: onePage(1),
      }),
    });
    const { user } = renderApp('/customers');

    await screen.findByRole('link', { name: 'Aslam' });
    const table = screen.getByRole('table', { name: 'Customers' });
    const row = (name) => within(table).getByRole('link', { name }).closest('tr');
    expect(row('Aslam')).toHaveTextContent('Rs 300');
    expect(row('Bilal')).toHaveTextContent('No credit');
    // A cashier can add customers but not edit them.
    expect(screen.getByRole('button', { name: 'New customer' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Aslam' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Owes money' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/customers?page=1&status=active&hasBalance=true',
        expect.anything(),
      ),
    );
  });

  it('lets a manager set a credit limit on a new customer', async () => {
    const fetchMock = mockApi({
      ...signedInAs(manager),
      'GET /api/customers?page=1&status=active': ok({ customers: [], pagination: onePage(0) }),
      'POST /api/customers': ok({ customer: bilal }, 201),
    });
    const { user } = renderApp('/customers');

    await user.click(await screen.findByRole('button', { name: 'New customer' }));
    const dialog = await screen.findByRole('dialog', { name: 'New customer' });
    await user.type(within(dialog).getByLabelText('Name'), 'Bilal');
    await user.type(within(dialog).getByLabelText('Credit limit'), '2000');
    await user.click(within(dialog).getByRole('button', { name: 'Add customer' }));

    expect(lastBody(fetchMock, 'POST', '/api/customers')).toEqual({
      name: 'Bilal',
      phone: '',
      address: '',
      notes: '',
      creditLimit: 200000,
    });
  });
});

describe('CustomerDetailPage', () => {
  it('shows the khata statement and prints it', async () => {
    const print = jest.spyOn(window, 'print').mockImplementation(() => {});
    mockApi({ ...signedInAs(testUser), ...detailRoutes });
    const { user } = renderApp('/customers/customer-1');

    expect(await screen.findByRole('heading', { name: /Aslam/ })).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Khata statement' });
    expect(within(table).getByRole('row', { name: /INV-000001/ })).toHaveTextContent(
      'Bought on khata',
    );
    await user.click(screen.getByRole('button', { name: 'Print statement' }));

    expect(print).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.print-area')).toHaveTextContent('KHATA STATEMENT');
    expect(document.querySelector('.print-area')).toHaveTextContent('Balance dueRs 300');
  });

  it('lets a cashier record a payment but not void one', async () => {
    const fetchMock = mockApi({
      ...signedInAs(testUser),
      ...detailRoutes,
      'POST /api/customers/customer-1/payments': ok(
        { payment, customer: { ...aslam, balance: 20000 } },
        201,
      ),
    });
    const { user } = renderApp('/customers/customer-1');

    await user.click(await screen.findByRole('tab', { name: 'Payments' }));
    expect(await screen.findByRole('row', { name: /KP-000001/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Void KP-000001' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    const dialog = await screen.findByRole('dialog', { name: 'Record payment' });
    await user.type(within(dialog).getByLabelText('Amount'), '400');
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(await within(dialog).findByText('This is more than the Rs 300 they owe')).toBeInTheDocument();

    await user.clear(within(dialog).getByLabelText('Amount'));
    await user.type(within(dialog).getByLabelText('Amount'), '100');
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(lastBody(fetchMock, 'POST', '/api/customers/customer-1/payments')).toEqual({
      clientRequestId: expect.any(String),
      amount: 10000,
    });
  });
});
