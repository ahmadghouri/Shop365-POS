import { screen, within } from '@testing-library/react';
import { resizeImage } from '@/lib/image';
import { mockApi, permissionsWith, testUser } from '@/test/mock-api';
import { lastBody, manager, ok, onePage, signedInAs, superAdmin } from '@/test/pos-fixtures';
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

const CREATED_AT = '2026-11-01T05:00:00.000Z';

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

const bank = {
  id: 'account-bank',
  name: 'Meezan Bank',
  type: 'bank',
  bankName: 'Meezan Bank',
  accountTitle: 'Corner Mart',
  accountNumber: '0101-0102345678',
  openingBalance: 15_000_000,
  balance: 15_000_000,
  isActive: true,
  createdAt: CREATED_AT,
};

const listRoutes = {
  ...signedInAs(manager),
  'GET /api/money-accounts?status=active': ok({ accounts: [cash, bank] }),
};

describe('MoneyAccountsPage', () => {
  it('lists the accounts with their balances', async () => {
    mockApi(listRoutes);
    renderApp('/finance/accounts');

    const table = await screen.findByRole('table', { name: 'Accounts' });
    const cashRow = (await within(table).findByRole('link', { name: 'Cash in shop' })).closest('tr');
    expect(within(cashRow).getByText('Rs 12,500')).toBeInTheDocument();
    const bankRow = within(table).getByRole('link', { name: 'Meezan Bank' }).closest('tr');
    expect(within(bankRow).getByText('Bank')).toBeInTheDocument();
    expect(within(bankRow).getByText('Meezan Bank, 0101-0102345678')).toBeInTheDocument();
    expect(within(bankRow).getByText('Rs 150,000')).toBeInTheDocument();
  });

  it('adds a bank account with its opening balance', async () => {
    const fetchMock = mockApi({
      ...listRoutes,
      'POST /api/money-accounts': ok({ account: { ...bank, id: 'account-hbl', name: 'HBL' } }, 201),
    });
    const { user } = renderApp('/finance/accounts');

    await user.click(await screen.findByRole('button', { name: 'Add account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add account' });
    await user.type(within(dialog).getByLabelText('Name'), 'HBL');
    await user.click(within(dialog).getByRole('combobox', { name: 'Type' }));
    await user.click(await screen.findByRole('option', { name: 'Bank' }));
    await user.type(within(dialog).getByLabelText('Bank name'), 'Habib Bank');
    await user.type(within(dialog).getByLabelText('Account number or IBAN'), '1234-5678');
    const opening = within(dialog).getByLabelText('Opening balance');
    await user.clear(opening);
    await user.type(opening, '2500');
    await user.click(within(dialog).getByRole('button', { name: 'Add account' }));

    expect(await screen.findByText('HBL was added.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/money-accounts')).toEqual({
      name: 'HBL',
      type: 'bank',
      bankName: 'Habib Bank',
      accountTitle: '',
      accountNumber: '1234-5678',
      openingBalance: 250_000,
    });
  });

  it('records money in with where it came from and a photo of the slip', async () => {
    const fetchMock = mockApi({
      ...listRoutes,
      'POST /api/attachments': ok(
        { attachment: { id: 'photo-1', contentType: 'image/webp', size: 10 } },
        201,
      ),
      'POST /api/money-accounts/account-cash/money-in': ok(
        { entry: { id: 'entry-1' }, account: { ...cash, balance: 1_300_000 } },
        201,
      ),
    });
    const { user } = renderApp('/finance/accounts');

    await user.click(await screen.findByRole('button', { name: 'Money in to Cash in shop' }));
    const dialog = await screen.findByRole('dialog', { name: 'Money in' });
    await user.click(within(dialog).getByRole('button', { name: 'Add money' }));
    expect(within(dialog).getByText('Enter an amount')).toBeInTheDocument();
    expect(within(dialog).getByText('Say where the money came from')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Amount'), '500');
    await user.type(within(dialog).getByLabelText('Where it came from'), 'Owner investment');
    await user.upload(
      within(dialog).getByLabelText('Photos (receipt, bank slip)'),
      new File(['raw'], 'slip.jpg', { type: 'image/jpeg' }),
    );
    expect(await within(dialog).findByRole('img', { name: 'Photo 1' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Add money' }));

    expect(await screen.findByText('Rs 500 added to Cash in shop.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/money-accounts/account-cash/money-in')).toEqual({
      clientRequestId: expect.any(String),
      amount: 50_000,
      note: 'Owner investment',
      attachmentIds: ['photo-1'],
    });
  });

  it('moves money between two different accounts', async () => {
    const fetchMock = mockApi({
      ...listRoutes,
      'POST /api/money-accounts/transfers': ok({ entries: [], accounts: [cash, bank] }, 201),
    });
    const { user } = renderApp('/finance/accounts');

    await user.click(await screen.findByRole('button', { name: 'Move money' }));
    const dialog = await screen.findByRole('dialog', { name: 'Move money' });
    for (const field of ['From', 'To']) {
      await user.click(within(dialog).getByRole('combobox', { name: field }));
      await user.click(await screen.findByRole('option', { name: /Cash in shop/ }));
    }
    await user.type(within(dialog).getByLabelText('Amount'), '10000');
    await user.click(within(dialog).getByRole('button', { name: 'Move money' }));
    expect(within(dialog).getByText('Choose two different accounts')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('combobox', { name: 'To' }));
    await user.click(await screen.findByRole('option', { name: 'Meezan Bank (Bank, Rs 150,000)' }));
    await user.click(within(dialog).getByRole('button', { name: 'Move money' }));

    expect(await screen.findByText('Rs 10,000 moved.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/money-accounts/transfers')).toEqual({
      clientRequestId: expect.any(String),
      fromAccountId: 'account-cash',
      toAccountId: 'account-bank',
      amount: 1_000_000,
    });
  });

  it('opens to a cashier given accounts, but not to one who only pays suppliers', async () => {
    const cashier = (permissions) => ({
      ...testUser,
      permissions: permissionsWith(false, { sell: true, ...permissions }),
    });
    mockApi({ ...listRoutes, ...signedInAs(cashier({ accounts: true })) });
    const { unmount } = renderApp('/finance/accounts');
    expect(await screen.findByRole('button', { name: 'Add account' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Accounts' })).toHaveAttribute('href', '/finance/accounts');
    unmount();

    mockApi({ ...listRoutes, ...signedInAs(cashier({ supplierPayments: true })) });
    renderApp('/finance/accounts');
    expect(
      await screen.findByRole('heading', { name: `Welcome, ${testUser.name}` }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Accounts' })).not.toBeInTheDocument();
  });
});

describe('MoneyAccountPage', () => {
  const RANGE = 'dateFrom=2026-11-01&dateTo=2026-11-30';
  const moneyIn = {
    id: 'entry-1',
    entryNumber: 'IN-000001',
    accountId: cash.id,
    type: 'money_in',
    amount: 500_000,
    occurredAt: '2026-11-10T05:00:00.000Z',
    note: 'Sales banked',
    ref: null,
    attachments: [{ id: 'photo-1', contentType: 'image/webp' }],
    status: 'completed',
    voidedAt: null,
    voidReason: null,
    createdBy: { id: manager.id, name: manager.name },
    createdAt: '2026-11-10T05:00:00.000Z',
    balance: 1_500_000,
  };
  const moveOut = {
    ...moneyIn,
    id: 'entry-2',
    entryNumber: 'MOV-000001',
    type: 'transfer_out',
    amount: -250_000,
    occurredAt: '2026-11-12T05:00:00.000Z',
    note: '',
    ref: { kind: 'money_account', id: bank.id, label: 'Meezan Bank' },
    attachments: [],
    balance: 1_250_000,
  };
  const ledgerRoutes = {
    ...signedInAs(manager),
    [`GET /api/money-accounts/account-cash/entries?${RANGE}&page=1`]: ok({
      account: cash,
      openingBalance: 1_000_000,
      entries: [moneyIn, moveOut],
      closingBalance: 1_250_000,
      pagination: onePage(2),
    }),
  };

  it('shows the ledger with the balance before and after the dates', async () => {
    mockApi(ledgerRoutes);
    renderApp(`/finance/accounts/account-cash?${RANGE}`);

    expect(await screen.findByRole('heading', { name: /Cash in shop/ })).toBeInTheDocument();
    expect(screen.getByText('Balance before these dates:')).toHaveTextContent('Rs 10,000');
    expect(screen.getByText('Balance at the end:')).toHaveTextContent('Rs 12,500');
    const ledger = screen.getByRole('table', { name: 'Ledger' });
    const inRow = within(ledger).getByText('IN-000001').closest('tr');
    expect(within(inRow).getByText('Money in')).toBeInTheDocument();
    expect(within(inRow).getByText('Sales banked')).toBeInTheDocument();
    expect(within(inRow).getByText('Rs 5,000')).toBeInTheDocument();
    expect(within(inRow).getByText('Rs 15,000')).toBeInTheDocument();
    expect(within(inRow).getByRole('button', { name: 'Open photo 1' })).toBeInTheDocument();
    const outRow = within(ledger).getByText('MOV-000001').closest('tr');
    expect(within(outRow).getByText('To Meezan Bank')).toBeInTheDocument();
    expect(within(outRow).getByText('Rs 2,500')).toBeInTheDocument();
    expect(within(outRow).queryByRole('button', { name: /Open photo/ })).not.toBeInTheDocument();
    expect(within(ledger).queryByRole('button', { name: /Void/ })).not.toBeInTheDocument();
  });

  it('loads the ledger again for a new date range', async () => {
    const nextRange = 'dateFrom=2026-11-15&dateTo=2026-11-30';
    const fetchMock = mockApi({
      ...ledgerRoutes,
      [`GET /api/money-accounts/account-cash/entries?${nextRange}&page=1`]: ok({
        account: cash,
        openingBalance: 1_250_000,
        entries: [],
        closingBalance: 1_250_000,
        pagination: onePage(0),
      }),
    });
    const { user } = renderApp(`/finance/accounts/account-cash?${RANGE}`);

    await screen.findByRole('table', { name: 'Ledger' });
    await user.click(screen.getByLabelText('From'));
    await user.click(screen.getByRole('button', { name: /November 15th, 2026/ }));

    expect(await screen.findByText('No money in or out in these dates.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/money-accounts/account-cash/entries?${nextRange}&page=1`,
      expect.anything(),
    );
  });

  it('lets the super admin void money in with a reason', async () => {
    const fetchMock = mockApi({
      ...ledgerRoutes,
      ...signedInAs(superAdmin),
      'POST /api/money-accounts/entries/entry-1/void': ok({
        entries: [{ ...moneyIn, status: 'voided', voidReason: 'Counted twice' }],
      }),
    });
    const { user } = renderApp(`/finance/accounts/account-cash?${RANGE}`);

    await user.click(await screen.findByRole('button', { name: 'Void IN-000001' }));
    const dialog = await screen.findByRole('dialog', { name: 'Void IN-000001?' });
    await user.type(within(dialog).getByLabelText('Reason'), 'Counted twice');
    await user.click(within(dialog).getByRole('button', { name: 'Void' }));

    expect(await screen.findByText('IN-000001 was voided.')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/money-accounts/entries/entry-1/void')).toEqual({
      reason: 'Counted twice',
    });
  });
});
