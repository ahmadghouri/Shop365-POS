import { screen } from '@testing-library/react';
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
  maxCashierDiscountPercent: 5,
});

const scaleBarcode = Object.freeze({ enabled: false, prefix: '27', codeDigits: 5 });

const settings = Object.freeze({
  ...values,
  scaleBarcode: { ...scaleBarcode, valueType: 'weight' },
  purchaseTaxes: [],
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const settingsResponse = (value = settings) => ({ status: 200, body: { data: { settings: value } } });

const routes = {
  'POST /api/auth/refresh': authResponse(superAdmin),
  'GET /api/settings': settingsResponse(),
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
