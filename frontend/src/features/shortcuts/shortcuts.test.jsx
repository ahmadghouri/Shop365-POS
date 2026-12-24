import { screen, waitFor, within } from '@testing-library/react';
import { mockApi, testUser } from '@/test/mock-api';
import { biscuits, catalogRoute, findSaleDone, manager, ok, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';
import { comboOf } from './shortcuts';

const tillRoutes = (user) => ({
  ...signedInAs(user),
  ...catalogRoute([biscuits]),
});

/** Scans a "Box of 8" biscuits (Rs 400). */
async function scanBiscuits(user) {
  const search = await screen.findByRole('combobox', { name: 'Search products' });
  await user.type(search, '8964000000017{Enter}');
  return search;
}

const sidebarLink = (name) =>
  within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name });

describe('keyboard shortcuts', () => {
  it('reads Alt+letter and Ctrl+letter from the physical key and ignores other combos', () => {
    expect(comboOf({ key: 'å', code: 'KeyA', altKey: true })).toBe('Alt+A');
    expect(comboOf({ key: '1', code: 'Digit1', altKey: true })).toBe('Alt+1');
    expect(comboOf({ key: 'F2', code: 'F2' })).toBe('F2');
    expect(comboOf({ key: 'Enter', code: 'Enter', altKey: true })).toBe('Alt+Enter');
    expect(comboOf({ key: 'p', code: 'KeyP', ctrlKey: true })).toBe('Ctrl+P');
    expect(comboOf({ key: 'P', code: 'KeyP', ctrlKey: true, shiftKey: true })).toBeNull();
    expect(comboOf({ key: '1', code: 'Digit1', ctrlKey: true })).toBeNull();
    expect(comboOf({ key: 'I', code: 'KeyI', altKey: true, shiftKey: true })).toBeNull();
  });

  it('fills exact cash, focuses the discount and opens the customer search on the till', async () => {
    mockApi(tillRoutes(testUser));
    const { user } = renderApp('/pos');

    // Alt keys work while the cursor is still in the search box.
    const search = await scanBiscuits(user);
    expect(search).toHaveFocus();
    await user.keyboard('{Alt>}x{/Alt}');
    const checkout = screen.getByRole('form', { name: 'Checkout' });
    expect(within(checkout).getByLabelText('Cash received (F4)')).toHaveValue('400');

    await user.keyboard('{Alt>}i{/Alt}');
    expect(within(checkout).getByLabelText('Discount')).toHaveFocus();

    await user.keyboard('{Alt>}c{/Alt}');
    expect(await screen.findByRole('combobox', { name: 'Find a customer' })).toBeInTheDocument();
  });

  it('completes a sale without a window and reprints it with Alt+P', async () => {
    const sale = {
      id: 'sale-1',
      invoiceNo: 'INV-000001',
      cashier: { id: testUser.id, name: testUser.name },
      items: [],
      subtotal: 40000,
      discount: 0,
      roundOff: 0,
      total: 40000,
      paymentMethod: 'cash',
      paymentReference: null,
      cashReceived: 40000,
      change: 0,
      status: 'completed',
      void: null,
      returns: [],
      createdAt: '2026-12-01T06:00:00.000Z',
    };
    mockApi({ ...tillRoutes(testUser), 'POST /api/sales': ok({ sale, stock: [] }, 201) });
    const { user } = renderApp('/pos');

    await scanBiscuits(user);
    await user.keyboard('{F9}');
    await findSaleDone();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const print = jest.spyOn(window, 'print').mockImplementation(() => {});
    await user.keyboard('{Alt>}p{/Alt}');
    expect(print).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.print-area')).toHaveTextContent(sale.invoiceNo);
  });

  it('opens pages with Alt+digit, but not while typing', async () => {
    mockApi(signedInAs(manager));
    const { user } = renderApp('/profile');

    await screen.findByRole('navigation', { name: 'Main' });
    await user.keyboard('{Alt>}6{/Alt}');
    expect(sidebarLink('Products')).toHaveAttribute('aria-current', 'page');

    await user.click(screen.getByRole('link', { name: 'Profile' }));
    await user.click((await screen.findAllByRole('textbox'))[0]);
    await user.keyboard('{Alt>}3{/Alt}');
    expect(sidebarLink('My profile')).toHaveAttribute('aria-current', 'page');
  });

  it('lists only the shortcuts a cashier can use', async () => {
    mockApi(signedInAs(testUser));
    const { user } = renderApp('/');

    await screen.findByRole('navigation', { name: 'Main' });
    await user.keyboard('?');
    const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    const navigation = within(dialog).getByRole('region', { name: 'Navigation' });

    expect(within(navigation).getByText('Sales')).toBeInTheDocument();
    expect(within(navigation).queryByText('Products')).not.toBeInTheDocument();
    expect(within(navigation).queryByText('Reports')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('region', { name: 'Till' })).toHaveTextContent('Complete sale');
    expect(within(dialog).queryByText('Back to the dashboard')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/shift/i)).not.toBeInTheDocument();
  });

  it("uses the user's own keys on the till, its buttons and the help window", async () => {
    const ownKeys = { ...testUser, shortcuts: { productList: 'F3', hold: 'Ctrl+B' } };
    mockApi(tillRoutes(ownKeys));
    const { user } = renderApp('/pos');
    await scanBiscuits(user);

    expect(screen.getByRole('button', { name: 'Product list (F3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hold (Ctrl+B)' })).toBeInTheDocument();

    await user.keyboard('{F8}');
    expect(screen.queryByRole('dialog', { name: 'Product list' })).not.toBeInTheDocument();
    await user.keyboard('{F3}');
    const list = await screen.findByRole('dialog', { name: 'Product list' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(list).not.toBeInTheDocument());

    await user.keyboard('{Alt>}h{/Alt}');
    expect(screen.queryByRole('dialog', { name: 'Hold this bill' })).not.toBeInTheDocument();
    await user.keyboard('{Control>}b{/Control}');
    const hold = await screen.findByRole('dialog', { name: 'Hold this bill' });
    await user.click(within(hold).getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }));
    const help = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    const till = within(help).getByRole('region', { name: 'Till' });
    const productList = within(till).getByText('Product list').closest('li');
    expect(productList).toHaveTextContent('F3');
    expect(within(help).getByRole('link', { name: 'Change my keys' })).toHaveAttribute(
      'href',
      '/profile#shortcuts',
    );
  });

  it('opens the pages of a permission given to a cashier, and only those', async () => {
    const cashier = { ...testUser, permissions: { ...testUser.permissions, stock: true } };
    mockApi(signedInAs(cashier));
    renderApp('/inventory/transfers');

    const navigation = await screen.findByRole('navigation', { name: 'Main' });
    await waitFor(() => expect(sidebarLink('Dashboard')).toHaveAttribute('aria-current', 'page'));
    for (const name of ['Products', 'Stock movements', 'Expiry', 'Stock counts', 'Conversions']) {
      expect(sidebarLink(name)).toBeInTheDocument();
    }
    for (const name of ['Categories', 'Transfers', 'Purchase orders', 'Suppliers', 'Reports']) {
      expect(within(navigation).queryByRole('link', { name })).not.toBeInTheDocument();
    }
  });

  it('shows the manager the till button back to the dashboard', async () => {
    mockApi(tillRoutes(manager));
    const { user } = renderApp('/pos');

    await user.click(await screen.findByRole('button', { name: 'Keyboard shortcuts' }));
    const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });

    const till = within(dialog).getByRole('region', { name: 'Till' });
    const back = within(till).getByText('Back to the dashboard').closest('li');
    expect(within(back).getByText('Alt').tagName).toBe('KBD');
    expect(within(back).getByText('B')).toBeInTheDocument();
    const navigation = within(dialog).getByRole('region', { name: 'Navigation' });
    // Page keys stay consecutive: Alt+1 to Alt+8.
    expect(within(navigation).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'DashboardAlt1',
      'Point of saleAlt2',
      'SalesAlt3',
      'CustomersAlt4',
      'ReportsAlt5',
      'ProductsAlt6',
      'Purchase ordersAlt7',
      'TransfersAlt8',
    ]);
  });
});
