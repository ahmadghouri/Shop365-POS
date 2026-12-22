import { screen, waitFor, within } from '@testing-library/react';
import { authResponse, mockApi } from '@/test/mock-api';
import { settings, superAdmin } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const KEY = 's365pos_FakeShop_0123456789abcdefghijABCDEFGHIJ0123';

const notConnected = Object.freeze({
  status: 'not_connected',
  url: '',
  hasKey: false,
  keyHint: '',
  business: null,
  connectedAt: null,
  lastCheck: null,
});

const connected = Object.freeze({
  status: 'connected',
  url: 'https://api.shop365.pk',
  hasKey: true,
  keyHint: 's365pos_FakeShop',
  business: { id: 'b1', name: 'Madina Super Store', status: 'active' },
  connectedAt: '2026-12-09T05:00:00.000Z',
  lastCheck: { at: '2026-12-09T05:00:00.000Z', ok: true, code: null, message: null },
});

const paused = Object.freeze({
  ...connected,
  status: 'error',
  lastCheck: {
    at: '2026-12-09T06:00:00.000Z',
    ok: false,
    code: 'POS_CONNECTION_PAUSED',
    message: 'The Shop365 admin has switched off POS for this shop.',
  },
});

const answer = (connection) => ({ status: 200, body: { data: { connection } } });

const routes = (connection, extra = {}) => ({
  'POST /api/auth/refresh': authResponse(superAdmin),
  'GET /api/settings': {
    status: 200,
    body: { data: { settings } },
  },
  'GET /api/money-accounts?status=active': { status: 200, body: { data: { accounts: [] } } },
  'GET /api/online-store': answer(connection),
  ...extra,
});

const section = async () =>
  screen.findByRole('form', { name: 'Online store (Shop365)' });

