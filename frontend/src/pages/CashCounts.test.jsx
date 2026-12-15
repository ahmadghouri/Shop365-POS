import { screen, waitFor, within } from '@testing-library/react';
import { idb } from '@/lib/idb';
import { mockApi, permissionsWith, testUser } from '@/test/mock-api';
import {
  apiError,
  catalogRoute,
  lastBody,
  manager,
  ok,
  onePage,
  settings,
  signedInAs,
} from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: settings.timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

const noSales = {
  summary: { saleCount: 0, grossSales: 0, discounts: 0, netSales: 0, refunds: 0, averageBasket: 0 },
  byCashier: [],
  byDay: [],
  byPaymentMethod: [],
};

// The last count closed at 9:00 pm yesterday (Karachi time) and kept Rs 200 in the drawer.
const lastCountAt = '2026-12-08T16:00:00.000Z';

// Rs 200 float, Rs 600 of cash sales, Rs 50 refunded and Rs 150 of khata: Rs 900.
const expected = {
  openingFloat: 20000,
  cashSales: 60000,
  cashRefunds: 5000,
  khataPayments: 15000,
  total: 90000,
};

const drawer = { id: 'account-drawer', name: 'Shop drawer' };
const wallet = { id: 'account-wallet', name: 'JazzCash wallet' };
const reviewer = { id: manager.id, name: manager.name };

// Besides the drawer's Rs 700 net cash, Rs 300 by JazzCash and Rs 200 by card; card has no account.
const salesMoney = (changes = {}) =>
  [
    { method: 'cash', takings: 70000, account: drawer },
    { method: 'jazzcash', takings: 30000, account: wallet },
    { method: 'easypaisa', takings: 0, account: null },
    { method: 'bank', takings: 0, account: null },
    { method: 'card', takings: 20000, account: null },
  ].map((row) => ({ ...row, ...changes[row.method] }));

// One Rs 500 and four Rs 100 notes and Rs 20 of coins: Rs 920, Rs 20 over. Rs 200 kept back.
const savedCount = {
  id: 'count-1',
  cashier: { id: testUser.id, name: testUser.name },
  period: { since: lastCountAt, until: '2026-12-09T12:30:00.000Z' },
  notes: [5000, 1000, 500, 100, 50, 20, 10].map((value) => ({
    value,
    count: { 500: 1, 100: 4 }[value] ?? 0,
  })),
  coins: 2000,
  counted: 92000,
  expected,
  difference: 2000,
  shortage: 0,
  excess: 2000,
  retained: 20000,
  handedOver: 72000,
  note: 'Counted with Ali',
  status: 'pending',
  takings: { cash: 70000, jazzcash: 30000, easypaisa: 0, bank: 0, card: 20000 },
  review: null,
  postings: [],
  createdAt: '2026-12-09T12:30:00.000Z',
};

const approvedCount = {
  ...savedCount,
  status: 'approved',
  review: { by: reviewer, at: '2026-12-09T13:00:00.000Z', note: null },
  postings: [
    { method: 'cash', account: drawer, amount: 72000 },
    { method: 'jazzcash', account: wallet, amount: 30000 },
  ],
};

const rejectedCount = {
  ...savedCount,
  status: 'rejected',
  review: { by: reviewer, at: '2026-12-09T13:00:00.000Z', note: 'Rs 50 note missing' },
};

const cashToday = (changes = {}) =>
  ok({
    period: { since: lastCountAt },
    expected,
    salesMoney: salesMoney(),
    pending: null,
    cashCounts: [],
    ...changes,
  });

const cashierRoutes = (changes) => ({
  ...signedInAs(testUser),
  ...catalogRoute(),
  'GET /api/cash-counts/today': cashToday(changes),
});

/** Opens the till and its Cash count panel. */
async function openCashCount() {
  const { user } = renderApp('/pos');
  await user.click(await screen.findByRole('button', { name: 'Cash count' }));
  await screen.findByRole('dialog', { name: 'Cash count' });
  return user;
}

async function openCountDialog(user) {
  await user.click(await screen.findByRole('button', { name: 'Count cash' }));
  return screen.findByRole('dialog', { name: 'Count cash' });
}

/** The value next to `label` in the dialog's summary. */
const summaryOf = (dialog, label) => within(dialog).getByText(label).nextSibling;

