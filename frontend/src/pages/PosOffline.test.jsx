import { act, screen, waitFor, within } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { formatDateTime } from '@/lib/format';
import { idb } from '@/lib/idb';
import { authResponse, mockApi, networkDown, testUser, unauthorized } from '@/test/mock-api';
import {
  biscuits,
  catalogRoute,
  daal,
  lastBody,
  manager,
  ok,
  settings,
  signedInAs,
  toCatalogProduct,
} from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const SAVED_AT = '2026-12-08T04:14:00.000Z';
const BOX_BARCODE = '8964000000017';

/** What the till saved on its last online visit: the user, the catalog and the settings. */
async function saveOfflineCopies({
  user = testUser,
  savedAt = new Date().toISOString(),
  // The manager lowered Daal to Rs 480/kg since; the till still has the old copy at Rs 500/kg.
  products = [{ ...daal, salePrice: 48000 }, biscuits],
} = {}) {
  await idb.set('keyval', 'session', { user, savedAt });
  await idb.set('keyval', 'catalog', { value: products.map(toCatalogProduct), savedAt: SAVED_AT });
  await idb.set('keyval', 'settings', { value: settings, savedAt: SAVED_AT });
}

/** No request gets a response, as when the shop's internet is down. */
function serverDown() {
  globalThis.fetch = jest.fn(async () => networkDown());
  return globalThis.fetch;
}

function goOffline() {
  jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  act(() => {
    window.dispatchEvent(new Event('offline'));
  });
}

const sentTo = (fetchMock, url) => fetchMock.mock.calls.filter(([callUrl]) => callUrl === url);
const savedShopQuantities = async () =>
  Object.fromEntries(
    (await idb.get('keyval', 'catalog')).value.map((product) => [product.id, product.shopQuantity]),
  );

// React Query heard the offline event too; the next test starts online again.
afterEach(() => onlineManager.setOnline(true));

