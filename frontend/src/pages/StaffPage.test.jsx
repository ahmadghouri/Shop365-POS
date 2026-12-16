import { screen, waitFor, within } from '@testing-library/react';
import { authResponse, mockApi, permissionsWith, testUser } from '@/test/mock-api';
import { renderApp } from '@/test/render';

const superAdmin = {
  ...testUser,
  id: 'admin-1',
  name: 'Admin User',
  email: 'admin@example.com',
  role: 'super_admin',
};

const sara = {
  id: 'user-2',
  name: 'Sara Khan',
  email: 'sara@example.com',
  role: 'cashier',
  isActive: true,
  avatarVersion: null,
  createdAt: '2026-02-01T00:00:00.000Z',
  activeSessions: 1,
};

const stats = {
  totalUsers: 2,
  activeUsers: 2,
  byRole: { super_admin: 1, manager: 0, cashier: 1 },
  newUsersLast7Days: 1,
  activeSessions: 3,
};

const ok = (data, status = 200) => ({ status, body: { data } });
const failure = (status, code, message, details) => ({
  status,
  body: { error: { code, message, details } },
});
const listResponse = (users, pagination = { page: 1, limit: 10, total: users.length, totalPages: 1 }) =>
  ok({ users, pagination });

const LIST = 'GET /api/admin/users?page=1&limit=10';

const routes = {
  'POST /api/auth/refresh': authResponse(superAdmin),
  'GET /api/auth/sessions': ok({ sessions: [] }),
  'GET /api/admin/stats': ok({ stats }),
  [LIST]: listResponse([{ ...superAdmin, activeSessions: 2 }, sara]),
};

/** Serves `before` until the mutation route has been called, then `after`. */
function changesAfter(mutationKey, mutationResult, before, after) {
  let changed = false;
  return {
    [mutationKey]: () => {
      changed = true;
      return mutationResult;
    },
    [LIST]: () => listResponse(changed ? after : before),
  };
}

async function openStaffPage(extraRoutes = {}, url = '/staff') {
  const fetchMock = mockApi({ ...routes, ...extraRoutes });
  const utils = renderApp(url);
  const table = await screen.findByRole('table', { name: 'Staff' });
  await within(table).findByText(sara.email);
  return { fetchMock, table, ...utils };
}

const rowFor = (table, text) => within(table).getByText(text).closest('tr');

async function openRowAction(user, email, action) {
  await user.click(screen.getByRole('button', { name: `Actions for ${email}` }));
  await user.click(await screen.findByRole('menuitem', { name: action }));
}

