import { randomInt, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import {
  SUPER_ADMIN,
  apiClientAs,
  createStaffViaApi,
  loginViaUi,
  openTill,
  signOutViaUi,
} from './helpers.js';

// Data is set up through the API; each test drives the UI only for the feature it covers.

const uniqueId = () => randomUUID().slice(0, 8);

/** A new category and supplier with unique names. Returns their ids. */
async function createCategoryAndSupplier(api, id) {
  const { category } = await api.post('/api/categories', { name: `E2E Category ${id}` });
  const { supplier } = await api.post('/api/suppliers', { name: `E2E Supplier ${id}` });
  return { categoryId: category.id, supplierId: supplier.id, supplierName: supplier.name };
}

/** Creates a product. `salePrice` is in paisa per kg, per L or per piece. */
async function createProduct(api, fields) {
  const { product } = await api.post('/api/products', fields);
  return product;
}

/** Adds `quantity` base units at `location` as stock in, at `unitCost` paisa per price unit. */
async function stockIn(api, productId, location, quantity, unitCost) {
  await api.post('/api/inventory/adjustments', {
    clientRequestId: randomUUID(),
    productId,
    location,
    mode: 'delta',
    quantity,
    reason: 'stock_in',
    unitCost,
  });
}

/** `{ warehouse, shop }` quantities of a product in base units. */
async function stockOf(api, productId) {
  const { product } = await api.get(`/api/products/${productId}`);
  return { warehouse: product.stock.warehouse.quantity, shop: product.stock.shop.quantity };
}

async function supplierBalance(api, supplierId) {
  const { supplier } = await api.get(`/api/suppliers/${supplierId}`);
  return supplier.balance;
}

/** Creates a purchase order and marks it ordered. `items`: `[{ productId, quantity, unitCost }]`. */
async function createOrderedPurchaseOrder(api, supplierId, items) {
  const { purchaseOrder } = await api.post('/api/purchase-orders', { supplierId, items });
  await api.post(`/api/purchase-orders/${purchaseOrder.id}/order`);
  return purchaseOrder;
}

/** Picks the product called `name` in a product search inside `scope`. */
async function pickProduct(scope, name) {
  await scope.getByRole('combobox', { name: 'Search products' }).fill(name);
  await scope.getByRole('option', { name: new RegExp(name) }).click();
}

/** Scans `code` into the product search inside `scope` (a USB scanner types it, then Enter). */
async function scan(scope, code) {
  const search = scope.getByRole('combobox', { name: 'Search products' });
  await search.fill(code);
  await search.press('Enter');
}

/** EAN-13 with its check digit appended to the first 12 digits. */
function ean13(first12) {
  const sum = [...first12].reduce(
    (total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3),
    0,
  );
  return `${first12}${(10 - (sum % 10)) % 10}`;
}

test('price check at the till shows prices and leaves the cart empty', async ({
  page,
  request,
}) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  const { categoryId } = await createCategoryAndSupplier(api, id);
  const barcode = `PC${id}`;
  const name = `E2E Daal Mash ${id}`;
  const product = await createProduct(api, {
    name,
    categoryId,
    unitType: 'weight',
    salePrice: 48_000,
    units: [
      { label: '250 g', quantity: 250 },
      { label: '500 g', quantity: 500, barcode },
    ],
  });
  await stockIn(api, product.id, 'shop', 2000, 40_000);

  await loginViaUi(page, manager);
  await expect(page.getByRole('heading', { name: `Welcome, ${manager.name}` })).toBeVisible();
  await openTill(page);
  await expect(page.getByRole('combobox', { name: 'Search products' })).toBeVisible();
  await page.keyboard.press('F6');
  const dialog = page.getByRole('dialog', { name: 'Price check' });
  await expect(dialog).toBeVisible();

  // A scanned unit barcode shows the rate, every unit price and the shop stock.
  await scan(dialog, barcode);
  const price = dialog.getByRole('region', { name: 'Price' });
  await expect(price.getByText(name, { exact: true })).toBeVisible();
  await expect(price.getByText('Rs 480/kg', { exact: true })).toBeVisible();
  await expect(price.getByText('2 kg in shop', { exact: true })).toBeVisible();
  const units = price.getByRole('list', { name: 'Units' });
  await expect(units.getByRole('listitem')).toHaveText(['250 gRs 120', '500 gRs 240']);

  // A custom weight is priced from the rate.
  await price.getByLabel('Custom quantity', { exact: true }).fill('1.5');
  await expect(price.getByRole('status', { name: 'Custom quantity price' })).toHaveText('Rs 720');

  // Typing a name and picking it works the same way.
  await pickProduct(dialog, name);
  await expect(price.getByText('Rs 480/kg', { exact: true })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Cart (0)' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Cart' }).getByRole('listitem')).toHaveCount(0);
});

