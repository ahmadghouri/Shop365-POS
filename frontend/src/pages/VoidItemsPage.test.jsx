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

const ali = { id: 'cashier-ali', name: 'Ali' };
const sara = { id: 'cashier-sara', name: 'Sara' };

const voidItem = (fields) => ({
  id: 'void-1',
  kind: 'removed',
  cashier: ali,
  productId: 'product-surf',
  productName: 'Excel Surf',
  unitType: 'piece',
  unitId: 'unit-promo',
  unitLabel: 'Promo',
  quantity: 2,
  count: 2,
  amount: 90000,
  voidedAt: '2026-12-01T06:00:00.000Z',
  invoiceNo: null,
  ...fields,
});

const byCashier = [
  { cashier: ali, count: 2, amount: 115000 },
  { cashier: sara, count: 1, amount: 10000 },
];

const listed = (voidItems) => ok({ voidItems, byCashier, pagination: onePage(voidItems.length) });

const listPath = (query = '') =>
  `GET /api/void-items?page=1&dateFrom=${today}&dateTo=${today}${query}`;

describe('VoidItemsPage', () => {
  it('lists voids with how they happened, totals per cashier and the bills still sold', async () => {
    mockApi({
      ...signedInAs(manager),
      [listPath()]: listed([
        voidItem({ id: 'void-1', invoiceNo: 'INV-000042' }),
        voidItem({
          id: 'void-2',
          kind: 'reduced',
          productName: 'Daal Mash',
          unitType: 'weight',
          unitId: null,
          unitLabel: null,
          quantity: 500,
          count: null,
          amount: 25000,
        }),
      ]),
    });
    renderApp('/void-items');

    expect(await screen.findByRole('heading', { name: 'Void items' })).toBeInTheDocument();
    const surfRow = (await screen.findByText('Excel Surf')).closest('tr');
    expect(within(surfRow).getByText('2 × Promo (2 pcs)')).toBeInTheDocument();
    expect(within(surfRow).getByText('Rs 900')).toBeInTheDocument();
    expect(within(surfRow).getByText('Item removed')).toBeInTheDocument();
    expect(within(surfRow).getByRole('link', { name: 'INV-000042' })).toHaveAttribute(
      'href',
      '/sales?search=INV-000042',
    );
    const daalRow = screen.getByText('Daal Mash').closest('tr');
    expect(within(daalRow).getByText('500 g')).toBeInTheDocument();
    expect(within(daalRow).getByText('Quantity lowered')).toBeInTheDocument();
    expect(within(daalRow).getByText('Not sold')).toBeInTheDocument();

    const totals = screen.getByRole('region', { name: 'Voids by cashier' });
    expect(within(totals).getByText('Rs 1,150')).toBeInTheDocument();
    expect(within(totals).getByText('2 items')).toBeInTheDocument();
    expect(within(totals).getByText('1 item')).toBeInTheDocument();
  });

  it("shows one cashier's voids", async () => {
    const fetchMock = mockApi({
      ...signedInAs(manager),
      [listPath()]: listed([voidItem({ id: 'void-1' })]),
      [listPath('&cashierId=cashier-sara')]: listed([
        voidItem({ id: 'void-3', cashier: sara, productName: 'Biscuits', amount: 10000 }),
      ]),
    });
    const { user } = renderApp('/void-items');
    await screen.findByText('Excel Surf');

    await user.click(screen.getByRole('combobox', { name: 'Filter by cashier' }));
    await user.click(await screen.findByRole('option', { name: 'Sara' }));

    expect(await screen.findByText('Biscuits')).toBeInTheDocument();
    expect(screen.queryByText('Excel Surf')).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([url]) => url.includes('cashierId=cashier-sara')),
    ).toBe(true);
  });

  it('is in the menu for management, not for a cashier without reports', async () => {
    mockApi({ ...signedInAs(manager), [listPath()]: listed([]) });
    const { unmount } = renderApp('/void-items');
    expect(await screen.findByText('No items were voided on these days.')).toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', {
        name: 'Void items',
      }),
    ).toBeInTheDocument();
    unmount();

    mockApi(signedInAs(testUser));
    renderApp('/void-items');
    expect(
      await screen.findByRole('heading', { name: `Welcome, ${testUser.name}` }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: 'Main' })).queryByRole('link', {
        name: 'Void items',
      }),
    ).not.toBeInTheDocument();
  });
});