describe('PosPage offline', () => {
  it('opens offline for the saved user and sells for cash on a temporary slip', async () => {
    await saveOfflineCopies();
    const fetchMock = serverDown();
    const { user } = renderApp('/pos');

    const search = await screen.findByRole('combobox', { name: 'Search products' });
    expect(screen.getByText(`Cashier: ${testUser.name}`)).toBeInTheDocument();
    expect(screen.getByText('Offline')).toBeInTheDocument();
    expect(
      screen.getByText(`· prices from ${formatDateTime(SAVED_AT, settings.timezone)}`),
    ).toBeInTheDocument();

    await user.type(search, `${BOX_BARCODE}{Enter}`);
    await user.type(search, 'daal');
    await user.click(await screen.findByRole('option', { name: /Daal Mash/ }));
    const picker = await screen.findByRole('dialog', { name: 'Daal Mash' });
    await user.type(within(picker).getByLabelText('Custom quantity'), '1.5');
    await user.click(within(picker).getByRole('button', { name: 'Add to cart' }));
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    expect(within(checkout).getByText('Rs 1,120', { selector: 'output' })).toBeInTheDocument();
    await user.click(within(checkout).getByRole('button', { name: 'Exact' }));
    await user.click(within(checkout).getByRole('button', { name: /Complete sale/ }));

    const receipt = await screen.findByRole('dialog', { name: 'Sale complete' });
    const { code } = await idb.get('keyval', 'device');
    expect(code).toMatch(/^[A-Z0-9]{4}$/);
    const offlineNo = `OFF-${code}-000001`;
    expect(within(receipt).getByText('Slip').nextSibling).toHaveTextContent(offlineNo);
    expect(
      within(receipt).getByText(
        'Temporary slip. Your invoice number is given when the shop is back online.',
      ),
    ).toBeInTheDocument();
    expect(within(receipt).getByRole('img', { name: `Barcode ${offlineNo}` })).toBeInTheDocument();

    const [item] = await idb.getAll('queue');
    expect(item).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      kind: 'sale',
      status: 'pending',
      error: null,
      createdAt: expect.any(String),
      user: { id: testUser.id, name: testUser.name },
      body: {
        clientRequestId: item.id,
        offlineNo,
        soldAt: item.createdAt,
        items: [
          { productId: biscuits.id, unitId: 'unit-box', count: 1, unitPrice: 40000 },
          { productId: daal.id, quantity: 1500, unitPrice: 48000 },
        ],
        discount: 0,
        cashReceived: 112000,
        expectedTotal: 112000,
      },
      receipt: expect.objectContaining({ invoiceNo: null, offlineNo, total: 112000 }),
    });
    expect(await savedShopQuantities()).toEqual({ [daal.id]: 1500, [biscuits.id]: 8 });
    expect(sentTo(fetchMock, '/api/sales')).toHaveLength(0);
    await user.click(within(receipt).getByRole('button', { name: 'New sale' }));
    expect(await screen.findByRole('button', { name: '1 to sync' })).toBeInTheDocument();
  });

  it('sells offline even when the cached shop stock is short without asking', async () => {
    await saveOfflineCopies({ products: [biscuits] });
    const fetchMock = serverDown();
    const { user } = renderApp('/pos');

    const search = await screen.findByRole('combobox', { name: 'Search products' });
    await user.type(search, `${BOX_BARCODE}{Enter}`);
    await user.type(search, `${BOX_BARCODE}{Enter}`);
    await user.type(search, `${BOX_BARCODE}{Enter}`);

    const checkout = screen.getByRole('form', { name: 'Checkout' });
    await user.click(within(checkout).getByRole('button', { name: 'Exact' }));
    await user.click(within(checkout).getByRole('button', { name: /Complete sale/ }));

    expect(await screen.findByRole('dialog', { name: 'Sale complete' })).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(await idb.getAll('queue')).toHaveLength(1);
    expect(sentTo(fetchMock, '/api/sales')).toHaveLength(0);
  });

  it('shows an offer saving on the temporary slip', async () => {
    // The box of 8 is on offer at Rs 360 instead of 8 × Rs 50.
    const offerBox = { ...biscuits.units[0], label: 'Offer box', price: 36000 };
    await saveOfflineCopies({ products: [{ ...biscuits, units: [offerBox] }] });
    serverDown();
    const { user } = renderApp('/pos');

    const search = await screen.findByRole('combobox', { name: 'Search products' });
    await user.type(search, `${BOX_BARCODE}{Enter}`);
    await user.type(search, `${BOX_BARCODE}{Enter}`);
    expect(screen.getByText('Offer box · Rs 360 (Rs 40 off)')).toBeInTheDocument();
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    await user.click(within(checkout).getByRole('button', { name: 'Exact' }));
    await user.click(within(checkout).getByRole('button', { name: /Complete sale/ }));

    const receipt = await screen.findByRole('dialog', { name: 'Sale complete' });
    expect(within(receipt).getByText('Offer: Rs 80 off')).toBeInTheDocument();
    expect(within(receipt).getByText('You saved Rs 80')).toBeInTheDocument();
    const [item] = await idb.getAll('queue');
    expect(item.body.items).toEqual([
      { productId: biscuits.id, unitId: 'unit-box', count: 2, unitPrice: 36000 },
    ]);
  });

  it.each([
    ['the server says the session ended (401)', () => unauthorized(), 0],
    ['the saved session is more than a day old', networkDown, 25],
  ])('asks to sign in when %s', async (_case, refresh, hoursOld) => {
    await saveOfflineCopies({ savedAt: new Date(Date.now() - hoursOld * 3_600_000).toISOString() });
    mockApi({ 'POST /api/auth/refresh': refresh });
    renderApp('/pos');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    if (hoursOld === 0) {
      expect(await idb.get('keyval', 'session')).toBeUndefined();
    }
  });

  it('ends a sign out made offline on the server before its session can come back', async () => {
    await saveOfflineCopies();
    serverDown();
    const { user, unmount } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Sign out?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(await idb.get('keyval', 'signOut')).toBe(true);
    unmount();

    // The internet is back and the page reloads while the old refresh cookie is still there.
    let cookie = true;
    const fetchMock = mockApi({
      'POST /api/auth/logout': () => {
        cookie = false;
        return { status: 204 };
      },
      'POST /api/auth/refresh': () => (cookie ? authResponse() : unauthorized()),
    });
    renderApp('/pos');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/auth/logout',
      '/api/auth/refresh',
    ]);
    expect(await idb.get('keyval', 'signOut')).toBeUndefined();
  });

  it('keeps the cost shown at the till out of the saved catalog', async () => {
    // A user given the tillCost permission gets each product's avgCost.
    const products = [daal, biscuits].map((product) => ({
      ...toCatalogProduct(product),
      avgCost: 40000,
    }));
    mockApi({ ...signedInAs(manager), 'GET /api/products/catalog': ok({ products }) });
    renderApp('/pos');

    expect(await screen.findByRole('combobox', { name: 'Search products' })).toBeInTheDocument();
    await waitFor(async () => expect(await idb.get('keyval', 'catalog')).toBeDefined());
    const saved = (await idb.get('keyval', 'catalog')).value;
    expect(saved.map((product) => product.id)).toEqual([daal.id, biscuits.id]);
    expect(JSON.stringify(saved)).not.toMatch(/avgCost/);
  });

  it('takes only cash from a walk-in customer while offline', async () => {
    mockApi({ ...signedInAs(manager), ...catalogRoute([daal, biscuits]) });
    const { user } = renderApp('/pos');

    const checkout = await screen.findByRole('form', { name: 'Checkout' });
    expect(within(checkout).getByText('Customer')).toBeInTheDocument();
    expect(within(checkout).getByRole('button', { name: 'Other' })).toBeInTheDocument();
    expect(screen.queryByText('Offline')).not.toBeInTheDocument();

    goOffline();

    expect(await screen.findByText('Offline')).toBeInTheDocument();
    expect(
      within(checkout).getByText(
        'Cash sales only while offline. Khata and other payment methods need the internet.',
      ),
    ).toBeInTheDocument();
    expect(within(checkout).queryByText('Customer')).not.toBeInTheDocument();
    expect(within(checkout).queryByRole('button', { name: 'Other' })).not.toBeInTheDocument();
    await user.keyboard('{Alt>}o{/Alt}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('saves the sale offline with the same request id when the server cannot be reached', async () => {
    const fetchMock = mockApi({
      ...signedInAs(testUser),
      ...catalogRoute([daal, biscuits]),
      'POST /api/sales': networkDown,
    });
    const { user } = renderApp('/pos');

    await user.type(
      await screen.findByRole('combobox', { name: 'Search products' }),
      `${BOX_BARCODE}{Enter}`,
    );
    const search = screen.getByRole('combobox', { name: 'Search products' });
    await user.type(search, `${BOX_BARCODE}{Enter}`);
    await user.type(search, `${BOX_BARCODE}{Enter}`);
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    await user.type(within(checkout).getByLabelText('Cash received (F4)'), '1500');
    await user.click(within(checkout).getByRole('button', { name: /Complete sale/ }));

    const receipt = await screen.findByRole('dialog', { name: 'Sale complete' });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(within(receipt).getByText('Balance').nextSibling).toHaveTextContent('300.00');
    const [item] = await idb.getAll('queue');
    expect(item.id).toBe(lastBody(fetchMock, 'POST', '/api/sales').clientRequestId);
    expect(item.body).toMatchObject({
      items: [{ productId: biscuits.id, unitId: 'unit-box', count: 3, unitPrice: 40000 }],
      cashReceived: 150000,
      expectedTotal: 120000,
    });
    expect(screen.getByText('Offline')).toBeInTheDocument();
  });

  it('saves a refund without a receipt offline, and needs the internet for a receipt', async () => {
    const fetchMock = mockApi({ ...signedInAs(manager), ...catalogRoute([daal, biscuits]) });
    const { user } = renderApp('/pos');
    await screen.findByRole('combobox', { name: 'Search products' });
    goOffline();

    await user.keyboard('{Alt>}t{/Alt}');
    const dialog = await screen.findByRole('dialog', { name: 'Return items' });
    const search = within(dialog).getByRole('combobox', { name: 'Search products' });
    await user.type(search, 'INV-000007{Enter}');
    expect(
      within(dialog).getByText(
        'Returns from a receipt need the internet. Without it, scan or search the items to refund them.',
      ),
    ).toBeInTheDocument();

    await user.type(search, `${BOX_BARCODE}{Enter}`);
    await user.type(within(dialog).getByLabelText('Reason (optional)'), 'Torn box');
    await user.click(within(dialog).getByRole('button', { name: 'Refund Rs 400' }));

    expect(
      await screen.findByText(
        'Refund saved on this till: give Rs 400 back in cash. It syncs when the internet is back.',
      ),
    ).toBeInTheDocument();
    const [item] = await idb.getAll('queue');
    expect(item).toMatchObject({
      kind: 'return',
      status: 'pending',
      user: { id: manager.id, name: manager.name },
      body: {
        clientRequestId: item.id,
        returnedAt: item.createdAt,
        items: [{ productId: biscuits.id, unitId: 'unit-box', count: 1, unitPrice: 40000 }],
        expectedTotal: 40000,
        reason: 'Torn box',
      },
    });
    expect((await savedShopQuantities())[biscuits.id]).toBe(24);
    expect(sentTo(fetchMock, '/api/sales/returns')).toHaveLength(0);
    expect(fetchMock.mock.calls.some(([url]) => url.startsWith('/api/sales?'))).toBe(false);
  });
});

