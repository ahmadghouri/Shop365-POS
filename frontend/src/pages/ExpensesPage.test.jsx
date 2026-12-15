import { screen, waitFor, within } from '@testing-library/react';
import { resizeImage } from '@/lib/image';
import { mockApi, permissionsWith, testUser } from '@/test/mock-api';
import {
  apiError,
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

const RANGE = 'dateFrom=2026-11-01&dateTo=2026-11-30';
const LIST = `GET /api/expenses?page=1&${RANGE}`;
const CREATED_AT = '2026-11-10T05:00:00.000Z';

const cash = {
  id: 'account-cash',
  name: 'Cash in shop',
  type: 'cash',
  bankName: '',
  accountTitle: '',
  accountNumber: '',
  openingBalance: 0,
  balance: 1_250_000,
  isActive: true,
  createdAt: CREATED_AT,
};
const bank = { ...cash, id: 'account-bank', name: 'Meezan Bank', type: 'bank', balance: 0 };

const officeExpense = {
  id: 'expense-1',
  expenseNumber: 'EXP-000001',
  category: 'Office',
  paidTo: 'Office',
  amount: 40_000,
  account: { id: cash.id, name: cash.name, type: 'cash' },
  paidAt: CREATED_AT,
  reference: 'Bill 7',
  note: 'Stationery',
  items: [],
  itemsCost: 0,
  attachments: [{ id: 'photo-1', contentType: 'image/webp' }],
  status: 'completed',
  voidedAt: null,
  voidReason: null,
  createdBy: { id: manager.id, name: manager.name },
  createdAt: CREATED_AT,
};
const goodsExpense = {
  ...officeExpense,
  id: 'expense-2',
  expenseNumber: 'EXP-000002',
  category: 'Staff',
  paidTo: 'Bilal',
  amount: 0,
  account: null,
  reference: '',
  note: '',
  items: [
    {
      productId: daal.id,
      productName: 'Daal Mash',
      unitType: 'weight',
      location: 'shop',
      quantity: 500,
      unitCost: 40_000,
      cost: 20_000,
    },
  ],
  itemsCost: 20_000,
  attachments: [],
};

/** The session, settings with expense categories, and the account lists. */
const baseRoutes = (user) => ({
  ...signedInAs(user),
  'GET /api/settings': ok({ settings: { ...settings, expenseCategories: ['Office', 'Staff'] } }),
  'GET /api/money-accounts?status=all': ok({ accounts: [cash, bank] }),
  'GET /api/money-accounts?status=active': ok({ accounts: [cash, bank] }),
});

const listRoutes = (user = manager) => ({
  ...baseRoutes(user),
  [LIST]: ok({
    expenses: [goodsExpense, officeExpense],
    totals: { amount: 40_000, itemsCost: 20_000 },
    pagination: onePage(2),
  }),
});

const emptyList = ok({ expenses: [], totals: { amount: 0, itemsCost: 0 }, pagination: onePage(0) });

describe('ExpensesPage list', () => {
  it('lists the expenses with their totals', async () => {
    mockApi(listRoutes());
    renderApp(`/finance/expenses?${RANGE}`);

    const table = await screen.findByRole('table', { name: 'Expenses' });
    const officeRow = (await within(table).findByRole('link', { name: 'EXP-000001' })).closest('tr');
    expect(within(officeRow).getByText('Rs 400')).toBeInTheDocument();
    expect(within(officeRow).getByText('Cash in shop')).toBeInTheDocument();
    const goodsRow = within(table).getByRole('link', { name: 'EXP-000002' }).closest('tr');
    expect(within(goodsRow).getByText('Bilal')).toBeInTheDocument();
    expect(within(goodsRow).getByText('Daal Mash 500 g')).toBeInTheDocument();
    expect(screen.getByText(/^Paid out:/)).toHaveTextContent(
      'Paid out: Rs 400. Items from stock at cost: Rs 200. Voided expenses are not counted.',
    );
  });

  it('filters by category and account', async () => {
    const byCategory = `/api/expenses?page=1&${RANGE}&category=Office`;
    const byAccount = `${byCategory}&accountId=account-bank`;
    const fetchMock = mockApi({
      ...listRoutes(),
      [`GET ${byCategory}`]: emptyList,
      [`GET ${byAccount}`]: emptyList,
    });
    const { user } = renderApp(`/finance/expenses?${RANGE}`);

    await screen.findByRole('link', { name: 'EXP-000001' });
    await user.click(screen.getByRole('combobox', { name: 'Filter by category' }));
    await user.click(await screen.findByRole('option', { name: 'Office' }));
    await user.click(screen.getByRole('combobox', { name: 'Filter by account' }));
    await user.click(await screen.findByRole('option', { name: /Meezan Bank/ }));

    expect(await screen.findByText('No expenses match your filters.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(byCategory, expect.anything());
    expect(fetchMock).toHaveBeenCalledWith(byAccount, expect.anything());
  });

  it('searches every date for a number from a ledger link', async () => {
    const fetchMock = mockApi({
      ...baseRoutes(manager),
      'GET /api/expenses?page=1&search=EXP-000001': ok({
        expenses: [officeExpense],
        totals: { amount: 40_000, itemsCost: 0 },
        pagination: onePage(1),
      }),
    });
    renderApp('/finance/expenses?search=EXP-000001');

    expect(await screen.findByRole('link', { name: 'EXP-000001' })).toBeInTheDocument();
    expect(screen.getByText('Searching expenses from all dates.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/expenses?page=1&search=EXP-000001', expect.anything());
  });

  it('opens to a cashier given accounts, but not to one without it', async () => {
    const cashier = (permissions) => ({
      ...testUser,
      permissions: permissionsWith(false, { sell: true, ...permissions }),
    });
    mockApi({ ...listRoutes(cashier({ accounts: true })) });
    const { unmount } = renderApp(`/finance/expenses?${RANGE}`);
    expect(await screen.findByRole('button', { name: 'Add expense' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Expenses' })).toHaveAttribute('href', '/finance/expenses');
    unmount();

    mockApi({ ...listRoutes(cashier({ reports: true })) });
    renderApp(`/finance/expenses?${RANGE}`);
    expect(
      await screen.findByRole('heading', { name: `Welcome, ${testUser.name}` }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Expenses' })).not.toBeInTheDocument();
  });
});

describe('Add expense dialog', () => {
  const routes = {
    ...listRoutes(),
    ...catalogRoute(),
    'POST /api/attachments': ok(
      { attachment: { id: 'photo-1', contentType: 'image/webp', size: 10 } },
      201,
    ),
  };

  async function openDialog(user) {
    await user.click(await screen.findByRole('button', { name: 'Add expense' }));
    return screen.findByRole('dialog', { name: 'Add expense' });
  }

  it('records money from an account, products from the shop and a photo', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/expenses': ok({ expense: { ...officeExpense, expenseNumber: 'EXP-000003' } }, 201),
    });
    const { user } = renderApp(`/finance/expenses?${RANGE}`);

    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Add expense' }));
    expect(within(dialog).getByRole('combobox', { name: 'Category' })).toHaveAccessibleDescription(
      'Choose a category',
    );
    expect(within(dialog).getByText('Say who or where it was paid to')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter an amount or add items from stock')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('combobox', { name: 'Category' }));
    await user.click(await screen.findByRole('option', { name: 'Office' }));
    await user.type(within(dialog).getByLabelText('Paid to'), 'Office');
    await user.type(within(dialog).getByLabelText('Amount'), '400');
    await user.click(within(dialog).getByRole('button', { name: 'Add expense' }));
    expect(within(dialog).getByText('Choose the account the money came from')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('combobox', { name: 'From account' }));
    await user.click(await screen.findByRole('option', { name: 'Cash in shop (Cash, Rs 12,500)' }));
    await user.type(within(dialog).getByLabelText('Reference (optional)'), 'Bill 7');
    const search = await within(dialog).findByRole('combobox', { name: 'Search products' });
    await user.type(search, '2000000000015{Enter}');
    expect(within(dialog).getByLabelText('Quantity of Daal Mash')).toHaveValue('500');
    await user.upload(
      within(dialog).getByLabelText('Photos (receipt, bank slip)'),
      new File(['raw'], 'bill.jpg', { type: 'image/jpeg' }),
    );
    expect(await within(dialog).findByRole('img', { name: 'Photo 1' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Add expense' }));

    expect(await screen.findByText('Expense EXP-000003 was added.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/expenses')).toEqual({
      clientRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      category: 'Office',
      paidTo: 'Office',
      amount: 40_000,
      accountId: 'account-cash',
      reference: 'Bill 7',
      items: [{ productId: daal.id, location: 'shop', quantity: 500 }],
      attachmentIds: ['photo-1'],
    });
  });

  it('sends products only from the warehouse, and names short stock', async () => {
    const fetchMock = mockApi({
      ...routes,
      'POST /api/expenses': apiError(409, 'INSUFFICIENT_STOCK', 'Not enough stock for some items', [
        { productId: daal.id, productName: 'Daal Mash', location: 'warehouse', available: 200 },
      ]),
    });
    const { user } = renderApp(`/finance/expenses?${RANGE}`);

    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole('combobox', { name: 'Category' }));
    await user.click(await screen.findByRole('option', { name: 'Staff' }));
    await user.type(within(dialog).getByLabelText('Paid to'), 'Bilal');
    await user.click(within(dialog).getByRole('combobox', { name: 'Take items from' }));
    await user.click(await screen.findByRole('option', { name: 'Warehouse' }));
    const search = await within(dialog).findByRole('combobox', { name: 'Search products' });
    await user.type(search, '2000000000015{Enter}');
    await user.click(within(dialog).getByRole('button', { name: 'Add expense' }));

    expect(
      await within(dialog).findByText(
        'Not enough stock for some items: Daal Mash (only 200 g in the warehouse).',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('combobox', { name: 'From account' })).not.toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/expenses')).toEqual({
      clientRequestId: expect.any(String),
      category: 'Staff',
      paidTo: 'Bilal',
      amount: 0,
      items: [{ productId: daal.id, location: 'warehouse', quantity: 500 }],
      attachmentIds: [],
    });
  });

  it('offers staff names to a super admin', async () => {
    mockApi({
      ...routes,
      ...signedInAs(superAdmin),
      ...listRoutes(superAdmin),
      'GET /api/admin/users?limit=100&status=active': ok({
        users: [{ ...manager, activeSessions: 0 }],
        pagination: onePage(1),
      }),
    });
    const { user } = renderApp(`/finance/expenses?${RANGE}`);

    const dialog = await openDialog(user);
    const paidTo = within(dialog).getByLabelText('Paid to');
    const list = document.getElementById(paidTo.getAttribute('list'));
    await waitFor(() => expect(list.querySelector('option')).toHaveAttribute('value', manager.name));
  });
});

describe('Expense detail dialog', () => {
  const detailRoutes = (user) => ({
    ...listRoutes(user),
    'GET /api/expenses/expense-1': ok({ expense: officeExpense }),
  });

  it('shows the expense with its photos and lets the super admin void it', async () => {
    const fetchMock = mockApi({
      ...detailRoutes(superAdmin),
      'POST /api/expenses/expense-1/void': ok({
        expense: { ...officeExpense, status: 'voided', voidReason: 'Wrong amount' },
      }),
    });
    const { user } = renderApp(`/finance/expenses/expense-1?${RANGE}`);

    const dialog = await screen.findByRole('dialog', { name: 'Expense EXP-000001' });
    for (const text of ['Office', 'Rs 400', 'Cash in shop', 'Bill 7', 'Stationery', manager.name]) {
      expect(await within(dialog).findAllByText(text)).not.toHaveLength(0);
    }
    expect(within(dialog).getByRole('button', { name: 'Open photo 1' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Void expense' }));
    const voidDialog = await screen.findByRole('dialog', { name: 'Void EXP-000001?' });
    await user.type(within(voidDialog).getByLabelText('Reason'), 'Wrong amount');
    await user.click(within(voidDialog).getByRole('button', { name: 'Void' }));

    expect(await screen.findByText('EXP-000001 was voided.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/expenses/expense-1/void')).toEqual({
      reason: 'Wrong amount',
    });
  });

  it('opens from the list, shows items at cost, and has no void for a manager', async () => {
    mockApi({
      ...detailRoutes(manager),
      'GET /api/expenses/expense-2': ok({ expense: goodsExpense }),
    });
    const { user } = renderApp(`/finance/expenses?${RANGE}`);

    await user.click(await screen.findByRole('link', { name: 'EXP-000002' }));
    const dialog = await screen.findByRole('dialog', { name: 'Expense EXP-000002' });
    const items = await within(dialog).findByRole('table', { name: 'Items from stock' });
    const row = within(items).getByText('Daal Mash').closest('tr');
    expect(within(row).getByText('Shop')).toBeInTheDocument();
    expect(within(row).getByText('500 g')).toBeInTheDocument();
    expect(within(row).getByText('Rs 200')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Void expense' })).not.toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Expenses' })).toBeInTheDocument();
  });
});

describe('expense links', () => {
  it('links an expense entry in an account ledger to the expense', async () => {
    mockApi({
      ...baseRoutes(manager),
      [`GET /api/money-accounts/account-cash/entries?${RANGE}&page=1`]: ok({
        account: cash,
        openingBalance: 0,
        entries: [
          {
            id: 'entry-1',
            entryNumber: null,
            accountId: cash.id,
            type: 'expense',
            amount: -40_000,
            occurredAt: CREATED_AT,
            note: 'Paid to Office',
            ref: { kind: 'expense', id: 'expense-1', label: 'EXP-000001 (Office)' },
            attachments: [],
            status: 'completed',
            voidedAt: null,
            voidReason: null,
            createdBy: { id: manager.id, name: manager.name },
            createdAt: CREATED_AT,
            balance: -40_000,
          },
        ],
        closingBalance: -40_000,
        pagination: onePage(1),
      }),
    });
    renderApp(`/finance/accounts/account-cash?${RANGE}`);

    expect(await screen.findByRole('link', { name: 'EXP-000001 (Office)' })).toHaveAttribute(
      'href',
      '/finance/expenses/expense-1',
    );
  });
});