test('a manager lists items by scan and search, then updates all their prices at once', async ({
  page,
  request,
}) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  const { categoryId } = await createCategoryAndSupplier(api, id);
  const barcode = `PR${id}`;
  const ketchupName = `E2E Ketchup ${id}`;
  const daalName = `E2E Daal Mash ${id}`;
  const ketchup = await createProduct(api, {
    name: ketchupName,
    categoryId,
    unitType: 'piece',
    salePrice: 25_000,
    units: [{ label: 'Single', quantity: 1, barcode }],
  });
  const daal = await createProduct(api, {
    name: daalName,
    categoryId,
    unitType: 'weight',
    salePrice: 48_000,
    units: [{ label: '500 g', quantity: 500 }],
  });

  await loginViaUi(page, manager);
  await page.getByRole('link', { name: 'Price change' }).click();
  await expect(page.getByRole('heading', { name: 'Price change' })).toBeVisible();

  // A single item's barcode stands for the product's own price.
  await scan(page, barcode);
  await page.getByLabel(`New price of ${ketchupName} per piece`).fill('300');
  await pickProduct(page, daalName);
  await page.getByLabel(`New price of ${daalName} per kg`).fill('500');
  await expect(page.getByText('Also changes: 500 g Rs 240 → Rs 250')).toBeVisible();

  await page.getByRole('button', { name: 'Update 2 prices' }).click();
  await page
    .getByRole('alertdialog', { name: 'Update 2 prices?' })
    .getByRole('button', { name: 'Update prices' })
    .click();
  await expect(page.getByText(/^Updated 2 prices \(PCH-\d+\)\.$/)).toBeVisible();
  await expect(
    page.getByText('Scan a barcode or search a product to add it with all its units.'),
  ).toBeVisible();

  expect((await api.get(`/api/products/${ketchup.id}`)).product.salePrice).toBe(30_000);
  const { product } = await api.get(`/api/products/${daal.id}`);
  expect(product.salePrice).toBe(50_000);
  expect(product.units[0].price).toBe(25_000);
});

test('kaat on receive: stock gets the net quantity, the supplier is owed the full bill', async ({
  page,
  request,
}) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  const { categoryId, supplierId } = await createCategoryAndSupplier(api, id);
  const name = `E2E Chawal ${id}`;
  const product = await createProduct(api, {
    name,
    categoryId,
    unitType: 'weight',
    salePrice: 15_000,
  });
  // One 50 kg bag at Rs 100/kg: Rs 5,000.
  const order = await createOrderedPurchaseOrder(api, supplierId, [
    { productId: product.id, quantity: 50_000, unitCost: 10_000 },
  ]);

  await loginViaUi(page, manager);
  await expect(page.getByRole('heading', { name: `Welcome, ${manager.name}` })).toBeVisible();
  await page.goto(`/purchase-orders/${order.id}`);
  await page.getByRole('button', { name: 'Receive', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: `Receive ${order.poNumber}` });
  await dialog.getByLabel(`Kaat of ${name}`).fill('2');
  await expect(dialog.getByText('In stock: 48 kg')).toBeVisible();
  await dialog.getByRole('button', { name: 'Receive Rs 5,000' }).click();
  await expect(page.getByText(/was received into stock/)).toBeVisible();

  expect(await stockOf(api, product.id)).toEqual({ warehouse: 48_000, shop: 0 });
  expect(await supplierBalance(api, supplierId)).toBe(500_000);
  const { purchaseOrder } = await api.get(`/api/purchase-orders/${order.id}`);
  expect(purchaseOrder.items[0].kaatQuantity).toBe(2000);
});

test('the super_admin switches a manager’s Catalog permission off and on again', async ({
  browser,
  page,
  request,
}) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const managerApi = await apiClientAs(request, manager);
  const adminApi = await apiClientAs(request, SUPER_ADMIN);
  const { categoryId } = await createCategoryAndSupplier(adminApi, id);
  const newProduct = (suffix) => ({
    name: `E2E Permission ${id} ${suffix}`,
    categoryId,
    unitType: 'piece',
    salePrice: 5000,
  });

  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await loginViaUi(admin, SUPER_ADMIN);
  await expect(admin.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();

  /** Sets the manager's Catalog switch on the Staff page. */
  async function setCatalog(on) {
    await admin.goto('/staff');
    await admin.getByRole('searchbox', { name: 'Search staff' }).fill(manager.email);
    const row = admin.getByRole('row').filter({ hasText: manager.email });
    await expect(row).toHaveCount(1);
    await row.getByRole('button', { name: `Actions for ${manager.email}` }).click();
    await admin.getByRole('menuitem', { name: 'Permissions' }).click();
    const dialog = admin.getByRole('dialog', { name: `Permissions for ${manager.name}` });
    const catalog = dialog.getByRole('switch', { name: 'Catalog' });
    await expect(catalog).toBeChecked({ checked: !on });
    await catalog.click();
    await expect(catalog).toBeChecked({ checked: on });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(admin.getByText(`Permissions saved for ${manager.name}.`)).toBeVisible();
  }

  await loginViaUi(page, manager);
  await expect(page.getByRole('heading', { name: `Welcome, ${manager.name}` })).toBeVisible();
  await page.goto('/products');
  await expect(page.getByRole('button', { name: 'Add product' })).toBeVisible();

  await setCatalog(false);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Products', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add product' })).toHaveCount(0);
  const refused = await managerApi.send('POST', '/api/products', newProduct('off'));
  expect(refused.status()).toBe(403);

  await setCatalog(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Add product' })).toBeVisible();
  const allowed = await managerApi.send('POST', '/api/products', newProduct('on'));
  expect(allowed.status()).toBe(201);

  await adminContext.close();
});

