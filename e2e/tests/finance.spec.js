import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { apiClientAs, createStaffViaApi, loginViaUi } from './helpers.js';

// 1x1 PNG, decoded and re-encoded by the browser before upload.
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function chooseAccount(dialog, accountName) {
  await dialog.getByRole('combobox', { name: 'From account' }).click();
  await dialog.page().getByRole('option', { name: new RegExp(`^${accountName} \\(Bank`) }).click();
}

test('a manager pays a supplier from the bank with a slip photo, adds an expense and sees the overview', async ({
  page,
  request,
}) => {
  const id = randomUUID().slice(0, 8);
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  // Rs 10,000 in the bank; we owe the supplier Rs 500,000, so they top the "we owe" list.
  const { account } = await api.post('/api/money-accounts', {
    name: `E2E Bank ${id}`,
    type: 'bank',
    openingBalance: 1_000_000,
  });
  const { supplier } = await api.post('/api/suppliers', {
    name: `E2E Supplier ${id}`,
    openingBalance: 50_000_000,
  });

  await loginViaUi(page, manager);
  await expect(page.getByRole('heading', { name: `Welcome, ${manager.name}` })).toBeVisible();

  await page.goto(`/suppliers/${supplier.id}`);
  await page.getByRole('tab', { name: 'Payments' }).click();
  await page.getByRole('button', { name: 'Record payment' }).click();
  const payDialog = page.getByRole('dialog', { name: 'Record payment' });
  await payDialog.getByLabel('Amount').fill('1200');
  await chooseAccount(payDialog, account.name);
  await payDialog.getByLabel('Paid to (optional)').fill('HBL 0042-7900');
  await payDialog.getByLabel('Reference (optional)').fill(`TXN-${id}`);
  await payDialog.getByLabel('Photos (receipt, bank slip)').setInputFiles({
    name: 'slip.png',
    mimeType: 'image/png',
    buffer: PNG_1X1,
  });
  await expect(payDialog.getByRole('img', { name: 'Photo 1' })).toBeVisible();
  await payDialog.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByText('Payment of Rs 1,200 recorded.')).toBeVisible();

  const { payments } = await api.get(`/api/supplier-payments?supplierId=${supplier.id}`);
  expect(payments).toHaveLength(1);
  expect(payments[0]).toMatchObject({
    amount: 120_000,
    account: { id: account.id },
    method: 'bank',
    paidTo: 'HBL 0042-7900',
    reference: `TXN-${id}`,
  });
  expect(payments[0].attachments).toHaveLength(1);
  // The slip is stored on this server and served back to staff.
  const photo = await api.send('GET', `/api/attachments/${payments[0].attachments[0].id}`);
  expect(photo.ok()).toBe(true);
  expect(photo.headers()['content-type']).toMatch(/^image\//);

  await page.goto('/finance/expenses');
  await page.getByRole('button', { name: 'Add expense' }).click();
  const expenseDialog = page.getByRole('dialog', { name: 'Add expense' });
  await expenseDialog.getByRole('combobox', { name: 'Category' }).click();
  await page.getByRole('option', { name: 'Office' }).click();
  await expenseDialog.getByLabel('Paid to').fill('Office');
  await expenseDialog.getByLabel('Amount').fill('500');
  await chooseAccount(expenseDialog, account.name);
  await expenseDialog.getByRole('button', { name: 'Add expense' }).click();
  await expect(page.getByText(/^Expense EXP-\d+ was added\.$/)).toBeVisible();

  // Rs 10,000 - Rs 1,200 - Rs 500 is left in the bank; Rs 498,800 is still owed.
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Finance', level: 1 })).toBeVisible();
  await expect(
    page.getByRole('table', { name: 'Account balances' }).getByRole('row', { name: account.name }),
  ).toContainText('Rs 8,300');
  await expect(
    page.getByRole('table', { name: 'Unpaid to suppliers' }).getByRole('row', { name: supplier.name }),
  ).toContainText('Rs 498,800');
});
