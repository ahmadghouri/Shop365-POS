import { screen, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import { manager, ok, onePage, settings, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: settings.timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

const totals = {
  all: { count: 3, amount: 20000 },
  till: { count: 1, amount: 5000 },
  shopRider: { count: 2, amount: 15000 },
  shop365Rider: { count: 0, amount: 0 },
};

const online = {
  saleId: 'sale-4',
  invoiceNo: 'INV-000004',
  createdAt: '2026-12-21T20:04:00.000Z',
  source: 'shopRider',
  amount: 5000,
  cashierName: null,
  customerName: 'Bilal',
  onlineNumber: 'S365-555228',
  riderName: 'Kashif',
};
const till = {
  ...online,
  saleId: 'sale-9',
  invoiceNo: 'INV-000009',
  source: 'till',
  cashierName: 'Ali',
  customerName: null,
  onlineNumber: null,
  riderName: null,
};

// This month by default.
const path = (query = '') =>
  `GET /api/reports/delivery-charges?page=1&dateFrom=${today.slice(0, 7)}-01&dateTo=${today}${query}`;
// The first render of the page can be slow when the whole suite runs at once.
const LOAD = { timeout: 5000 };

const listed = (charges) => ok({ totals, charges, pagination: onePage(charges.length) });

describe('DeliveryChargesPage', () => {
  it('shows the totals and each delivery, and filters by where it came from', async () => {
    mockApi({
      ...signedInAs(manager),
      [path()]: listed([online, till]),
      [path('&source=till')]: listed([till]),
    });
    const { user } = renderApp('/delivery-charges');

    const onlineRow = (await screen.findByText('S365-555228', {}, LOAD)).closest('tr');
    for (const text of ['Bilal', 'Kashif', 'Shop365, your rider', 'Rs 50']) {
      expect(within(onlineRow).getByText(text)).toBeInTheDocument();
    }
    expect(within(onlineRow).getByRole('link', { name: 'INV-000004' })).toHaveAttribute(
      'href',
      '/sales/sale-4',
    );
    const tillRow = screen.getByText('INV-000009').closest('tr');
    for (const text of ['Walk in customer', 'Ali', 'Shop counter']) {
      expect(within(tillRow).getByText(text)).toBeInTheDocument();
    }
    const all = screen.getByRole('group', { name: 'All delivery charges' });
    expect(within(all).getByText('Rs 200')).toBeInTheDocument();
    expect(within(all).getByText('3 deliveries')).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Shop counter' })).getByText('1 delivery'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: 'Filter by delivery' }));
    await user.click(await screen.findByRole('option', { name: 'Shop counter' }));
    await screen.findByText('INV-000009');
    expect(screen.queryByText('INV-000004')).not.toBeInTheDocument();
  });

  it('is not in the menu of a cashier without reports', async () => {
    mockApi(signedInAs(testUser));
    renderApp('/delivery-charges');
    await screen.findByRole('heading', { name: `Welcome, ${testUser.name}` }, LOAD);
    expect(screen.queryByRole('link', { name: 'Delivery charges' })).not.toBeInTheDocument();
  });
});