test('a cashier given Voids and returns takes back an item from another staff member’s sale', async ({
  browser,
  page,
  request,
}) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  const { categoryId } = await createCategoryAndSupplier(api, id);
  const name = `E2E Ghee ${id}`;
  const product = await createProduct(api, {
    name,
    categoryId,
    unitType: 'piece',
    salePrice: 50_000,
  });
  await stockIn(api, product.id, 'shop', 5, 40_000);
  const { sale } = await api.post('/api/sales', {
    clientRequestId: randomUUID(),
    items: [{ productId: product.id, quantity: 2 }],
    cashReceived: 100_000,
    expectedTotal: 100_000,
  });
  const cashier = await createStaffViaApi(request, { role: 'cashier' });

  await loginViaUi(page, cashier);
  await expect(page.getByRole('heading', { name: `Welcome, ${cashier.name}` })).toBeVisible();
  await openTill(page);
  await expect(page.getByRole('button', { name: 'Return (Alt+T)' })).toHaveCount(0);

  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await loginViaUi(admin, SUPER_ADMIN);
  await expect(admin.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
  await admin.goto('/staff');
  await admin.getByRole('searchbox', { name: 'Search staff' }).fill(cashier.email);
  const row = admin.getByRole('row').filter({ hasText: cashier.email });
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: `Actions for ${cashier.email}` }).click();
  await admin.getByRole('menuitem', { name: 'Permissions' }).click();
  const dialog = admin.getByRole('dialog', { name: `Permissions for ${cashier.name}` });
  await expect(dialog.getByRole('switch', { name: 'Sell' })).toBeChecked();
  const refunds = dialog.getByRole('switch', { name: 'Voids and returns' });
  await expect(refunds).not.toBeChecked();
  await refunds.click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(admin.getByText(`Permissions saved for ${cashier.name}.`)).toBeVisible();
  await adminContext.close();

  await page.reload();
  await page.getByRole('button', { name: 'Return (Alt+T)' }).click();
  await scan(page.getByRole('dialog', { name: 'Return items' }), sale.invoiceNo);
  const saleReturn = page.getByRole('dialog', { name: `Return items from ${sale.invoiceNo}` });
  await saleReturn.getByLabel(`Quantity of ${name} returned`).fill('1');
  await saleReturn.getByLabel('Reason').fill('Wrong size');
  await saleReturn.getByRole('button', { name: 'Record return' }).click();
  await expect(page.getByText(`Return recorded for ${sale.invoiceNo}.`)).toBeVisible();
  expect((await stockOf(api, product.id)).shop).toBe(4);
});

test('a stock count corrects the stock to the counted quantity', async ({ page, request }) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  const { categoryId } = await createCategoryAndSupplier(api, id);
  const name = `E2E Biscuits ${id}`;
  const product = await createProduct(api, { name, categoryId, unitType: 'piece', salePrice: 5000 });
  await stockIn(api, product.id, 'warehouse', 10, 4000);

  await loginViaUi(page, manager);
  await expect(page.getByRole('heading', { name: `Welcome, ${manager.name}` })).toBeVisible();
  await page.goto('/inventory/counts');
  await page.getByRole('button', { name: 'New count' }).click();
  const dialog = page.getByRole('dialog', { name: 'New stock count' });
  await dialog.getByRole('combobox', { name: 'Location' }).click();
  await page.getByRole('option', { name: 'Warehouse', exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Category' }).click();
  await page.getByRole('option', { name: `E2E Category ${id}`, exact: true }).click();
  await dialog.getByRole('button', { name: 'Start count' }).click();
  await expect(page).toHaveURL(/\/inventory\/counts\/[a-f0-9]{24}$/);

  // Only the counted category is listed, with the stock when the count started.
  const rows = page.getByRole('row').filter({ hasText: name });
  await expect(rows).toHaveCount(1);
  await expect(rows.getByRole('cell').nth(1)).toHaveText('10 pcs');
  await page.getByLabel(`Counted ${name}`).fill('7');
  await expect(rows.getByRole('cell').nth(3)).toHaveText(/-3 pcs/);

  await page.getByRole('button', { name: 'Complete count' }).click();
  await page
    .getByRole('alertdialog', { name: 'Complete this count?' })
    .getByRole('button', { name: 'Complete count' })
    .click();
  await expect(page.getByText(/^Count CNT-\d+ is complete\./)).toBeVisible();

  expect(await stockOf(api, product.id)).toEqual({ warehouse: 7, shop: 0 });
});

test('converting a 50 kg bag into loose stock moves the stock', async ({ page, request }) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  const { categoryId } = await createCategoryAndSupplier(api, id);
  const bagName = `E2E Atta bag ${id}`;
  const looseName = `E2E Atta loose ${id}`;
  const bag = await createProduct(api, {
    name: bagName,
    categoryId,
    unitType: 'piece',
    salePrice: 600_000,
  });
  const loose = await createProduct(api, {
    name: looseName,
    categoryId,
    unitType: 'weight',
    salePrice: 13_000,
  });
  // Two bags at Rs 5,000 each.
  await stockIn(api, bag.id, 'warehouse', 2, 500_000);

  await loginViaUi(page, manager);
  await expect(page.getByRole('heading', { name: `Welcome, ${manager.name}` })).toBeVisible();
  await page.goto(`/products?search=${encodeURIComponent(bagName)}`);
  await page.getByRole('button', { name: `Actions for ${bagName}` }).click();
  await page.getByRole('menuitem', { name: 'Convert stock' }).click();
  const dialog = page.getByRole('dialog', { name: `Convert stock: ${bagName}` });
  await expect(dialog.getByLabel(`Quantity of ${bagName}`)).toHaveValue('1');
  await pickProduct(dialog, looseName);
  await dialog.getByLabel(`Quantity of ${looseName}`).fill('50');
  // Rs 5,000 of stock over 50 kg is Rs 100/kg.
  await expect(dialog.getByRole('definition').last()).toHaveText('Rs 100/kg');
  await dialog.getByRole('button', { name: 'Convert' }).click();
  await expect(page.getByText(/^Conversion CNV-\d+ is done\.$/)).toBeVisible();

  expect(await stockOf(api, bag.id)).toEqual({ warehouse: 1, shop: 0 });
  expect(await stockOf(api, loose.id)).toEqual({ warehouse: 50_000, shop: 0 });
});