describe('StaffPage', () => {
  it.each(['cashier', 'manager'])('redirects a %s to the dashboard', async (role) => {
    mockApi({ ...routes, 'POST /api/auth/refresh': authResponse({ ...testUser, role }) });
    renderApp('/staff');

    expect(
      await screen.findByRole('heading', { name: `Welcome, ${testUser.name}` }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Staff' })).not.toBeInTheDocument();
  });

  it('is linked from the navigation for super admins', async () => {
    mockApi(routes);
    const { user } = renderApp('/');

    await user.click(await screen.findByRole('link', { name: 'Staff' }));

    expect(await screen.findByRole('heading', { name: 'Staff', level: 1 })).toBeInTheDocument();
  });

  it('shows stats and the staff list', async () => {
    const { table } = await openStaffPage();

    const activeStaff = screen.getByRole('group', { name: 'Active staff' });
    expect(await within(activeStaff).findByText('2')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Cashiers' })).getByText('1')).toBeInTheDocument();

    expect(within(table).getAllByRole('row').slice(1)).toHaveLength(2);

    // The signed-in super admin cannot change their own role or access.
    const ownRow = rowFor(table, 'Admin User');
    expect(within(ownRow).getByText('You')).toBeInTheDocument();
    expect(within(ownRow).getByRole('combobox', { name: 'Role for admin@example.com' })).toBeDisabled();
    expect(within(ownRow).queryByRole('button', { name: /actions/i })).not.toBeInTheDocument();

    const saraRow = rowFor(table, 'Sara Khan');
    expect(within(saraRow).getByRole('combobox', { name: 'Role for sara@example.com' })).toHaveTextContent(
      'Cashier',
    );
    expect(within(saraRow).getByText('Active')).toBeInTheDocument();
    expect(within(saraRow).getByRole('button', { name: 'Actions for sara@example.com' })).toBeEnabled();
  });

  it('reads filters from the URL and resets them from the filter controls', async () => {
    const fetchMock = mockApi({
      ...routes,
      'GET /api/admin/users?page=1&limit=10&role=cashier&status=inactive': listResponse([]),
      'GET /api/admin/users?page=1&limit=10&role=cashier': listResponse([sara]),
    });
    const { user } = renderApp('/staff?role=cashier&status=inactive');

    expect(await screen.findByText('No staff match your filters.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Filter by role' })).toHaveTextContent('Cashier');
    const statusFilter = screen.getByRole('combobox', { name: 'Filter by status' });
    expect(statusFilter).toHaveTextContent('Inactive');

    await user.click(statusFilter);
    await user.click(await screen.findByRole('option', { name: 'All statuses' }));

    const table = await screen.findByRole('table', { name: 'Staff' });
    expect(within(table).getByText('Sara Khan')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/users?page=1&limit=10&role=cashier',
      expect.anything(),
    );
  });

  it('searches by name or email', async () => {
    mockApi({
      ...routes,
      'GET /api/admin/users?page=1&limit=10&search=sara': listResponse([sara]),
    });
    const { user } = renderApp('/staff');

    await user.type(await screen.findByRole('searchbox', { name: 'Search staff' }), 'sara');

    const table = screen.getByRole('table', { name: 'Staff' });
    await waitFor(() => expect(within(table).queryByText('Admin User')).not.toBeInTheDocument());
    expect(within(table).getByText('Sara Khan')).toBeInTheDocument();
  });

  it('paginates', async () => {
    const { user } = await openStaffPage({
      [LIST]: listResponse([sara], { page: 1, limit: 10, total: 12, totalPages: 2 }),
      'GET /api/admin/users?page=2&limit=10': listResponse([sara], {
        page: 2,
        limit: 10,
        total: 12,
        totalPages: 2,
      }),
    });

    await user.click(screen.getByRole('button', { name: /next/i }));

    expect(await screen.findByText(/Page 2 of 2/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled();
  });

  it('adds a staff member', async () => {
    const ali = { ...sara, id: 'user-3', name: 'Ali Raza', email: 'ali@example.com', role: 'manager' };
    const { user, fetchMock, table } = await openStaffPage(
      changesAfter('POST /api/admin/users', ok({ user: ali }, 201), [sara], [sara, ali]),
    );

    await user.click(screen.getByRole('button', { name: 'Add staff' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add staff' });
    await user.click(within(dialog).getByRole('button', { name: 'Create account' }));
    expect(within(dialog).getByText('Name is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Password is required')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Name'), 'Ali Raza');
    await user.type(within(dialog).getByLabelText('Email'), 'ali@example.com');
    await user.click(within(dialog).getByRole('combobox', { name: 'Role' }));
    await user.click(await screen.findByRole('option', { name: 'Manager' }));
    await user.type(within(dialog).getByLabelText('Password'), 'Password123');
    await user.click(within(dialog).getByRole('button', { name: 'Create account' }));

    expect(await within(table).findByText('Ali Raza')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/users',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          name: 'Ali Raza',
          email: 'ali@example.com',
          password: 'Password123',
          role: 'manager',
        }),
      }),
    );
  });

  it('shows a taken email on the email field', async () => {
    const { user } = await openStaffPage({
      'POST /api/admin/users': failure(409, 'EMAIL_TAKEN', 'An account with this email already exists'),
    });

    await user.click(screen.getByRole('button', { name: 'Add staff' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add staff' });
    await user.type(within(dialog).getByLabelText('Name'), 'Sara Again');
    await user.type(within(dialog).getByLabelText('Email'), 'sara@example.com');
    await user.type(within(dialog).getByLabelText('Password'), 'Password123');
    await user.click(within(dialog).getByRole('button', { name: 'Create account' }));

    const email = within(dialog).getByLabelText('Email');
    await waitFor(() => expect(email).toHaveAttribute('aria-invalid', 'true'));
    expect(email).toHaveAccessibleDescription('An account with this email already exists');
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Sara Again');
  });

  it('edits a name', async () => {
    const renamed = { ...sara, name: 'Sara Ahmed' };
    const { user, fetchMock, table } = await openStaffPage(
      changesAfter('PATCH /api/admin/users/user-2', ok({ user: renamed }), [sara], [renamed]),
    );

    await openRowAction(user, sara.email, 'Edit name');
    const dialog = await screen.findByRole('dialog', { name: 'Edit staff' });
    await user.clear(within(dialog).getByLabelText('Name'));
    await user.type(within(dialog).getByLabelText('Name'), 'Sara Ahmed');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await within(table).findByText('Sara Ahmed')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/users/user-2',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: 'Sara Ahmed' }) }),
    );
  });

  it('deactivates a staff member after confirmation', async () => {
    const inactive = { ...sara, isActive: false, activeSessions: 0 };
    const { user, fetchMock, table } = await openStaffPage(
      changesAfter('PATCH /api/admin/users/user-2', ok({ user: inactive }), [sara], [inactive]),
    );

    await openRowAction(user, sara.email, 'Deactivate');
    const dialog = await screen.findByRole('alertdialog', { name: 'Deactivate account?' });
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }));

    expect(await within(table).findByText('Inactive')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/users/user-2',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ isActive: false }) }),
    );
  });

  it('sets a new password', async () => {
    const { user, fetchMock } = await openStaffPage({
      'PUT /api/admin/users/user-2/password': { status: 204 },
    });

    await openRowAction(user, sara.email, 'Set password');
    const dialog = await screen.findByRole('dialog', { name: 'Set password' });
    await user.type(within(dialog).getByLabelText('New password'), 'short');
    await user.click(within(dialog).getByRole('button', { name: 'Set password' }));
    expect(within(dialog).getByText('Password must be at least 8 characters')).toBeInTheDocument();

    await user.clear(within(dialog).getByLabelText('New password'));
    await user.type(within(dialog).getByLabelText('New password'), 'BrandNew123');
    await user.click(within(dialog).getByRole('button', { name: 'Set password' }));

    expect(await screen.findByText(/Sara Khan was signed out on every device/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/users/user-2/password',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ password: 'BrandNew123' }) }),
    );
  });

  it('changes a role', async () => {
    const manager = { ...sara, role: 'manager', activeSessions: 0 };
    const { user, fetchMock } = await openStaffPage(
      changesAfter('PATCH /api/admin/users/user-2/role', ok({ user: manager }), [sara], [manager]),
    );

    const roleSelect = screen.getByRole('combobox', { name: 'Role for sara@example.com' });
    await user.click(roleSelect);
    await user.click(await screen.findByRole('option', { name: 'Manager' }));

    await waitFor(() => expect(roleSelect).toHaveTextContent('Manager'));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/users/user-2/role',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ role: 'manager' }) }),
    );
  });

  it('shows an error when an action fails', async () => {
    const { user } = await openStaffPage({
      'DELETE /api/admin/users/user-2/sessions': failure(404, 'USER_NOT_FOUND', 'User not found'),
    });

    await openRowAction(user, sara.email, 'Sign out everywhere');
    const dialog = await screen.findByRole('alertdialog', { name: 'Sign out everywhere?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sign out everywhere' }));

    expect(await screen.findByText('User not found')).toBeInTheDocument();
  });

  it('shows an error with retry when the list fails to load', async () => {
    mockApi({ ...routes, [LIST]: failure(500, 'INTERNAL_ERROR', 'Something went wrong') });
    renderApp('/staff');

    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  describe('staff permissions', () => {
    const mona = {
      ...sara,
      id: 'user-3',
      name: 'Mona Manager',
      email: 'mona@example.com',
      role: 'manager',
      permissions: permissionsWith(true, { voidSupplierPayments: false, tillCost: false }),
    };
    const otherAdmin = { ...superAdmin, id: 'admin-2', email: 'owner2@example.com' };
    const team = [{ ...superAdmin, activeSessions: 2 }, sara, mona, otherAdmin];

    it('turns switches off and on and saves every permission', async () => {
      // Every key, in the backend's order, with two switched off and voiding and till cost on.
      const saved = permissionsWith(true, { stock: false, reports: false });
      const { fetchMock, user } = await openStaffPage({
        [LIST]: listResponse(team),
        'PUT /api/admin/users/user-3/permissions': ok({ user: { ...mona, permissions: saved } }),
      });

      await openRowAction(user, mona.email, 'Permissions');
      const dialog = await screen.findByRole('dialog', { name: 'Permissions for Mona Manager' });
      const voiding = within(dialog).getByRole('switch', { name: 'Void supplier payments' });
      expect(voiding).not.toBeChecked();
      expect(voiding).toHaveAccessibleDescription(
        'Cancel a payment made to a supplier. Off until the owner turns it on.',
      );
      await user.click(voiding);
      const tillCost = within(dialog).getByRole('switch', { name: 'Cost at the till' });
      expect(tillCost).not.toBeChecked();
      await user.click(tillCost);
      await user.click(within(dialog).getByRole('switch', { name: 'Stock' }));
      await user.click(within(dialog).getByRole('switch', { name: 'Reports' }));
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('Permissions saved for Mona Manager.')).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/admin/users/user-3/permissions',
        expect.objectContaining({
          method: 'PUT',
          body: JSON.stringify({ permissions: saved }),
        }),
      );
    });

    it("turns a cashier's extra switches on", async () => {
      const cashier = { ...sara, permissions: permissionsWith(false, { sell: true }) };
      const saved = permissionsWith(false, { sell: true, voidsAndReturns: true });
      const { fetchMock, user } = await openStaffPage({
        [LIST]: listResponse([{ ...superAdmin, activeSessions: 2 }, cashier]),
        'PUT /api/admin/users/user-2/permissions': ok({ user: { ...cashier, permissions: saved } }),
      });

      await openRowAction(user, sara.email, 'Permissions');
      const dialog = await screen.findByRole('dialog', { name: 'Permissions for Sara Khan' });
      expect(within(dialog).getByText(/Turn on what this cashier may do/)).toBeInTheDocument();
      expect(within(dialog).getByRole('switch', { name: 'Sell' })).toBeChecked();
      await user.click(within(dialog).getByRole('switch', { name: 'Voids and returns' }));
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('Permissions saved for Sara Khan.')).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/admin/users/user-2/permissions',
        expect.objectContaining({ method: 'PUT', body: JSON.stringify({ permissions: saved }) }),
      );
    });

    it('has no Permissions for a super admin', async () => {
      const { user } = await openStaffPage({ [LIST]: listResponse(team) });

      await user.click(screen.getByRole('button', { name: 'Actions for owner2@example.com' }));

      expect(await screen.findByRole('menuitem', { name: 'Set password' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Permissions' })).not.toBeInTheDocument();
    });
  });
});