/** The dialog's "after approval" list, one `<li>` per payment method. */
function afterApproval(dialog) {
  return within(dialog)
    .getByRole('heading', { name: 'Goes to the accounts after approval' })
    .closest('section');
}

describe('Cash count', () => {
  it('lets a cashier count the open period, keep a float and see what goes to the accounts', async () => {
    let todayResponse = cashToday();
    const fetchMock = mockApi({
      ...cashierRoutes(),
      'GET /api/cash-counts/today': () => todayResponse,
      'POST /api/cash-counts': () => {
        todayResponse = cashToday({ pending: savedCount, cashCounts: [savedCount] });
        return ok({ cashCount: savedCount }, 201);
      },
    });
    const user = await openCashCount();

    expect(
      await screen.findByText('Not counted yet today. Your drawer should hold Rs 900.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Your next count covers everything since 08-Dec-2026, 9:00 pm.'),
    ).toBeInTheDocument();
    const dialog = await openCountDialog(user);
    expect(summaryOf(dialog, 'Opening float')).toHaveTextContent('Rs 200');
    expect(summaryOf(dialog, 'Cash sales')).toHaveTextContent('Rs 600');
    expect(summaryOf(dialog, 'Cash refunds')).toHaveTextContent('-Rs 50');
    expect(summaryOf(dialog, 'Khata received')).toHaveTextContent('Rs 150');
    expect(summaryOf(dialog, 'Expected')).toHaveTextContent('Rs 900');
    await user.type(within(dialog).getByLabelText('Rs 500'), '1');
    await user.type(within(dialog).getByLabelText('Rs 100'), '4');
    await user.type(within(dialog).getByLabelText('Rs 50'), 'x');
    await user.type(within(dialog).getByLabelText('Coins (total)'), '20');

    expect(summaryOf(dialog, 'Counted')).toHaveTextContent('Rs 920');
    expect(within(dialog).getByText('Over by Rs 20')).toBeInTheDocument();
    expect(summaryOf(dialog, 'Hand over')).toHaveTextContent('Rs 920');
    await user.type(within(dialog).getByLabelText('Keep in drawer (float)'), '200');
    expect(summaryOf(dialog, 'Hand over')).toHaveTextContent('Rs 720');

    const toSend = afterApproval(dialog);
    expect(within(toSend).getByText('to Shop drawer').closest('li')).toHaveTextContent('Rs 720');
    expect(within(toSend).getByText('to JazzCash wallet').closest('li')).toHaveTextContent('Rs 300');
    const card = within(toSend).getByText('(No account set)').closest('li');
    expect(card).toHaveTextContent('Card (No account set)');
    expect(card).toHaveTextContent('Rs 200');
    expect(toSend).not.toHaveTextContent('Easypaisa');
    expect(toSend).toHaveTextContent('Nothing moves until a manager approves this count.');
    expect(toSend).toHaveTextContent(
      'A manager cannot approve this count until an account is chosen for Card in Settings under Sales money.',
    );

    await user.type(within(dialog).getByLabelText('Note (optional)'), 'Counted with Ali');
    await user.click(within(dialog).getByRole('button', { name: 'Save count' }));

    expect(
      await screen.findByText('Cash count saved. It waits for a manager to approve it.'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Count cash' })).not.toBeInTheDocument(),
    );
    expect(lastBody(fetchMock, 'POST', '/api/cash-counts')).toEqual({
      clientRequestId: expect.any(String),
      notes: { 100: 4, 500: 1 },
      coins: 2000,
      retained: 20000,
      note: 'Counted with Ali',
    });
    expect((await screen.findByText('Counted at')).nextSibling).toHaveTextContent(
      '09-Dec-2026, 5:30 pm',
    );
    expect(screen.getByText('Difference').nextSibling).toHaveTextContent('Over by Rs 20');
    expect(screen.getByText('Waiting for approval')).toBeInTheDocument();
  });

  it('does not let a cashier count again while their last count waits for approval', async () => {
    mockApi(cashierRoutes({ pending: savedCount, cashCounts: [savedCount] }));
    await openCashCount();

    const waiting = 'Your last count is waiting for approval. Count again after it is reviewed.';
    expect(await screen.findByText(waiting)).toBeInTheDocument();
    const countButton = screen.getByRole('button', { name: 'Count cash' });
    expect(countButton).toBeDisabled();
    expect(countButton).toHaveAccessibleDescription(waiting);
    expect(screen.getByText('Waiting for approval')).toBeInTheDocument();
    expect(screen.queryByText(/Your drawer should/)).not.toBeInTheDocument();
  });

  it('shows the error when the last count started waiting meanwhile', async () => {
    const message = 'Your last count is waiting for approval. Count again after it is reviewed.';
    mockApi({
      ...cashierRoutes(),
      'POST /api/cash-counts': apiError(409, 'CASH_COUNT_PENDING', message),
    });
    const user = await openCashCount();

    const dialog = await openCountDialog(user);
    await user.type(within(dialog).getByLabelText('Rs 500'), '1');
    await user.click(within(dialog).getByRole('button', { name: 'Save count' }));

    expect(await within(dialog).findByText(message)).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
  });

  it('shows the server error when more cash is kept back than counted', async () => {
    const message = 'Keep back no more than you counted';
    mockApi({
      ...cashierRoutes(),
      'POST /api/cash-counts': apiError(400, 'VALIDATION_ERROR', message, [
        { field: 'retained', message },
      ]),
    });
    const user = await openCashCount();

    const dialog = await openCountDialog(user);
    await user.type(within(dialog).getByLabelText('Rs 100'), '1');
    await user.type(within(dialog).getByLabelText('Keep in drawer (float)'), '200');
    expect(summaryOf(dialog, 'Hand over')).toHaveTextContent('-Rs 100');
    await user.click(within(dialog).getByRole('button', { name: 'Save count' }));

    await waitFor(() =>
      expect(within(dialog).getByLabelText('Keep in drawer (float)')).toHaveAccessibleDescription(
        message,
      ),
    );
  });

  it('shows a short drawer in red, the reason it was rejected, and reopens its period', async () => {
    const shortCount = { ...rejectedCount, counted: 85000, difference: -5000 };
    mockApi(
      cashierRoutes({
        expected: { ...expected, cashSales: 65000, total: 95000 },
        cashCounts: [shortCount],
      }),
    );
    await openCashCount();

    expect(await screen.findByText('Short by Rs 50')).toHaveClass('text-destructive');
    expect(screen.getByText('Rejected')).toBeInTheDocument();
    expect(screen.getByText('by Mona Manager: Rs 50 note missing')).toBeInTheDocument();
    expect(screen.queryByText('Sent to accounts')).not.toBeInTheDocument();
    expect(screen.getByText('Your drawer should now hold Rs 950.')).toBeInTheDocument();
    expect(
      screen.getByText('Your next count covers everything since 08-Dec-2026, 9:00 pm.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Count cash' })).toBeEnabled();
  });

  it('shows what an approved count sent, and the next period starts with the kept float', async () => {
    mockApi(
      cashierRoutes({
        period: { since: approvedCount.createdAt },
        expected: { openingFloat: 20000, cashSales: 10000, cashRefunds: 0, khataPayments: 0, total: 30000 },
        salesMoney: salesMoney({
          cash: { takings: 10000 },
          jazzcash: { takings: 0 },
          card: { takings: 0 },
        }),
        cashCounts: [approvedCount],
      }),
    );
    const user = await openCashCount();

    expect(await screen.findByText('Approved')).toBeInTheDocument();
    expect(screen.getByText('by Mona Manager')).toBeInTheDocument();
    const sent = screen.getByText('Sent to accounts').parentElement;
    expect(within(sent).getByText('to Shop drawer').closest('li')).toHaveTextContent('Rs 720');
    expect(within(sent).getByText('to JazzCash wallet').closest('li')).toHaveTextContent('Rs 300');
    expect(screen.getByText('Your drawer should now hold Rs 300.')).toBeInTheDocument();
    expect(
      screen.getByText('Your next count covers everything since 09-Dec-2026, 5:30 pm.'),
    ).toBeInTheDocument();

    // Rs 300 counted, Rs 200 kept again: Rs 100 of new cash sales is handed over.
    const dialog = await openCountDialog(user);
    await user.type(within(dialog).getByLabelText('Rs 100'), '3');
    await user.type(within(dialog).getByLabelText('Keep in drawer (float)'), '200');

    expect(within(dialog).getByText('Matches')).toBeInTheDocument();
    const toSend = afterApproval(dialog);
    expect(within(toSend).getByText('to Shop drawer').closest('li')).toHaveTextContent('Rs 100');
    expect(toSend).not.toHaveTextContent('JazzCash');
    expect(toSend).not.toHaveTextContent('Card');
  });

  it('needs some cash entered before saving, on the first count too', async () => {
    const fetchMock = mockApi(
      cashierRoutes({ period: { since: null }, expected: { ...expected, openingFloat: 0, total: 70000 } }),
    );
    const user = await openCashCount();

    expect(
      await screen.findByText('This is your first count, so it covers all your sales so far.'),
    ).toBeInTheDocument();
    const dialog = await openCountDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Save count' }));

    expect(within(dialog).getByText('Enter the notes and coins in your drawer')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/cash-counts')).toBeUndefined();
  });

  it('warns that offline bills still waiting to sync are not in the expected cash', async () => {
    await idb.set('queue', 'bill-1', {
      id: 'bill-1',
      kind: 'sale',
      body: { offlineNo: 'OFF-1' },
      user: { id: testUser.id, name: testUser.name },
      createdAt: '2026-12-09T10:00:00.000Z',
      status: 'failed',
      error: 'Not enough stock',
    });
    mockApi(cashierRoutes());
    const user = await openCashCount();

    const dialog = await openCountDialog(user);

    expect(
      await within(dialog).findByText(/1 offline bill\(s\) are not synced yet/),
    ).toBeInTheDocument();
  });

  it('lets a manager count their own drawer at the till too', async () => {
    mockApi({ ...cashierRoutes(), ...signedInAs(manager) });
    await openCashCount();

    expect(
      await screen.findByText('Not counted yet today. Your drawer should hold Rs 900.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Count cash' })).toBeEnabled();
  });

  it('is not on the dashboard, which links managers to the counts page', async () => {
    mockApi({
      ...cashierRoutes(),
      ...signedInAs({ ...manager, permissions: permissionsWith(true, { reports: false }) }),
      'GET /api/auth/sessions': ok({ sessions: [] }),
      [`GET /api/reports/sales-summary?dateFrom=${today}&dateTo=${today}`]: ok(noSales),
      'GET /api/products?limit=1&lowStock=shop': ok({ products: [], pagination: onePage(0) }),
      'GET /api/products?limit=1&lowStock=warehouse': ok({ products: [], pagination: onePage(0) }),
      'GET /api/inventory/batches?limit=1&status=expired': ok({
        batches: [],
        pagination: onePage(0),
      }),
    });
    renderApp('/');

    expect(await screen.findByRole('heading', { name: 'Needs attention' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Count cash' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cash counts' })).toHaveAttribute(
      'href',
      '/cash-counts',
    );
  });
});