test('chana daal sent for grinding comes back as besan with its kaat, cost and new price', async ({
  page,
  request,
}) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  const { categoryId } = await createCategoryAndSupplier(api, id);
  const daalName = `E2E Chana Daal ${id}`;
  const besanName = `E2E Besan ${id}`;
  const daal = await createProduct(api, {
    name: daalName,
    categoryId,
    unitType: 'weight',
    salePrice: 30_000,
  });
  const besan = await createProduct(api, {
    name: besanName,
    categoryId,
    unitType: 'weight',
    salePrice: 32_000,
  });
  // 20 kg at Rs 250/kg.
  await stockIn(api, daal.id, 'warehouse', 20_000, 25_000);

  await loginViaUi(page, manager);
  await expect(page.getByRole('heading', { name: `Welcome, ${manager.name}` })).toBeVisible();
  await page.getByRole('link', { name: 'Processing' }).click();
  await page.getByRole('button', { name: 'New processing' }).click();
  const sendDialog = page.getByRole('dialog', { name: 'New processing' });
  await sendDialog.getByLabel('Mill or processed by (optional)').fill('Chakki');
  // "Make into" comes first, the items to send after it.
  const searches = sendDialog.getByRole('combobox', { name: 'Search products' });
  await searches.first().fill(besanName);
  await sendDialog.getByRole('option', { name: new RegExp(besanName) }).click();
  await searches.last().fill(daalName);
  await sendDialog.getByRole('option', { name: new RegExp(daalName) }).click();
  await sendDialog.getByLabel(`Quantity of ${daalName}`).fill('10');
  await expect(sendDialog.getByText('Total 10 kg')).toBeVisible();
  await sendDialog.getByRole('button', { name: 'Send for processing' }).click();
  const sent = page.getByText(/^PRC-\d+ was sent for processing\.$/);
  await expect(sent).toBeVisible();
  const [number] = (await sent.textContent()).split(' ');
  expect(await stockOf(api, daal.id)).toEqual({ warehouse: 10_000, shop: 0 });

  await page.getByRole('button', { name: `Receive ${number}` }).click();
  const receiveDialog = page.getByRole('dialog', { name: `Receive ${number}` });
  // Typing the kaat fills what came back: 10 kg less 500 g.
  await receiveDialog.getByLabel('Kaat', { exact: true }).fill('0.5');
  await expect(receiveDialog.getByLabel('Received quantity')).toHaveValue('9.5');
  await expect(receiveDialog.getByText('500 g (5%) of the 10 kg sent')).toBeVisible();
  // Rs 2,500 of daal and a Rs 350 charge over 9.5 kg is Rs 300/kg.
  await receiveDialog.getByLabel('Processing charge (optional)').fill('350');
  await expect(receiveDialog.getByLabel('Cost preview')).toContainText('Rs 300/kg');
  await receiveDialog.getByLabel('New sale price (optional)').fill('360');
  await receiveDialog.getByRole('button', { name: 'Receive', exact: true }).click();
  await expect(page.getByText(`${number} was received into stock.`)).toBeVisible();

  expect(await stockOf(api, besan.id)).toEqual({ warehouse: 9_500, shop: 0 });
  const { product } = await api.get(`/api/products/${besan.id}`);
  expect(product.salePrice).toBe(36_000);
  expect(product.avgCost).toBe(30_000);
});