describe('Offline bills dialog', () => {
  /** A queued sale, refused by the server, and another cashier's sale still waiting. */
  const failedSale = {
    id: 'request-1',
    kind: 'sale',
    body: { clientRequestId: 'request-1', offlineNo: 'OFF-K7Q2-000001', expectedTotal: 40000 },
    user: { id: manager.id, name: manager.name },
    createdAt: '2026-12-08T04:20:00.000Z',
    status: 'failed',
    error: 'Some items are no longer for sale.',
  };
  const othersSale = {
    ...failedSale,
    id: 'request-2',
    body: { clientRequestId: 'request-2', offlineNo: 'OFF-K7Q2-000002', expectedTotal: 25000 },
    user: { id: testUser.id, name: testUser.name },
    createdAt: '2026-12-08T04:30:00.000Z',
    status: 'pending',
    error: null,
  };
  const failedRefund = {
    ...failedSale,
    id: 'request-3',
    kind: 'return',
    body: { clientRequestId: 'request-3', expectedTotal: 5000 },
    createdAt: '2026-12-08T04:40:00.000Z',
  };

  it('lists the bills, retries a failed one and lets a manager remove one', async () => {
    for (const item of [failedSale, othersSale, failedRefund]) {
      await idb.set('queue', item.id, item);
    }
    const fetchMock = mockApi({
      ...signedInAs(manager),
      ...catalogRoute([daal, biscuits]),
      'POST /api/sales/offline': ok({ sale: {}, stock: [] }, 201),
    });
    const { user } = renderApp('/pos');

    await user.click(await screen.findByRole('button', { name: '3 to sync' }));
    const dialog = await screen.findByRole('dialog', { name: 'Offline bills' });
    const failed = within(dialog).getByRole('listitem', { name: 'OFF-K7Q2-000001' });
    expect(failed).toHaveTextContent('Some items are no longer for sale.');
    expect(failed).toHaveTextContent('Failed');
    const others = within(dialog).getByRole('listitem', { name: 'OFF-K7Q2-000002' });
    expect(others).toHaveTextContent(`Syncs when ${testUser.name} signs in.`);
    expect(within(others).queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument();
    expect(sentTo(fetchMock, '/api/sales/offline')).toHaveLength(0);

    const listed = () => within(dialog).queryAllByRole('listitem');
    await user.click(within(failed).getByRole('button', { name: /Retry/ }));
    await waitFor(() => expect(listed()).toHaveLength(2));
    expect(lastBody(fetchMock, 'POST', '/api/sales/offline')).toEqual(failedSale.body);

    await user.click(within(dialog).getByRole('button', { name: 'Remove Refund' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Remove Refund?' });
    expect(confirm).toHaveTextContent('It was never recorded on the server.');
    await user.click(within(confirm).getByRole('button', { name: 'Remove bill' }));

    await waitFor(() => expect(listed()).toHaveLength(1));
    expect((await idb.getAll('queue')).map((item) => item.id)).toEqual(['request-2']);
    await user.keyboard('{Escape}');
    expect(await screen.findByRole('button', { name: '1 to sync' })).toBeInTheDocument();
  });
});
