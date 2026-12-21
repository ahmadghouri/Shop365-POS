import { screen, waitFor, within } from '@testing-library/react';
import { mockApi } from '@/test/mock-api';
import { apiError, lastBody, manager, ok, signedInAs } from '@/test/pos-fixtures';
import { renderApp } from '@/test/render';

const daalCategory = {
  id: 'category-daal',
  name: 'Daal',
  department: 'Grocery',
  isActive: true,
  createdAt: '2026-12-01T12:00:00.000Z',
};
const riceCategory = { ...daalCategory, id: 'category-rice', name: 'Rice', isActive: false };

const LIST = 'GET /api/categories?status=all';

/** Lists only Daal until `mutationKey` has been called, then `after`. */
function changesAfter(mutationKey, mutationResult, after) {
  let changed = false;
  return {
    ...signedInAs(manager),
    [mutationKey]: () => {
      changed = true;
      return mutationResult;
    },
    [LIST]: () => ok({ categories: changed ? after : [daalCategory] }),
  };
}

async function openCategoriesPage(routes) {
  const fetchMock = mockApi(routes);
  const utils = renderApp('/categories');
  const table = await screen.findByRole('table', { name: 'Categories' });
  await within(table).findByText('Daal');
  return { fetchMock, table, ...utils };
}

const rowFor = (table, text) => within(table).getByText(text).closest('tr');

describe('CategoriesPage', () => {
  it('lists categories with their status', async () => {
    const { table } = await openCategoriesPage({
      ...signedInAs(manager),
      [LIST]: ok({ categories: [daalCategory, riceCategory] }),
    });

    expect(within(rowFor(table, 'Daal')).getByText('Active')).toBeInTheDocument();
    const riceRow = rowFor(table, 'Rice');
    expect(within(riceRow).getByText('Inactive')).toBeInTheDocument();
    expect(within(riceRow).getByText('01-Dec-2026')).toBeInTheDocument();
  });

  it('adds a category', async () => {
    const masala = { ...daalCategory, id: 'category-masala', name: 'Masala' };
    const { user, fetchMock, table } = await openCategoriesPage(
      changesAfter('POST /api/categories', ok({ category: masala }, 201), [daalCategory, masala]),
    );

    await user.click(screen.getByRole('button', { name: 'Add category' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add category' });
    await user.type(within(dialog).getByLabelText('Name'), '  Masala ');
    const department = within(dialog).getByLabelText('Department');
    expect(department).toHaveValue('Grocery');
    await user.clear(department);
    await user.type(department, 'Spices');
    await user.click(within(dialog).getByRole('button', { name: 'Add category' }));

    expect(await within(table).findByText('Masala')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST', '/api/categories')).toEqual({
      name: 'Masala',
      department: 'Spices',
    });
  });

  it('deactivates a category only after confirmation', async () => {
    const inactive = { ...daalCategory, isActive: false };
    const { user, fetchMock, table } = await openCategoriesPage(
      changesAfter('PATCH /api/categories/category-daal', ok({ category: inactive }), [inactive]),
    );

    await user.click(screen.getByRole('button', { name: 'Actions for Daal' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Deactivate category?' });
    expect(lastBody(fetchMock, 'PATCH', '/api/categories/category-daal')).toBeUndefined();
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }));

    expect(await within(table).findByText('Inactive')).toBeInTheDocument();
    expect(lastBody(fetchMock, 'PATCH', '/api/categories/category-daal')).toEqual({
      isActive: false,
    });
  });

  it('shows a taken name on the name field', async () => {
    const { user } = await openCategoriesPage({
      ...signedInAs(manager),
      [LIST]: ok({ categories: [daalCategory] }),
      'POST /api/categories': apiError(
        409,
        'CATEGORY_NAME_TAKEN',
        'A category with this name already exists',
      ),
    });

    await user.click(screen.getByRole('button', { name: 'Add category' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add category' });
    const name = within(dialog).getByLabelText('Name');
    await user.type(name, 'daal');
    await user.click(within(dialog).getByRole('button', { name: 'Add category' }));

    await waitFor(() => expect(name).toHaveAttribute('aria-invalid', 'true'));
    expect(name).toHaveAccessibleDescription('A category with this name already exists');
    expect(name).toHaveValue('daal');
  });
});
