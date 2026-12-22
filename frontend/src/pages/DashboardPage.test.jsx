import { screen, waitFor, within } from '@testing-library/react';
import { mockApi, testUser, unauthorized } from '@/test/mock-api';
import { manager, ok, onePage, settings, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const sessions = [
  {
    id: 'session-current',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0',
    ip: '127.0.0.1',
    lastUsedAt: '2026-01-01T10:00:00.000Z',
    current: true,
  },
  {
    id: 'session-phone',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/605.1',
    ip: '10.0.0.2',
    lastUsedAt: '2026-01-01T09:00:00.000Z',
    current: false,
  },
];

const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: settings.timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

const thisMonth = `${today.slice(0, 8)}01`;
const [year, month] = today.split('-').map(Number);
const lastMonth = new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10);
const periodRow = (key, value, netSales) => ({
  [key]: value,
  saleCount: 2,
  netSales,
  refunds: 0,
  revenue: netSales,
  grossProfit: netSales / 5,
});

const overviewRoutes = {
  [`GET /api/reports/sales-by-day?dateFrom=${lastMonth}&dateTo=${today}`]: ok({
    dateFrom: lastMonth,
    dateTo: today,
    days: [periodRow('date', lastMonth, 100000), periodRow('date', thisMonth, 150000)],
    hours: [],
    totals: {},
  }),
  'GET /api/reports/sales-by-month': ok({
    months: [periodRow('month', today.slice(0, 7), 150000)],
    totals: {},
  }),
  [`GET /api/reports/top-products?dateFrom=${thisMonth}&dateTo=${today}&limit=5`]: ok({
    products: [
      { productId: 'p1', name: 'Daal Mash', unitType: 'weight', quantity: 2500, revenue: 125000 },
    ],
  }),
  [`GET /api/reports/profit?dateFrom=${thisMonth}&dateTo=${today}`]: ok({
    totals: { revenue: 150000, cost: 120000, grossProfit: 30000, margin: 20 },
    products: [],
    categories: [
      { id: 'c1', name: 'Pulses', revenue: 150000, cost: 120000, grossProfit: 30000, margin: 20 },
    ],
  }),
  [`GET /api/reports/stock-loss?dateFrom=${thisMonth}&dateTo=${today}`]: ok({
    total: 5000,
    count: 2,
    reasons: [],
    products: [],
    people: [],
  }),
};

// Rs 1,500 of sales today: Rs 1,250 in cash, Rs 250 by JazzCash.
const paymentsToday = {
  cash: { saleCount: 2, received: 125000, net: 125000 },
  jazzcash: { saleCount: 1, received: 25000, net: 25000 },
};

// `extra`: top-level fields, such as the owner's `costPendingLines`.
const salesSummary = (summary, extra = {}) =>
  ok({
    summary,
    ...extra,
    byCashier: [],
    byDay: [],
    byPaymentMethod: ['cash', 'jazzcash', 'easypaisa', 'bank', 'card'].map((method) => ({
      method,
      saleCount: 0,
      received: 0,
      refunds: 0,
      net: 0,
      ...paymentsToday[method],
    })),
  });

const salesToday = (summary, extra) => ({
  [`GET /api/reports/sales-summary?dateFrom=${today}&dateTo=${today}`]: salesSummary(summary, extra),
});

const cashierSummary = {
  saleCount: 3,
  grossSales: 150000,
  discounts: 0,
  netSales: 150000,
  refunds: 0,
  averageBasket: 50000,
};

const stockAlertRoutes = {
  'GET /api/products?limit=1&lowStock=shop': ok({ products: [], pagination: onePage(2) }),
  'GET /api/products?limit=1&lowStock=warehouse': ok({ products: [], pagination: onePage(1) }),
  'GET /api/inventory/batches?limit=1&status=expired': ok({
    batches: [],
    pagination: onePage(4),
  }),
  'GET /api/purchase-orders/auto': ok({
    salesDays: 30,
    extraPercent: 20,
    purchaseOrders: [{ id: 'po-auto-1' }, { id: 'po-auto-2' }],
    lowProducts: [],
  }),
};

const signedInRoutes = {
  ...signedInAs(testUser),
  'GET /api/auth/sessions': { status: 200, body: { data: { sessions } } },
  'GET /api/cash-counts/today': ok({
    period: { since: null },
    expected: { openingFloat: 0, cashSales: 125000, cashRefunds: 0, khataPayments: 0, total: 125000 },
    salesMoney: [],
    pending: null,
    cashCounts: [],
  }),
  ...salesToday(cashierSummary),
};

