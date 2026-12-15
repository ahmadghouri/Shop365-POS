import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { apiAs, createStaffViaApi, loginViaUi, openTill } from './helpers.js';

/** Picks `option` in the select labelled `label`. */
async function choose(page, label, option) {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

/** Scans `barcode` into the product search (a USB scanner types the code, then Enter). */
async function scan(page, barcode) {
  const search = page.getByRole('combobox', { name: 'Search products' });
  await search.fill(barcode);
  await search.press('Enter');
}

test('a manager stocks a new product, moves it to the shop, sells it and voids the sale', async ({
  page,
  request,
}) => {
  // The whole shop flow in one test runs longer than the default timeout on a busy machine.
  test.slow();
  const id = randomUUID().slice(0, 8);
  const names = { product: `E2E Daal ${id}`, category: `E2E Pulses ${id}`, supplier: `E2E Mills ${id}` };
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const post = await apiAs(request, manager);
  await post('/api/categories', { name: names.category });
  await post('/api/suppliers', { name: names.supplier });
  await loginViaUi(page, manager);

  // A product at Rs 500/kg with a 500 g unit and a generated barcode.
  await page.getByRole('link', { name: 'Products' }).click();
  await page.getByRole('button', { name: 'Add product' }).click();
  const productDialog = page.getByRole('dialog', { name: 'Add product' });
  await productDialog.getByLabel('Name', { exact: true }).fill(names.product);
  await choose(page, 'Category', names.category);
  await productDialog.getByLabel('Sale price per kg').fill('500');
  await productDialog.getByRole('button', { name: '500 g' }).click();
  const unit = productDialog.getByRole('group', { name: 'Unit 1' });
  await expect(unit.getByLabel('Price')).toHaveAttribute('placeholder', 'Auto: Rs 250');
  await unit.getByRole('button', { name: 'Generate' }).click();
  await expect(unit.getByLabel('Barcode')).toHaveValue(/^2\d{12}$/);
  const barcode = await unit.getByLabel('Barcode').inputValue();
  await productDialog.getByRole('button', { name: 'Add product' }).click();
  await expect(page.getByText(`${names.product} was added.`)).toBeVisible();

  // Direct stock-in: four scans of the 500 g barcode make one 500 g pack line of 2 kg.
  await page.getByRole('link', { name: 'Purchase orders' }).click();
  await page.getByRole('link', { name: 'Direct stock-in' }).click();
  // The product search takes focus on load, which would close a supplier list opened before it.
  await expect(page.getByRole('combobox', { name: 'Search products' })).toBeFocused();
  await choose(page, 'Supplier', names.supplier);
  for (let count = 0; count < 4; count += 1) {
    await scan(page, barcode);
  }
  await expect(page.getByLabel(`Quantity of ${names.product} · 500 g`)).toHaveValue('2');
  await page.getByLabel(`Cost of ${names.product} · 500 g per kg`).fill('400');
  await page.getByRole('button', { name: 'Continue to receive' }).click();
  const receiveDialog = page.getByRole('dialog', { name: /^Receive PO-/ });
  await expect(receiveDialog.getByText('To warehouse')).toBeVisible();
  await receiveDialog.getByRole('button', { name: 'Receive Rs 800' }).click();
  await expect(page.getByText(/was received into stock/)).toBeVisible();

  // Move 1 kg to the shop.
  await page.getByRole('link', { name: 'Transfers' }).click();
  await page.getByRole('button', { name: 'New transfer' }).click();
  const transferDialog = page.getByRole('dialog', { name: 'New transfer' });
  await scan(page, barcode);
  await scan(page, barcode);
  await expect(transferDialog.getByLabel(`Quantity of ${names.product}`)).toHaveValue('1');
  await transferDialog.getByRole('button', { name: 'Move to shop' }).click();
  await expect(page.getByText(/^Transfer TRF-\d+ is done\.$/)).toBeVisible();

  // Sell one 500 g unit (scanned) and 300 g typed as a custom weight: Rs 250 + Rs 150.
  await openTill(page);
  await scan(page, barcode);
  await page.getByRole('combobox', { name: 'Search products' }).fill(names.product);
  await page.getByRole('option', { name: new RegExp(names.product) }).click();
  const quantityDialog = page.getByRole('dialog', { name: names.product });
  await quantityDialog.getByLabel('Custom quantity', { exact: true }).fill('0.3');
  await expect(quantityDialog.getByRole('status', { name: 'Custom quantity price' })).toHaveText(
    'Rs 150',
  );
  await quantityDialog.getByRole('button', { name: 'Add to cart' }).click();
  const checkout = page.getByRole('form', { name: 'Checkout' });
  await expect(checkout.locator('output')).toHaveText('Rs 400');
  await checkout.getByRole('button', { name: 'Exact' }).click();
  await checkout.getByRole('button', { name: /Complete sale/ }).click();
  const receipt = page.getByRole('dialog', { name: 'Sale complete' });
  await expect(receipt).toBeVisible();
  const invoiceCell = receipt.getByRole('definition').filter({ hasText: /^INV-\d+$/ });
  const invoiceNo = (await invoiceCell.textContent()).trim();
  await receipt.getByRole('button', { name: 'New sale' }).click();

  // Void the sale: its 800 g go back to the shop.
  await page.goto('/sales');
  await page.getByRole('link', { name: invoiceNo }).click();
  await page.getByRole('button', { name: 'Void sale' }).click();
  const voidDialog = page.getByRole('dialog', { name: `Void ${invoiceNo}?` });
  await voidDialog.getByLabel('Reason').fill('Customer changed their mind');
  await voidDialog.getByRole('button', { name: 'Void sale' }).click();
  await expect(page.getByText('Voided', { exact: true }).first()).toBeVisible();

  await page.goto(`/products?search=${encodeURIComponent(names.product)}`);
  const row = page.getByRole('row').filter({ hasText: names.product });
  // Stock shows in the largest unit, with the total after it. Cell 0 is the label checkbox.
  await expect(row.getByRole('cell').nth(4)).toHaveText('2 × 500 g (1 kg)');
  await expect(row.getByRole('cell').nth(5)).toHaveText('2 × 500 g (1 kg)');
});