describe('Settings → Online store', () => {
  it('connects with the address and key, then shows the Shop365 shop', async () => {
    const fetchMock = mockApi(routes(notConnected, { 'PUT /api/online-store': answer(connected) }));
    const { user } = renderApp('/settings');
    const form = await section();

    expect(within(form).getByText('Not connected')).toBeInTheDocument();
    expect(within(form).queryByRole('button', { name: 'Disconnect' })).not.toBeInTheDocument();

    await user.type(within(form).getByLabelText('Shop365 address'), ' https://api.shop365.pk ');
    await user.type(within(form).getByLabelText('Shop365 key'), KEY);
    await user.click(within(form).getByRole('button', { name: 'Save and connect' }));

    expect(await within(form).findByText('Connected')).toBeInTheDocument();
    expect(within(form).getByText('Madina Super Store')).toBeInTheDocument();
    expect(within(form).getByLabelText('Shop365 key')).toHaveValue('');
    expect(within(form).getByText('Saved key: s365pos_FakeShop… Leave empty to keep it.'))
      .toBeInTheDocument();
    const put = fetchMock.mock.calls.find(([, options]) => options?.method === 'PUT');
    expect(JSON.parse(put[1].body)).toEqual({ url: 'https://api.shop365.pk', key: KEY });
  });

  it('checks the fields before sending them', async () => {
    const fetchMock = mockApi(routes(notConnected));
    const { user } = renderApp('/settings');
    const form = await section();

    await user.click(within(form).getByRole('button', { name: 'Save and connect' }));

    expect(within(form).getByText('Enter the Shop365 address, for example https://api.shop365.pk'))
      .toBeInTheDocument();
    expect(within(form).getByText('Enter the Shop365 key')).toBeInTheDocument();

    await user.type(within(form).getByLabelText('Shop365 address'), 'https://api.shop365.pk');
    await user.type(within(form).getByLabelText('Shop365 key'), 'abc123');
    await user.click(within(form).getByRole('button', { name: 'Save and connect' }));

    expect(within(form).getByText('This is not a Shop365 POS key. It starts with s365pos_'))
      .toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'PUT')).toBe(false);
  });

  it('keeps the saved key when the key field is left empty', async () => {
    const fetchMock = mockApi(routes(connected, { 'PUT /api/online-store': answer(connected) }));
    const { user } = renderApp('/settings');
    const form = await section();

    await user.click(within(form).getByRole('button', { name: 'Save and connect' }));

    await within(form).findByText('Connected');
    const put = fetchMock.mock.calls.find(([, options]) => options?.method === 'PUT');
    expect(JSON.parse(put[1].body)).toEqual({ url: 'https://api.shop365.pk' });
  });

  it('shows why a connection is not working, and checks it again', async () => {
    mockApi(routes(paused, { 'POST /api/online-store/check': answer(connected) }));
    const { user } = renderApp('/settings');
    const form = await section();

    expect(within(form).getByText('Not working')).toBeInTheDocument();
    expect(within(form).getByText('The Shop365 admin has switched off POS for this shop.'))
      .toBeInTheDocument();
    expect(within(form).getByText(/Last connected to:/)).toBeInTheDocument();

    await user.click(within(form).getByRole('button', { name: 'Check again' }));

    expect(await within(form).findByText('Connected')).toBeInTheDocument();
    expect(within(form).queryByText('The Shop365 admin has switched off POS for this shop.'))
      .not.toBeInTheDocument();
  });

  it('shows when new orders stopped coming after the last check, until a check works', async () => {
    const pullFailing = {
      ...connected,
      status: 'error',
      lastOrderPull: {
        at: '2026-12-09T07:00:00.000Z',
        ok: false,
        code: 'POS_KEY_INVALID',
        message: 'Shop365 did not accept this key.',
      },
    };
    const checkedLater = {
      ...pullFailing,
      status: 'connected',
      lastCheck: { at: '2026-12-09T08:00:00.000Z', ok: true, code: null, message: null },
    };
    mockApi(routes(pullFailing, { 'POST /api/online-store/check': answer(checkedLater) }));
    const { user } = renderApp('/settings');
    const form = await section();

    expect(within(form).getByText('Not working')).toBeInTheDocument();
    expect(
      within(form).getByText(
        'New orders are not coming from Shop365. Shop365 did not accept this key.',
      ),
    ).toBeInTheDocument();
    expect(within(form).getByText(/Last tried/)).toBeInTheDocument();

    await user.click(within(form).getByRole('button', { name: 'Check again' }));

    expect(await within(form).findByText('Connected')).toBeInTheDocument();
    expect(within(form).queryByText(/New orders are not coming/)).not.toBeInTheDocument();
  });

  it('shows the server field errors', async () => {
    mockApi(
      routes(notConnected, {
        'PUT /api/online-store': {
          status: 400,
          body: {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Please check the highlighted fields',
              details: [{ field: 'url', message: 'The Shop365 address must start with https://' }],
            },
          },
        },
      }),
    );
    const { user } = renderApp('/settings');
    const form = await section();

    await user.type(within(form).getByLabelText('Shop365 address'), 'http://shop365.pk');
    await user.type(within(form).getByLabelText('Shop365 key'), KEY);
    await user.click(within(form).getByRole('button', { name: 'Save and connect' }));

    expect(await within(form).findByText('The Shop365 address must start with https://'))
      .toBeInTheDocument();
  });

  it('disconnects after asking', async () => {
    mockApi(
      routes(connected, {
        'DELETE /api/online-store': answer({ ...notConnected, url: connected.url }),
      }),
    );
    const { user } = renderApp('/settings');
    const form = await section();

    await user.click(within(form).getByRole('button', { name: 'Disconnect' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Disconnect from Shop365?' });
    await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));

    expect(await within(form).findByText('Not connected')).toBeInTheDocument();
    expect(within(form).getByLabelText('Shop365 address')).toHaveValue('https://api.shop365.pk');
    expect(within(form).queryByRole('button', { name: 'Check again' })).not.toBeInTheDocument();
  });

  it('shows a failed stock push and sends all stock on request', async () => {
    let pushed = 0;
    const failedPush = {
      ...connected,
      lastStockPush: {
        at: '2026-12-09T07:00:00.000Z',
        ok: false,
        code: 'POS_CONNECTION_PAUSED',
        message: 'The Shop365 admin has switched off POS for this shop.',
        sent: 0,
      },
    };
    mockApi(
      routes(failedPush, {
        'POST /api/online-links/push': () => {
          pushed += 1;
          return { status: 200, body: { data: { result: { ok: true, code: null, sent: 3 } } } };
        },
      }),
    );
    const { user } = renderApp('/settings');
    const form = await section();

    expect(
      await within(form).findByText('The Shop365 admin has switched off POS for this shop.'),
    ).toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: 'Send stock now' }));

    await waitFor(() => expect(pushed).toBe(1));
  });

  it('sends each Shop365 payment method to its chosen money account', async () => {
    const wallet = { id: 'acc-jc', name: 'Shop JazzCash', type: 'wallet', balance: 0, isActive: true };
    const chosen = { cash_on_delivery: null, jazzcash: 'acc-jc', meezan_bank: null };
    const fetchMock = mockApi(
      routes(connected, {
        'GET /api/money-accounts?status=active': {
          status: 200,
          body: { data: { accounts: [wallet] } },
        },
        'PUT /api/online-store/money-accounts': answer({ ...connected, moneyAccounts: chosen }),
      }),
    );
    const { user } = renderApp('/settings');
    const form = await screen.findByRole('form', { name: 'Online money accounts' });

    expect(within(form).getByRole('combobox', { name: 'Cash on delivery' })).toHaveTextContent(
      'Shop365 online (made by the POS)',
    );
    await user.click(within(form).getByRole('combobox', { name: 'JazzCash' }));
    await user.click(await screen.findByRole('option', { name: /Shop JazzCash/ }));
    await user.click(within(form).getByRole('button', { name: 'Save money accounts' }));

    expect(await within(form).findByText('Saved.')).toBeInTheDocument();
    const put = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/money-accounts'));
    expect(JSON.parse(put[1].body)).toEqual(chosen);
  });

  it('shows no money accounts before the POS is connected', async () => {
    mockApi(routes(notConnected));
    renderApp('/settings');
    await section();

    expect(screen.queryByRole('form', { name: 'Online money accounts' })).not.toBeInTheDocument();
  });
});
