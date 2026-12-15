import { expect, test } from '@playwright/test';
import { SUPER_ADMIN, createStaffViaApi, loginViaUi, newStaff } from './helpers.js';

/** Signs in as the seeded super_admin and opens the staff page in a new browser context. */
async function openStaffPage(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginViaUi(page, SUPER_ADMIN);
  await page.getByRole('link', { name: 'Staff', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Staff', level: 1 })).toBeVisible();
  return { context, page };
}

/** Narrows the list to one person and returns their table row. */
async function findStaffRow(page, email) {
  await page.getByRole('searchbox', { name: 'Search staff' }).fill(email);
  const row = page.getByRole('row').filter({ hasText: email });
  await expect(row).toHaveCount(1);
  return row;
}

test.describe('staff management', () => {
  for (const role of ['manager', 'cashier']) {
    test(`a ${role} cannot open the staff page`, async ({ page, request }) => {
      const staff = await createStaffViaApi(request, { role });
      await loginViaUi(page, staff);
      await expect(page.getByRole('heading', { name: `Welcome, ${staff.name}` })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Staff', exact: true })).toHaveCount(0);

      await page.goto('/staff');
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole('heading', { name: `Welcome, ${staff.name}` })).toBeVisible();
    });
  }

  test('super admin creates a staff account that can sign in', async ({ browser, page }) => {
    const staff = newStaff('manager');
    const admin = await openStaffPage(browser);

    await admin.page.getByRole('button', { name: 'Add staff' }).click();
    const dialog = admin.page.getByRole('dialog', { name: 'Add staff' });
    await dialog.getByLabel('Name').fill(staff.name);
    await dialog.getByLabel('Email').fill(staff.email);
    await dialog.getByRole('combobox', { name: 'Role' }).click();
    await admin.page.getByRole('option', { name: 'Manager' }).click();
    await dialog.getByLabel('Password', { exact: true }).fill(staff.password);
    await dialog.getByRole('button', { name: 'Create account' }).click();
    await expect(dialog).toBeHidden();

    const row = await findStaffRow(admin.page, staff.email);
    await expect(row.getByRole('combobox', { name: `Role for ${staff.email}` })).toHaveText('Manager');
    await expect(row.getByText('Active', { exact: true })).toBeVisible();

    await loginViaUi(page, staff);
    await expect(page.getByRole('heading', { name: `Welcome, ${staff.name}` })).toBeVisible();

    await admin.context.close();
  });

  test('a deactivated account cannot sign in', async ({ browser, page, request }) => {
    const staff = await createStaffViaApi(request);
    const admin = await openStaffPage(browser);

    const row = await findStaffRow(admin.page, staff.email);
    await row.getByRole('button', { name: `Actions for ${staff.email}` }).click();
    await admin.page.getByRole('menuitem', { name: 'Deactivate' }).click();
    await admin.page
      .getByRole('alertdialog', { name: 'Deactivate account?' })
      .getByRole('button', { name: 'Deactivate' })
      .click();
    await expect(row.getByText('Inactive', { exact: true })).toBeVisible();

    await loginViaUi(page, staff);
    await expect(page.getByRole('alert')).toContainText('deactivated');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

    await admin.context.close();
  });

  test('changing a role signs the person out', async ({ browser, page, request }) => {
    const staff = await createStaffViaApi(request, { role: 'cashier' });
    await loginViaUi(page, staff);
    await expect(page.getByRole('heading', { name: `Welcome, ${staff.name}` })).toBeVisible();

    const admin = await openStaffPage(browser);
    const row = await findStaffRow(admin.page, staff.email);
    const roleSelect = row.getByRole('combobox', { name: `Role for ${staff.email}` });
    await roleSelect.click();
    await admin.page.getByRole('option', { name: 'Manager' }).click();
    await expect(roleSelect).toHaveText('Manager');

    // The role change revoked their sessions, so a reload ends on the login page.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

    await loginViaUi(page, staff);
    await expect(page.getByRole('heading', { name: `Welcome, ${staff.name}` })).toBeVisible();
    // The new manager role shows management pages such as Reports.
    await expect(page.getByRole('link', { name: 'Reports', exact: true })).toBeVisible();

    await admin.context.close();
  });
});