describe('protected routes', () => {
  it('redirects signed-out users to the login page', async () => {
    mockApi({ 'POST /api/auth/refresh': unauthorized() });
    renderApp('/');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('restores the session from the refresh cookie', async () => {
    mockApi(signedInRoutes);
    renderApp('/');

    expect(
      await screen.findByRole('heading', { name: `Welcome, ${testUser.name}` }),
    ).toBeInTheDocument();
  });
});

describe('DashboardPage', () => {
  it('shows a cashier their own sales today, without profit or stock alerts', async () => {
    mockApi(signedInRoutes);
    renderApp('/');

    expect(await screen.findByText('Rs 1,500')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Net sales' })).toHaveTextContent('Rs 1,500');
    expect(screen.getByRole('group', { name: 'Discounts' })).toHaveTextContent('Rs 0');
    expect(screen.queryByRole('group', { name: 'Gross profit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Needs attention' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the till' })).toHaveAttribute('href', '/pos');
    expect(screen.getByText('Cash in drawer today').parentElement).toHaveTextContent('Rs 1,250');
    expect(screen.getByText('JazzCash').parentElement).toHaveTextContent('Rs 250');
  });

  it('never warns a cashier about cost, even if the summary counted pending lines', async () => {
    mockApi({ ...signedInRoutes, ...salesToday(cashierSummary, { costPendingLines: 3 }) });
    renderApp('/');

    expect(await screen.findByText('Rs 1,500')).toBeInTheDocument();
    expect(screen.queryByText(/Cost pending/)).not.toBeInTheDocument();
  });

  it('warns the owner when sold items still wait for their cost', async () => {
    mockApi({
      ...signedInRoutes,
      ...signedInAs(manager),
      ...salesToday({ ...cashierSummary, grossProfit: 30000 }, { costPendingLines: 2 }),
      ...stockAlertRoutes,
    });
    renderApp('/');

    expect(
      await screen.findByText(
        'Cost pending for 2 sold items. They were sold before the stock arrived, so profit ' +
          'leaves out their cost until the purchase is received.',
      ),
    ).toBeInTheDocument();
  });

  it('shows shop and online sales side by side once there are online sales', async () => {
    mockApi({
      ...signedInRoutes,
      ...salesToday(cashierSummary, {
        byChannel: [
          { channel: 'till', saleCount: 2, netSales: 100000, refunds: 0 },
          { channel: 'online', saleCount: 1, netSales: 50000, refunds: 0 },
        ],
      }),
    });
    renderApp('/');

    expect(await screen.findByRole('heading', { name: 'Shop and online' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Shop (till)' })).toHaveTextContent('Rs 1,000');
    expect(screen.getByRole('group', { name: 'Online (Shop365)' })).toHaveTextContent(
      'Rs 5001 sales',
    );
  });

  it('shows a manager the stock that needs attention', async () => {
    mockApi({
      ...signedInRoutes,
      ...signedInAs(manager),
      ...salesToday({ ...cashierSummary, grossProfit: 30000 }, { costPendingLines: 0 }),
      ...stockAlertRoutes,
    });
    renderApp('/');

    expect(await screen.findByRole('link', { name: 'Low in the shop 2' })).toHaveAttribute(
      'href',
      '/products?lowStock=shop',
    );
    expect(screen.getByRole('link', { name: 'Low in the warehouse 1' })).toHaveAttribute(
      'href',
      '/products?lowStock=warehouse',
    );
    expect(await screen.findByRole('link', { name: 'Expired batches 4' })).toHaveAttribute(
      'href',
      '/inventory/expiry',
    );
    expect(await screen.findByRole('link', { name: 'Auto orders to check 2' })).toHaveAttribute(
      'href',
      '/purchase-orders/auto',
    );
    expect(await screen.findByText('Rs 300')).toBeInTheDocument();
    // Every cost is final, so there is no warning.
    expect(screen.queryByText(/Cost pending/)).not.toBeInTheDocument();
  });

  it('shows the owner this month against last month, with charts and best sellers', async () => {
    mockApi({
      ...signedInRoutes,
      ...signedInAs(manager),
      ...salesToday({ ...cashierSummary, grossProfit: 30000 }),
      ...stockAlertRoutes,
      ...overviewRoutes,
    });
    renderApp('/');

    const thisMonthCard = await screen.findByRole('group', { name: 'This month' });
    expect(await within(thisMonthCard).findByText('Rs 1,500')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Last month' })).toHaveTextContent('Rs 1,000');
    expect(screen.getByRole('group', { name: 'Vs last month' })).toHaveTextContent('+50%');
    expect(screen.getByRole('group', { name: 'Profit this month' })).toHaveTextContent('Rs 300');
    const lossCard = screen.getByRole('group', { name: 'Stock loss this month' });
    expect(await within(lossCard).findByText('Rs 50')).toBeInTheDocument();
    expect(lossCard).toHaveTextContent('2 write-offs. Profit after losses: Rs 250');
    expect(
      await screen.findByRole('img', { name: /^Daily sales this month. Total Rs 1,500./ }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('img', { name: 'Top products this month: Daal Mash Rs 1,250.' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('img', { name: 'Sales by category this month: Pulses Rs 1,500.' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All reports' })).toHaveAttribute('href', '/reports');
  });

  it('lets the owner check the sales and payments of chosen days', async () => {
    const days = 'dateFrom=2026-12-01&dateTo=2026-12-05';
    const fetchMock = mockApi({
      ...signedInRoutes,
      ...signedInAs(manager),
      ...stockAlertRoutes,
      ...overviewRoutes,
      [`GET /api/reports/sales-summary?${days}`]: salesSummary(cashierSummary),
    });
    renderApp(`/?${days}`);

    expect(
      await screen.findByText('Sales at the shop from 01-Dec-2026 to 05-Dec-2026.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('From')).toHaveTextContent('01-Dec-2026');
    expect(screen.getByLabelText('To')).toHaveTextContent('05-Dec-2026');
    expect(await screen.findByRole('heading', { name: 'Payments' })).toBeInTheDocument();
    expect((await screen.findByText('Cash')).parentElement).toHaveTextContent('Rs 1,250');
    expect(fetchMock).toHaveBeenCalledWith(`/api/reports/sales-summary?${days}`, expect.anything());
  });

  it("keeps a cashier on today's sales, whatever days the address asks for", async () => {
    const fetchMock = mockApi(signedInRoutes);
    renderApp('/?dateFrom=2026-12-01&dateTo=2026-12-05');

    expect(await screen.findByText('Your sales today.')).toBeInTheDocument();
    expect(await screen.findByText('Cash in drawer today')).toBeInTheDocument();
    expect(screen.queryByLabelText('From')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/reports/sales-summary?dateFrom=2026-12-01&dateTo=2026-12-05',
      expect.anything(),
    );
  });

  it('keeps the stock alerts but hides reports from a manager without them', async () => {
    const noReports = { ...manager, permissions: { ...manager.permissions, reports: false } };
    const fetchMock = mockApi({ ...signedInRoutes, ...signedInAs(noReports), ...stockAlertRoutes });
    renderApp('/reports');

    // `/reports` sends them to the dashboard.
    expect(await screen.findByRole('link', { name: 'Low in the shop 2' })).toBeInTheDocument();
    expect(screen.getByText('Your sales today.')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Reports' })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/reports/stock-value', expect.anything());
    expect(screen.queryByRole('heading', { name: 'This month at a glance' })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/api/reports/sales-by-day'),
      expect.anything(),
    );
  });

  it('hides the till from a manager who cannot sell, and /pos sends them home', async () => {
    const noSelling = { ...manager, permissions: { ...manager.permissions, sell: false } };
    mockApi({ ...signedInRoutes, ...signedInAs(noSelling), ...stockAlertRoutes });
    renderApp('/pos');

    expect(
      await screen.findByRole('heading', { name: `Welcome, ${manager.name}` }),
    ).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Point of sale' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open the till' })).not.toBeInTheDocument();
  });

  it('lists sessions and marks the current device', async () => {
    mockApi(signedInRoutes);
    renderApp('/');

    const list = await screen.findByRole('list', { name: 'Active sessions' });
    const items = within(list).getAllByRole('listitem');

    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText('Chrome on Windows')).toBeInTheDocument();
    expect(within(items[0]).getByText('This device')).toBeInTheDocument();
    expect(within(items[1]).getByText('Safari on iOS')).toBeInTheDocument();
  });

  it('signs out another device', async () => {
    const fetchMock = mockApi({
      ...signedInRoutes,
      'DELETE /api/auth/sessions/session-phone': { status: 204 },
    });
    const { user } = renderApp('/');

    await user.click(await screen.findByRole('button', { name: 'Sign out Safari on iOS' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Sign out this device?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sign out device' }));

    await waitFor(() => {
      const list = screen.getByRole('list', { name: 'Active sessions' });
      expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/sessions/session-phone',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('signs out and returns to the login page', async () => {
    mockApi({ ...signedInRoutes, 'POST /api/auth/logout': { status: 204 } });
    const { user } = renderApp('/');

    await user.click(await screen.findByRole('button', { name: /^sign out$/i }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Sign out?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('stays signed in when sign out is cancelled', async () => {
    const fetchMock = mockApi({ ...signedInRoutes, 'POST /api/auth/logout': { status: 204 } });
    const { user } = renderApp('/');

    await user.click(await screen.findByRole('button', { name: /^sign out$/i }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Sign out?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: `Welcome, ${testUser.name}` })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/auth/logout', expect.anything());
  });

  it('asks before signing out everywhere', async () => {
    mockApi({ ...signedInRoutes, 'POST /api/auth/logout-all': { status: 204 } });
    const { user } = renderApp('/');

    await user.click(await screen.findByRole('button', { name: 'Sign out everywhere' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Sign out everywhere?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sign out everywhere' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('shows an error with retry when sessions fail to load', async () => {
    mockApi({
      ...signedInRoutes,
      'GET /api/auth/sessions': {
        status: 500,
        body: { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } },
      },
    });
    renderApp('/');

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });
});
