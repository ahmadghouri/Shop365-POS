import { screen, within } from '@testing-library/react';
import { authResponse, mockApi, testUser } from '@/test/mock-api';
import { renderApp } from '@/test/render';

const superAdmin = { ...testUser, id: 'admin-1', name: 'Admin User', role: 'super_admin' };

// The editable fields, in form order.
const values = Object.freeze({
  shopName: 'Corner Mart',
  address: '12 Main Boulevard',
  phone: '0300 1234567',
  currencyLabel: 'Rs',
  timezone: 'Asia/Karachi',
  receiptFooter: 'Thank you for shopping!',
  receiptTerms: 'Exchange within 3 days\nBring this receipt',
  maxCashierDiscountPercent: 5,
  expenseCategories: ['Office', 'Staff', 'Rent'],
});

const scaleBarcode = Object.freeze({ enabled: false, prefix: '27', codeDigits: 5 });

const noSalesAccounts = Object.freeze({ cash: null, jazzcash: null, easypaisa: null, bank: null, card: null });

const settings = Object.freeze({
  ...values,
  scaleBarcode: { ...scaleBarcode, valueType: 'weight' },
  purchaseTaxes: [],
  salesAccounts: noSalesAccounts,
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const cashAccount = { id: 'account-cash', name: 'Cash in shop', type: 'cash', balance: 1_250_000, isActive: true };
const walletAccount = { ...cashAccount, id: 'account-wallet', name: 'Shop JazzCash', type: 'wallet', balance: 0 };

const settingsResponse = (value = settings) => ({ status: 200, body: { data: { settings: value } } });

const routes = {
  'POST /api/auth/refresh': authResponse(superAdmin),
  'GET /api/settings': settingsResponse(),
  'GET /api/money-accounts?status=active': {
    status: 200,
    body: { data: { accounts: [cashAccount, walletAccount] } },
  },
  'GET /api/online-store': {
    status: 200,
    body: {
      data: {
        connection: {
          status: 'not_connected',
          url: '',
          hasKey: false,
          keyHint: '',
          business: null,
          connectedAt: null,
          lastCheck: null,
        },
      },
    },
  },
};

async function replaceValue(user, label, value) {
  const input = await screen.findByLabelText(label);
  await user.clear(input);
  if (value) {
    await user.type(input, value);
  }
}

describe('SettingsPage', () => {
  it('loads the current settings into the form', async () => {
    mockApi(routes);
    renderApp('/settings');

    expect(await screen.findByLabelText('Shop name')).toHaveValue('Corner Mart');
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByLabelText('Address')).toHaveValue('12 Main Boulevard');
    expect(screen.getByLabelText('Phone')).toHaveValue('0300 1234567');
    expect(screen.getByLabelText('Currency label')).toHaveValue('Rs');
    expect(screen.getByLabelText('Time zone')).toHaveValue('Asia/Karachi');
    expect(screen.getByLabelText('Receipt footer')).toHaveValue('Thank you for shopping!');
    expect(screen.getByLabelText('Terms and conditions')).toHaveValue(values.receiptTerms);
    expect(screen.getByLabelText('Cashier discount limit (%)')).toHaveValue(5);
  });

  it('shows an error when the settings cannot be loaded', async () => {
    mockApi({
      ...routes,
      'GET /api/settings': {
        status: 500,
        body: { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } },
      },
    });
    renderApp('/settings');

    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    expect(screen.queryByLabelText('Shop name')).not.toBeInTheDocument();
  });

  it('saves the changes and shows the saved values', async () => {
    const saved = { ...settings, shopName: 'Fresh Mart', timezone: 'Asia/Dubai', maxCashierDiscountPercent: 10 };
    const fetchMock = mockApi({ ...routes, 'PATCH /api/settings': settingsResponse(saved) });
    const { user } = renderApp('/settings');

    await replaceValue(user, 'Shop name', 'Fresh Mart');
    await replaceValue(user, 'Time zone', 'asia/dubai');
    await replaceValue(user, 'Cashier discount limit (%)', '10');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    // The form shows the server's normalized time zone name.
    expect(screen.getByLabelText('Time zone')).toHaveValue('Asia/Dubai');
    const sent = {
      ...values,
      shopName: 'Fresh Mart',
      timezone: 'asia/dubai',
      maxCashierDiscountPercent: 10,
      scaleBarcode,
      salesAccounts: noSalesAccounts,
    };
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify(sent) }),
    );
  });

  it('shows field errors from the server', async () => {
    mockApi({
      ...routes,
      'PATCH /api/settings': {
        status: 400,
        body: {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Please check the highlighted fields',
            details: [{ field: 'timezone', message: 'Enter a valid time zone, for example Asia/Karachi' }],
          },
        },
      },
    });
    const { user } = renderApp('/settings');

    await replaceValue(user, 'Time zone', 'Mars/Olympus');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(
      await screen.findByText('Enter a valid time zone, for example Asia/Karachi'),
    ).toBeInTheDocument();
    expect(screen.getByText('Please check the highlighted fields')).toBeInTheDocument();
    expect(screen.getByLabelText('Time zone')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Time zone')).toHaveValue('Mars/Olympus');
  });

  it('checks required fields and the discount limit before sending', async () => {
    const fetchMock = mockApi(routes);
    const { user } = renderApp('/settings');

    await replaceValue(user, 'Shop name', '');
    await replaceValue(user, 'Cashier discount limit (%)', '101');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(await screen.findByText('Shop name is required')).toBeInTheDocument();
    expect(screen.getByText('Enter a whole number from 0 to 100')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/settings', expect.objectContaining({ method: 'PATCH' }));
  });

  it('turns on scale barcodes with a prefix and code length', async () => {
    const fetchMock = mockApi({ ...routes, 'PATCH /api/settings': settingsResponse() });
    const { user } = renderApp('/settings');

    await user.click(await screen.findByLabelText('Sell weighed items from scale labels'));
    await replaceValue(user, 'Scale prefix', '28');
    await replaceValue(user, 'Scale code digits', '4');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    const patch = fetchMock.mock.calls.find(([, options]) => options?.method === 'PATCH');
    expect(JSON.parse(patch[1].body).scaleBarcode).toEqual({ enabled: true, prefix: '28', codeDigits: 4 });
  });

  it('checks the scale prefix and code length, and shows server errors on them', async () => {
    const fetchMock = mockApi({
      ...routes,
      'PATCH /api/settings': {
        status: 400,
        body: {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Please check the highlighted fields',
            details: [{ field: 'scaleBarcode.prefix', message: 'Prefix rejected by the server' }],
          },
        },
      },
    });
    const { user } = renderApp('/settings');

    await replaceValue(user, 'Scale prefix', '20');
    await replaceValue(user, 'Scale code digits', '7');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(await screen.findByText('Enter 2 digits from 21 to 29')).toBeInTheDocument();
    expect(screen.getByText('Enter 4, 5 or 6')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/settings', expect.objectContaining({ method: 'PATCH' }));

    await replaceValue(user, 'Scale prefix', '29');
    await replaceValue(user, 'Scale code digits', '5');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(await screen.findByText('Prefix rejected by the server')).toBeInTheDocument();
    expect(screen.getByLabelText('Scale prefix')).toHaveAttribute('aria-invalid', 'true');
  });

  it('renames, removes and adds expense categories', async () => {
    const fetchMock = mockApi({ ...routes, 'PATCH /api/settings': settingsResponse() });
    const { user } = renderApp('/settings');

    await replaceValue(user, 'Expense category 2', 'Staff salaries');
    await user.click(screen.getByRole('button', { name: 'Remove expense category 3' }));
    await user.click(screen.getByRole('button', { name: 'Add category' }));
    await user.type(screen.getByLabelText('Expense category 3'), 'Tea');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    const patch = fetchMock.mock.calls.find(([, options]) => options?.method === 'PATCH');
    expect(JSON.parse(patch[1].body).expenseCategories).toEqual(['Office', 'Staff salaries', 'Tea']);
  });

  it('checks expense categories before sending, and shows server errors on them', async () => {
    const fetchMock = mockApi({
      ...routes,
      'PATCH /api/settings': {
        status: 400,
        body: {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Please check the highlighted fields',
            details: [{ field: 'expenseCategories.1', message: 'Category is too long' }],
          },
        },
      },
    });
    const { user } = renderApp('/settings');

    await replaceValue(user, 'Expense category 2', ' office ');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Each expense category must be different')).toBeInTheDocument();

    await replaceValue(user, 'Expense category 2', '');
    expect(screen.queryByText('Each expense category must be different')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('A category cannot be empty')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/settings', expect.objectContaining({ method: 'PATCH' }));

    await replaceValue(user, 'Expense category 2', 'Staff');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Category is too long')).toBeInTheDocument();
  });

  it('keeps at least one expense category', async () => {
    mockApi({ ...routes, 'GET /api/settings': settingsResponse({ ...settings, expenseCategories: ['Office'] }) });
    renderApp('/settings');

    expect(await screen.findByRole('button', { name: 'Remove expense category 1' })).toBeDisabled();
  });

  it('sends each kind of sales money to its chosen account', async () => {
    const chosen = { ...noSalesAccounts, cash: cashAccount.id, jazzcash: walletAccount.id };
    const fetchMock = mockApi({
      ...routes,
      'PATCH /api/settings': settingsResponse({ ...settings, salesAccounts: chosen }),
    });
    const { user } = renderApp('/settings');

    const cash = await screen.findByRole('combobox', { name: 'Cash' });
    expect(cash).toHaveTextContent('No account');
    expect(
      screen.getByText(
        'Each kind of payment goes to its account when a manager approves a cash count. A count with money of a method that has no account cannot be approved.',
      ),
    ).toBeInTheDocument();
    await user.click(cash);
    await user.click(await screen.findByRole('option', { name: /Cash in shop/ }));
    await user.click(screen.getByRole('combobox', { name: 'JazzCash' }));
    await user.click(await screen.findByRole('option', { name: /Shop JazzCash/ }));
    await user.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'JazzCash' })).toHaveTextContent('Shop JazzCash');
    const patch = fetchMock.mock.calls.find(([, options]) => options?.method === 'PATCH');
    expect(JSON.parse(patch[1].body).salesAccounts).toEqual(chosen);
  });

  it('keeps a sales account that was closed after it was chosen', async () => {
    const kept = { ...noSalesAccounts, bank: 'account-closed' };
    const fetchMock = mockApi({
      ...routes,
      'GET /api/settings': settingsResponse({ ...settings, salesAccounts: kept }),
      'PATCH /api/settings': settingsResponse({ ...settings, salesAccounts: kept }),
    });
    const { user } = renderApp('/settings');

    const hint = 'This account is closed, so a cash count with this money cannot be approved.';
    expect(await screen.findByText(hint)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Bank transfer' })).toHaveAccessibleDescription(hint);
    await user.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    const patch = fetchMock.mock.calls.find(([, options]) => options?.method === 'PATCH');
    expect(JSON.parse(patch[1].body).salesAccounts).toEqual(kept);
  });

  it('shows the server error when a sales account cannot be used', async () => {
    const message = 'Choose active accounts for sales money';
    mockApi({
      ...routes,
      'PATCH /api/settings': {
        status: 400,
        body: { error: { code: 'ACCOUNT_INVALID', message, details: [{ field: 'salesAccounts', message }] } },
      },
    });
    const { user } = renderApp('/settings');

    await user.click(await screen.findByRole('combobox', { name: 'Card' }));
    await user.click(await screen.findByRole('option', { name: /Cash in shop/ }));
    await user.click(screen.getByRole('button', { name: 'Save settings' }));

    const salesMoney = screen.getByRole('group', { name: 'Sales money' });
    expect(await within(salesMoney).findByText(message)).toBeInTheDocument();
  });

  it.each(['manager', 'cashier'])('redirects the %s role away from the page', async (role) => {
    mockApi({ ...routes, 'POST /api/auth/refresh': authResponse({ ...testUser, role }) });
    renderApp('/settings');

    // The layout renders in the same pass as the role check, so the page is decided by now.
    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Settings' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Shop name')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
  });
});