test('a masala recipe saved once fills the items for any quantity to make', async ({
  page,
  request,
}) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  const { categoryId } = await createCategoryAndSupplier(api, id);
  const weight = { categoryId, unitType: 'weight', salePrice: 100_000 };
  const dalchiniName = `E2E Dalchini ${id}`;
  const elaichiName = `E2E Elaichi ${id}`;
  const masalaName = `E2E Garam Masala ${id}`;
  const dalchini = await createProduct(api, { ...weight, name: dalchiniName });
  const elaichi = await createProduct(api, { ...weight, name: elaichiName });
  const masala = await createProduct(api, { ...weight, name: masalaName });
  await stockIn(api, dalchini.id, 'warehouse', 5_000, 50_000);
  await stockIn(api, elaichi.id, 'warehouse', 5_000, 50_000);

  await loginViaUi(page, manager);
  await expect(page.getByRole('heading', { name: `Welcome, ${manager.name}` })).toBeVisible();
  await page.getByRole('link', { name: 'Processing' }).click();

  /** Opens New processing with the masala chosen to make. */
  async function newMasala() {
    await page.getByRole('button', { name: 'New processing' }).click();
    const dialog = page.getByRole('dialog', { name: 'New processing' });
    await dialog.getByRole('combobox', { name: 'Search products' }).first().fill(masalaName);
    await dialog.getByRole('option', { name: new RegExp(masalaName) }).click();
    return dialog;
  }

  // First time: 2 kg made from 600 g dalchini and 400 g elaichi, saved as the recipe.
  let dialog = await newMasala();
  // No recipe yet, so choose the mix by hand; a saved recipe of several items opens as one.
  await dialog.getByRole('tab', { name: 'Mix of items' }).click();
  await dialog.getByLabel('Quantity to make').fill('2');
  for (const [name, quantity] of [
    [dalchiniName, '0.6'],
    [elaichiName, '0.4'],
  ]) {
    await dialog.getByRole('combobox', { name: 'Search products' }).last().fill(name);
    await dialog.getByRole('option', { name: new RegExp(name) }).click();
    await dialog.getByLabel(`Quantity of ${name}`).fill(quantity);
  }
  await dialog.getByLabel(`Save these items as the recipe for ${masalaName}`).check();
  await dialog.getByRole('button', { name: 'Send for processing' }).click();
  await expect(page.getByText(`The recipe of ${masalaName} is saved.`)).toBeVisible();
  const { product } = await api.get(`/api/products/${masala.id}`);
  expect(product.processingRecipe).toEqual([
    { productId: dalchini.id, quantity: 300 },
    { productId: elaichi.id, quantity: 200 },
  ]);

  // Next time: 2.5 kg fills 750 g dalchini and 500 g elaichi, and stays editable.
  dialog = await newMasala();
  await expect(dialog.getByLabel('Quantity to make')).toHaveValue('1');
  await dialog.getByLabel('Quantity to make').fill('2.5');
  await expect(dialog.getByLabel(`Quantity of ${dalchiniName}`)).toHaveValue('750');
  await expect(dialog.getByLabel(`Quantity of ${elaichiName}`)).toHaveValue('500');
  await dialog.getByLabel(`Quantity of ${elaichiName}`).fill('550');
  await dialog.getByRole('button', { name: 'Send for processing' }).click();
  // The dialog closes once the order is made; the first order's toast may still show.
  await expect(dialog).toBeHidden();

  expect(await stockOf(api, dalchini.id)).toEqual({ warehouse: 3_650, shop: 0 });
  expect(await stockOf(api, elaichi.id)).toEqual({ warehouse: 4_050, shop: 0 });
});

test('a supplier return takes the stock out and lowers the supplier balance', async ({
  page,
  request,
}) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  const { categoryId, supplierId, supplierName } = await createCategoryAndSupplier(api, id);
  const name = `E2E Cheeni ${id}`;
  const product = await createProduct(api, {
    name,
    categoryId,
    unitType: 'weight',
    salePrice: 18_000,
  });
  // 10 kg received at Rs 150/kg: the shop owes Rs 1,500.
  const order = await createOrderedPurchaseOrder(api, supplierId, [
    { productId: product.id, quantity: 10_000, unitCost: 15_000 },
  ]);
  await api.post(`/api/purchase-orders/${order.id}/receive`, {});
  expect(await supplierBalance(api, supplierId)).toBe(150_000);

  await loginViaUi(page, manager);
  await expect(page.getByRole('heading', { name: `Welcome, ${manager.name}` })).toBeVisible();
  await page.goto(`/suppliers/${supplierId}`);
  await page.getByRole('tab', { name: 'Returns' }).click();
  await page.getByRole('button', { name: 'Return items' }).click();
  const dialog = page.getByRole('dialog', { name: `Return items to ${supplierName}` });
  await expect(dialog.getByRole('combobox', { name: 'Return from' })).toHaveText('Warehouse');
  await pickProduct(dialog, name);
  // An empty cost uses the last cost from this supplier: 3 kg at Rs 150/kg is Rs 450.
  await dialog.getByLabel(`Quantity of ${name}`).fill('3');
  await dialog.getByLabel('Reason (optional)').fill('Wet bags');
  await dialog.getByRole('button', { name: 'Record return' }).click();
  await expect(page.getByText(/^Return RET-\d+ is recorded\.$/)).toBeVisible();
  await expect(page.getByText('Rs 1,050').first()).toBeVisible();

  expect(await stockOf(api, product.id)).toEqual({ warehouse: 7000, shop: 0 });
  expect(await supplierBalance(api, supplierId)).toBe(105_000);
});