describe('CashCountsPage', () => {
  const days = 'dateFrom=2026-12-01&dateTo=2026-12-09';
  const listRoute = `GET /api/cash-counts?page=1&${days}`;
  const ali = { id: 'cashier-2', name: 'Ali Raza' };
  const bilal = { id: 'cashier-3', name: 'Bilal Khan' };

  const rowOf = async (name) => (await screen.findByRole('cell', { name })).closest('tr');

  /** The cell of `row` in the column headed `header`. */
  function cellOf(row, header) {
    const headers = screen.getAllByRole('columnheader').map((cell) => cell.textContent);
    return within(row).getAllByRole('cell')[headers.indexOf(header)];
  }

  it("lists every cashier's periods with the float, hand-over, review and what they sent", async () => {
    mockApi({
      ...signedInAs(manager),
      [listRoute]: ok({
        cashCounts: [
          savedCount,
          { ...approvedCount, id: 'count-2', cashier: ali },
          { ...rejectedCount, id: 'count-3', cashier: bilal, period: { ...savedCount.period, since: null } },
          { ...savedCount, id: 'count-4', cashier: reviewer },
        ],
        pagination: onePage(4),
      }),
    });
    renderApp(`/cash-counts?${days}`);

    const pending = await rowOf('Jane Doe');
    const period = cellOf(pending, 'Period');
    expect(period).toHaveTextContent('08-Dec-2026, 9:00 pm');
    expect(period).toHaveTextContent('to 09-Dec-2026, 5:30 pm');
    const expectedCell = cellOf(pending, 'Expected');
    expect(expectedCell).toHaveTextContent('Rs 900');
    expect(expectedCell).toHaveTextContent('Opening float Rs 200');
    expect(expectedCell).toHaveTextContent('Cash sales Rs 600');
    expect(expectedCell).toHaveTextContent('Cash refunds -Rs 50');
    expect(expectedCell).toHaveTextContent('Khata received Rs 150');
    const counted = cellOf(pending, 'Counted');
    expect(counted).toHaveTextContent('Rs 920');
    expect(counted).toHaveTextContent('1 × Rs 500');
    expect(counted).toHaveTextContent('4 × Rs 100');
    expect(counted).toHaveTextContent('Coins Rs 20');
    expect(counted).not.toHaveTextContent('Rs 5,000');
    expect(cellOf(pending, 'Short/Over')).toHaveTextContent('Over by Rs 20');
    expect(cellOf(pending, 'Kept in drawer')).toHaveTextContent('Rs 200');
    expect(cellOf(pending, 'Handed over')).toHaveTextContent('Rs 720');
    expect(pending).toHaveTextContent('Counted with Ali');
    expect(cellOf(pending, 'Status')).toHaveTextContent('Waiting for approval');
    expect(within(pending).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(within(pending).getByRole('button', { name: 'Reject' })).toBeInTheDocument();

    const approved = await rowOf('Ali Raza');
    expect(approved).toHaveTextContent('Approved');
    expect(approved).toHaveTextContent('by Mona Manager');
    const sent = cellOf(approved, 'Sent to accounts');
    expect(within(sent).getByText('to Shop drawer').closest('li')).toHaveTextContent('Rs 720');
    expect(within(sent).getByText('to JazzCash wallet').closest('li')).toHaveTextContent('Rs 300');
    expect(within(approved).queryByRole('button')).not.toBeInTheDocument();

    const rejected = await rowOf('Bilal Khan');
    expect(cellOf(rejected, 'Period')).toHaveTextContent(/^First count/);
    expect(rejected).toHaveTextContent('Rejected');
    expect(rejected).toHaveTextContent('by Mona Manager: Rs 50 note missing');
    expect(within(rejected).queryByRole('button')).not.toBeInTheDocument();
    // Another manager or the owner reviews the manager's own count.
    const own = await rowOf('Mona Manager');
    expect(own).toHaveTextContent('Your own count');
    expect(within(own).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cash counts' })).toHaveAttribute(
      'href',
      '/cash-counts',
    );
  });

  it('shows the counts of today by default', async () => {
    const fetchMock = mockApi({
      ...signedInAs(manager),
      [`GET /api/cash-counts?page=1&dateFrom=${today}&dateTo=${today}`]: ok({
        cashCounts: [],
        pagination: onePage(0),
      }),
    });
    renderApp('/cash-counts');

    expect(await screen.findByText('No cash counts on these days.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/cash-counts?page=1&dateFrom=${today}&dateTo=${today}`,
      expect.anything(),
    );
  });

  it('shows the counts waiting for approval of every day', async () => {
    const fetchMock = mockApi({
      ...signedInAs(manager),
      [`GET /api/cash-counts?page=1&dateFrom=${today}&dateTo=${today}`]: ok({
        cashCounts: [],
        pagination: onePage(0),
      }),
      'GET /api/cash-counts?page=1&status=pending': ok({
        cashCounts: [savedCount],
        pagination: onePage(1),
      }),
    });
    const { user } = renderApp('/cash-counts');

    await screen.findByText('No cash counts on these days.');
    await user.click(screen.getByRole('combobox', { name: 'Filter by status' }));
    await user.click(await screen.findByRole('option', { name: 'Waiting for approval' }));

    expect(await rowOf('Jane Doe')).toHaveTextContent('Waiting for approval');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/cash-counts?page=1&status=pending',
      expect.anything(),
    );
    expect(screen.queryByText('From')).not.toBeInTheDocument();
  });

  it('lets a manager approve a count after seeing what goes to the accounts', async () => {
    let cashCounts = [savedCount];
    const fetchMock = mockApi({
      ...signedInAs(manager),
      [listRoute]: () => ok({ cashCounts, pagination: onePage(1) }),
      'POST /api/cash-counts/count-1/approve': () => {
        cashCounts = [approvedCount];
        return ok({ cashCount: approvedCount });
      },
    });
    const { user } = renderApp(`/cash-counts?${days}`);

    await user.click(within(await rowOf('Jane Doe')).getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Approve this cash count?' });
    expect(dialog).toHaveTextContent(
      "Approving sends Rs 720 cash handed over, Rs 300 JazzCash, and Rs 200 Card from Jane Doe's count to the accounts set in Settings.",
    );
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(
      await screen.findByText('The count of Jane Doe is approved and its money is in the accounts.'),
    ).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/cash-counts/count-1/approve')).toEqual({});
    const row = await rowOf('Jane Doe');
    await waitFor(() => expect(row).toHaveTextContent('Approved'));
    expect(within(row).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('blocks approving while money of the count has no finance account', async () => {
    const fetchMock = mockApi({
      ...signedInAs(manager),
      // Cash has no account and card's account was closed; only JazzCash has an active one.
      'GET /api/settings': ok({
        settings: {
          ...settings,
          salesAccounts: { cash: null, jazzcash: wallet.id, easypaisa: null, bank: null, card: 'account-closed' },
        },
      }),
      'GET /api/money-accounts?status=active': ok({ accounts: [wallet] }),
      [listRoute]: ok({ cashCounts: [savedCount], pagination: onePage(1) }),
    });
    const { user } = renderApp(`/cash-counts?${days}`);

    expect(await screen.findByText('Choose a finance account for Cash')).toBeInTheDocument();
    await user.click(within(await rowOf('Jane Doe')).getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Approve this cash count?' });
    expect(
      await within(dialog).findByText('Choose a finance account for Cash and Card'),
    ).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      'A count with this money cannot be approved until one is chosen in Settings under Sales money. Ask the owner to choose one.',
    );
    const confirm = within(dialog).getByRole('button', { name: 'Approve' });
    expect(confirm).toBeDisabled();
    await user.click(confirm);
    expect(lastBody(fetchMock, 'POST', '/api/cash-counts/count-1/approve')).toBeUndefined();
  });

  it('shows why a count could not be approved', async () => {
    const message = 'Choose a finance account for Cash and JazzCash in Settings under Sales money first.';
    mockApi({
      ...signedInAs(manager),
      [listRoute]: ok({ cashCounts: [savedCount], pagination: onePage(1) }),
      'POST /api/cash-counts/count-1/approve': apiError(409, 'SALES_ACCOUNT_MISSING', message, [
        { method: 'cash' },
        { method: 'jazzcash' },
      ]),
    });
    const { user } = renderApp(`/cash-counts?${days}`);

    await user.click(within(await rowOf('Jane Doe')).getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Approve this cash count?' });
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it('lets a manager reject a count with a reason', async () => {
    let cashCounts = [savedCount];
    const fetchMock = mockApi({
      ...signedInAs(manager),
      [listRoute]: () => ok({ cashCounts, pagination: onePage(1) }),
      'POST /api/cash-counts/count-1/reject': () => {
        cashCounts = [rejectedCount];
        return ok({ cashCount: rejectedCount });
      },
    });
    const { user } = renderApp(`/cash-counts?${days}`);

    await user.click(within(await rowOf('Jane Doe')).getByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reject this cash count?' });
    await user.type(within(dialog).getByLabelText('Reason (optional)'), ' Rs 50 note missing ');
    await user.click(within(dialog).getByRole('button', { name: 'Reject count' }));

    expect(await screen.findByText('The count of Jane Doe was rejected.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(lastBody(fetchMock, 'POST', '/api/cash-counts/count-1/reject')).toEqual({
      note: 'Rs 50 note missing',
    });
    expect(await rowOf('Jane Doe')).toHaveTextContent('by Mona Manager: Rs 50 note missing');
  });

  it('shows a cashier with reports the counts but no review buttons', async () => {
    mockApi({
      ...signedInAs({ ...testUser, permissions: permissionsWith(false, { sell: true, reports: true }) }),
      [listRoute]: ok({ cashCounts: [savedCount], pagination: onePage(1) }),
    });
    renderApp(`/cash-counts?${days}`);

    expect(await rowOf('Jane Doe')).toHaveTextContent('Waiting for approval');
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
  });
});