test('a scale label scanned at the till adds its weight at the product rate', async ({
  page,
  request,
}) => {
  const id = uniqueId();
  const api = await apiClientAs(request, SUPER_ADMIN);
  const { categoryId } = await createCategoryAndSupplier(api, id);
  const name = `E2E Mutton ${id}`;
  // Rs 2,000/kg with 5 kg in the shop.
  const product = await createProduct(api, {
    name,
    categoryId,
    unitType: 'weight',
    salePrice: 200_000,
  });
  await stockIn(api, product.id, 'shop', 5000, 150_000);
  const scaleCode = randomInt(1, 100_000);

  // Turn scale barcodes on: prefix 27 and 5 code digits.
  await loginViaUi(page, SUPER_ADMIN);
  await expect(page.getByRole('heading', { name: /^Welcome,/ })).toBeVisible();
  await page.goto('/settings');
  await page.getByRole('checkbox', { name: 'Sell weighed items from scale labels' }).check();
  await page.getByLabel('Scale prefix').fill('27');
  await page.getByLabel('Scale code digits').fill('5');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();

  // Give the product its scale code.
  await page.goto(`/products?search=${encodeURIComponent(name)}`);
  await page.getByRole('button', { name: `Actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const productDialog = page.getByRole('dialog', { name: `Edit ${name}` });
  await productDialog.getByLabel('Scale code (optional)').fill(String(scaleCode));
  await productDialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(`${name} was saved.`)).toBeVisible();

  // The scale printed 1.235 kg: Rs 2,470.
  await openTill(page);
  await scan(page, ean13(`27${String(scaleCode).padStart(5, '0')}01235`));
  const line = page.getByRole('list', { name: 'Cart' }).getByRole('listitem', { name });
  await expect(line).toContainText('1.235 kg × Rs 2,000/kg');
  await expect(line).toContainText('Rs 2,470');
  await expect(page.getByRole('form', { name: 'Checkout' }).locator('output')).toHaveText('Rs 2,470');
});

test('a cashier takes a bill by JazzCash from the Other menu', async ({ page, request }) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  const { categoryId } = await createCategoryAndSupplier(api, id);
  const barcode = `JC${id}`;
  // Rs 250 a packet, sold by its barcode.
  const product = await createProduct(api, {
    name: `E2E Biscuits ${id}`,
    categoryId,
    unitType: 'piece',
    salePrice: 25_000,
    units: [{ label: 'Packet', quantity: 1, barcode }],
  });
  await stockIn(api, product.id, 'shop', 10, 20_000);
  const cashier = await createStaffViaApi(request, { role: 'cashier' });

  await loginViaUi(page, cashier);
  await expect(page.getByRole('heading', { name: `Welcome, ${cashier.name}` })).toBeVisible();
  await openTill(page);
  await scan(page, barcode);
  await scan(page, barcode);
  const checkout = page.getByRole('form', { name: 'Checkout' });
  await expect(checkout.locator('output')).toHaveText('Rs 500');

  await checkout.getByRole('button', { name: 'Other' }).click();
  await page.getByRole('menuitem', { name: 'JazzCash' }).click();
  await expect(checkout.getByText('Paid by JazzCash')).toBeVisible();
  await expect(checkout.getByLabel('Cash received (F4)')).toBeHidden();
  await checkout.getByLabel('Reference').fill(`TX-${id}`);
  await checkout.getByRole('button', { name: /Complete sale/ }).click();

  const receipt = page.getByRole('dialog', { name: 'Sale complete' });
  await expect(receipt.getByText(`JazzCash (Ref TX-${id})`)).toBeVisible();
  const invoiceCell = receipt.getByRole('definition').filter({ hasText: /^INV-\d+$/ });
  const invoiceNo = (await invoiceCell.textContent()).trim();
  const { sales } = await api.get(`/api/sales?search=${invoiceNo}&paymentMethod=jazzcash`);
  expect(sales.map((sale) => sale.invoiceNo)).toEqual([invoiceNo]);
  expect(await stockOf(api, product.id)).toEqual({ warehouse: 0, shop: 8 });
});

test('a manager takes items back at the till, without and with the receipt', async ({
  page,
  request,
}) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  const { categoryId } = await createCategoryAndSupplier(api, id);
  const barcode = `RT${id}`;
  const name = `E2E Ketchup ${id}`;
  const product = await createProduct(api, {
    name,
    categoryId,
    unitType: 'piece',
    salePrice: 12_000,
    units: [{ label: 'Bottle', quantity: 1, barcode }],
  });
  await stockIn(api, product.id, 'shop', 10, 9_000);
  const { sale } = await api.post('/api/sales', {
    clientRequestId: randomUUID(),
    items: [{ productId: product.id, quantity: 2 }],
    cashReceived: 24_000,
    expectedTotal: 24_000,
  });

  await loginViaUi(page, manager);
  await expect(page.getByRole('heading', { name: `Welcome, ${manager.name}` })).toBeVisible();
  await openTill(page);

  // No receipt: the scanned bottle is refunded at today's price and goes back on the shelf.
  await page.getByRole('button', { name: 'Return (Alt+T)' }).click();
  let dialog = page.getByRole('dialog', { name: 'Return items' });
  await scan(dialog, barcode);
  await expect(dialog.getByRole('status', { name: 'Refund in cash' })).toHaveText('Rs 120');
  await dialog.getByRole('button', { name: 'Refund Rs 120' }).click();
  await expect(page.getByText(/RFD-\d{6}: give Rs 120 back in cash/)).toBeVisible();
  await expect(dialog).toBeHidden();
  expect((await stockOf(api, product.id)).shop).toBe(9);

  // The receipt: scanning its number opens that sale's return.
  await page.keyboard.press('Alt+T');
  dialog = page.getByRole('dialog', { name: 'Return items' });
  await scan(dialog, sale.invoiceNo);
  const saleReturn = page.getByRole('dialog', { name: `Return items from ${sale.invoiceNo}` });
  await saleReturn.getByLabel(`Quantity of ${name} returned`).fill('1');
  await saleReturn.getByLabel('Reason').fill('Leaking');
  await saleReturn.getByRole('button', { name: 'Record return' }).click();
  await expect(page.getByText(`Return recorded for ${sale.invoiceNo}.`)).toBeVisible();
  expect((await stockOf(api, product.id)).shop).toBe(10);
});

test('a cashier sells offline on a temporary slip that syncs to an invoice', async ({
  page,
  context,
  request,
}) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  const { categoryId } = await createCategoryAndSupplier(api, id);
  const barcode = `OF${id}`;
  // Rs 300 a pack, sold by its barcode.
  const product = await createProduct(api, {
    name: `E2E Tea ${id}`,
    categoryId,
    unitType: 'piece',
    salePrice: 30_000,
    units: [{ label: 'Pack', quantity: 1, barcode }],
  });
  await stockIn(api, product.id, 'shop', 10, 25_000);
  const cashier = await createStaffViaApi(request, { role: 'cashier' });

  await loginViaUi(page, cashier);
  await expect(page.getByRole('heading', { name: `Welcome, ${cashier.name}` })).toBeVisible();
  await openTill(page);

  // The internet drops: the till keeps selling for cash on the catalog it already has.
  await context.setOffline(true);
  await expect(page.getByRole('banner').getByText(/^Offline/)).toBeVisible();
  await scan(page, barcode);
  await scan(page, barcode);
  const checkout = page.getByRole('form', { name: 'Checkout' });
  await expect(checkout.locator('output')).toHaveText('Rs 600');
  await expect(checkout.getByRole('button', { name: 'Other' })).toBeHidden();
  await checkout.getByRole('button', { name: /Complete sale/ }).click();

  const receipt = page.getByRole('dialog', { name: 'Sale complete' });
  await expect(
    receipt.getByText('Temporary slip. Your invoice number is given when the shop is back online.'),
  ).toBeVisible();
  const slipCell = receipt.getByRole('definition').filter({ hasText: /^OFF-[A-Z0-9]{4}-\d{6}$/ });
  const offlineNo = (await slipCell.textContent()).trim();
  await receipt.getByRole('button', { name: 'New sale' }).click();
  await expect(page.getByRole('button', { name: '1 to sync' })).toBeVisible();

  // Back online, the sale syncs by itself and becomes a normal invoice that keeps its slip number.
  await context.setOffline(false);
  await expect
    .poll(async () => (await api.get(`/api/sales?search=${offlineNo}`)).sales.length, {
      timeout: 15_000,
    })
    .toBe(1);
  const { sales } = await api.get(`/api/sales?search=${offlineNo}`);
  expect(sales[0]).toMatchObject({ offlineNo, total: 60_000, status: 'completed' });
  expect(sales[0].invoiceNo).toMatch(/^INV-\d{6}$/);
  await expect(page.getByRole('button', { name: /to sync$/ })).toBeHidden();
  expect(await stockOf(api, product.id)).toEqual({ warehouse: 0, shop: 8 });
});

test('a cashier closes two counting periods and a manager approves the cash handed over', async ({
  page,
  request,
}) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  const { categoryId } = await createCategoryAndSupplier(api, id);
  // Rs 350 a packet.
  const product = await createProduct(api, {
    name: `E2E Tea ${id}`,
    categoryId,
    unitType: 'piece',
    salePrice: 35_000,
  });
  await stockIn(api, product.id, 'shop', 10, 30_000);
  const cashier = await createStaffViaApi(request, { role: 'cashier' });
  const till = await apiClientAs(request, cashier);
  const sellTea = (quantity) =>
    till.post('/api/sales', {
      clientRequestId: randomUUID(),
      items: [{ productId: product.id, quantity }],
      cashReceived: 35_000 * quantity,
      expectedTotal: 35_000 * quantity,
    });
  const countsOfCashier = async () =>
    (await api.get('/api/cash-counts')).cashCounts.filter(
      (count) => count.cashier.name === cashier.name,
    );
  // Two packets in cash: the drawer should hold Rs 700.
  await sellTea(2);

  await loginViaUi(page, cashier);
  await expect(page.getByRole('heading', { name: `Welcome, ${cashier.name}` })).toBeVisible();
  await openTill(page);
  await page.getByRole('button', { name: 'Cash count' }).click();
  await expect(
    page.getByText('Not counted yet today. Your drawer should hold Rs 700.'),
  ).toBeVisible();
  await expect(
    page.getByText('This is your first count, so it covers all your sales so far.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Count cash' }).click();
  const dialog = page.getByRole('dialog', { name: 'Count cash' });
  await dialog.getByLabel('Rs 500', { exact: true }).fill('1');
  await dialog.getByLabel('Rs 100', { exact: true }).fill('1');
  await dialog.getByLabel('Coins (total)').fill('50');
  await expect(dialog.getByText('Short by Rs 50')).toBeVisible();
  // Rs 100 stays in the drawer as change for the next period.
  await dialog.getByLabel('Keep in drawer (float)').fill('100');
  await dialog.getByRole('button', { name: 'Save count' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByText('Short by Rs 50')).toBeVisible();
  await expect(
    page.getByText('Your last count is waiting for approval. Count again after it is reviewed.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Count cash' })).toBeDisabled();
  expect(await countsOfCashier()).toEqual([
    expect.objectContaining({
      counted: 65_000,
      expected: { openingFloat: 0, cashSales: 70_000, cashRefunds: 0, khataPayments: 0, total: 70_000 },
      difference: -5_000,
      shortage: 5_000,
      retained: 10_000,
      handedOver: 55_000,
      status: 'pending',
      postings: [],
    }),
  ]);
  // A sale made while the count waits belongs to the next period.
  await sellTea(1);

  // The owner sends cash sales to a new drawer account; nothing moves until the approval.
  const { account } = await api.post('/api/money-accounts', { name: `E2E Drawer ${id}`, type: 'cash' });
  const owner = await apiClientAs(request, SUPER_ADMIN);
  const { settings } = await owner.get('/api/settings');
  await owner.patch('/api/settings', {
    salesAccounts: { ...settings.salesAccounts, cash: account.id },
  });
  await page.keyboard.press('Escape');
  await signOutViaUi(page);
  await loginViaUi(page, manager);
  await expect(page.getByRole('heading', { name: `Welcome, ${manager.name}` })).toBeVisible();
  await page.goto('/cash-counts');
  const row = page.getByRole('row', { name: new RegExp(cashier.name) });
  await row.getByRole('button', { name: 'Approve' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Approve this cash count?' });
  await confirm.getByRole('button', { name: 'Approve' }).click();

  await expect(row.getByText(`Cash to ${account.name}`)).toBeVisible();
  const { accounts } = await api.get('/api/money-accounts');
  expect(accounts.find((item) => item.id === account.id)).toMatchObject({ balance: 55_000 });

  // The next period opens with the Rs 100 kept back plus the Rs 350 sold meanwhile.
  await signOutViaUi(page);
  await loginViaUi(page, cashier);
  await expect(page.getByRole('heading', { name: `Welcome, ${cashier.name}` })).toBeVisible();
  await openTill(page);
  await page.getByRole('button', { name: 'Cash count' }).click();
  await expect(page.getByText('Your drawer should now hold Rs 450.')).toBeVisible();
  await expect(page.getByText(/^Your next count covers everything since /)).toBeVisible();
  await page.getByRole('button', { name: 'Count cash' }).click();
  await dialog.getByLabel('Rs 100', { exact: true }).fill('4');
  await dialog.getByLabel('Coins (total)').fill('50');
  await expect(dialog.getByText('Matches')).toBeVisible();
  await dialog.getByRole('button', { name: 'Save count' }).click();

  await expect(dialog).toBeHidden();
  const [second, first] = await countsOfCashier();
  expect(first.status).toBe('approved');
  expect(second).toMatchObject({
    period: { since: first.createdAt },
    expected: { openingFloat: 10_000, cashSales: 35_000, cashRefunds: 0, khataPayments: 0, total: 45_000 },
    difference: 0,
    handedOver: 45_000,
    status: 'pending',
  });
});

test('low warehouse stock drafts a reorder that the manager marks as ordered', async ({
  page,
  request,
}) => {
  const id = uniqueId();
  const manager = await createStaffViaApi(request, { role: 'manager' });
  const api = await apiClientAs(request, manager);
  const { categoryId, supplierId, supplierName } = await createCategoryAndSupplier(api, id);
  const name = `E2E Ghee ${id}`;
  // Low at 5 or fewer in the warehouse.
  const product = await createProduct(api, {
    name,
    categoryId,
    unitType: 'piece',
    salePrice: 50_000,
    lowStockThreshold: { warehouse: 5 },
  });
  const toShop = (quantity) =>
    api.post('/api/inventory/transfers', {
      clientRequestId: randomUUID(),
      from: 'warehouse',
      to: 'shop',
      items: [{ productId: product.id, quantity }],
    });
  // 20 bought from the supplier at Rs 400; 10 moved to the shop and sold.
  const bought = await createOrderedPurchaseOrder(api, supplierId, [
    { productId: product.id, quantity: 20, unitCost: 40_000 },
  ]);
  await api.post(`/api/purchase-orders/${bought.id}/receive`, {});
  await toShop(10);
  const cashier = await createStaffViaApi(request, { role: 'cashier' });
  const till = await apiClientAs(request, cashier);
  await till.post('/api/sales', {
    clientRequestId: randomUUID(),
    items: [{ productId: product.id, quantity: 10 }],
    cashReceived: 500_000,
    expectedTotal: 500_000,
  });
  // 6 more to the shop leave 4 in the warehouse: low, so 10 sold + 20% = 12 are drafted.
  await toShop(6);

  await loginViaUi(page, manager);
  await expect(page.getByRole('heading', { name: `Welcome, ${manager.name}` })).toBeVisible();
  await page.goto('/purchase-orders/auto');
  const card = page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole('heading', { name: supplierName }) });
  await expect(card.getByRole('row', { name: new RegExp(name) })).toContainText('12 pcs');
  await card.getByRole('button', { name: 'Mark as ordered' }).click();
  await page
    .getByRole('alertdialog', { name: 'Mark as ordered?' })
    .getByRole('button', { name: 'Mark as ordered' })
    .click();

  await expect(card).toBeHidden();
  const { purchaseOrders } = await api.get(
    `/api/purchase-orders?status=ordered&supplierId=${supplierId}`,
  );
  expect(purchaseOrders).toEqual([
    expect.objectContaining({ source: 'auto', orderTotal: 12 * 40_000 }),
  ]);
});
