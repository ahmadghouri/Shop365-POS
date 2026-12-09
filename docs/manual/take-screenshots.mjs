// Takes the user manual screenshots from a throwaway copy of the app with demo data.
//
// Usage (from the repository root):
//   node docs/manual/take-screenshots.mjs            starts its own servers (API 5491, web 5490)
//   node docs/manual/take-screenshots.mjs --reuse    uses servers already running on those ports
//   node docs/manual/take-screenshots.mjs --only=dashboard,settings   retakes some shots only
//     The till shots build on each other: retake till-cart,price-check,sale-complete together.
//     receipt-print and the offline shots (offline-slip, offline-till, offline-bills) use their own tills.
//     The cash count shots (cash-count-dialog, cash-count-card, cash-counts, finance-sales-takings)
//     run after every sale: the first count is approved, the closing count waits.
//     auto-orders runs last: its transfer drafts an automatic order, after every other shot.
//     The finance shots (finance-*) use the accounts, payments and expenses made in seed(); the
//     photos are paper slips drawn in the browser.
//
// Purchase taxes are typed on each order (there is no tax list in Settings): the demo orders carry
// their own taxes, and the Receive shot adds a freight row as on a final bill.
//
// The API runs on an in-memory MongoDB (backend/scripts/start-e2e.js), so no real data is touched.
// Images go to docs/manual/images/. Then run: node docs/manual/build-pdf.mjs
import { spawn, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const require = createRequire(import.meta.url);
const { chromium } = require(
  path.join(root, 'node_modules/.pnpm/playwright@1.65.0/node_modules/playwright'),
);

const WEB_PORT = 5490;
const API_PORT = 5491;
const WEB = `http://localhost:${WEB_PORT}`;
const API = `http://localhost:${API_PORT}`;
const IMAGES = path.join(here, 'images');
const args = process.argv.slice(2);
const reuse = args.includes('--reuse');
const only = args.find((arg) => arg.startsWith('--only='))?.slice(7).split(',');

const ADMIN = { email: 'admin@example.com', password: 'Admin12345' };
const MANAGER = { name: 'Usman Tariq', email: 'usman@madinastore.pk', password: 'Manager12345', role: 'manager' };
const CASHIER = { name: 'Ayesha Khan', email: 'ayesha@madinastore.pk', password: 'Cashier12345', role: 'cashier' };

const rs = (rupees) => Math.round(rupees * 100);
const today = (offsetDays = 0) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

/** EAN-13 with its check digit appended to the first 12 digits. */
function ean13(first12) {
  const sum = [...first12].reduce((total, d, i) => total + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return `${first12}${(10 - (sum % 10)) % 10}`;
}
let barcodeSeq = 1000;
const shopBarcode = () => ean13(`20000000${barcodeSeq++}`);

// ---------- servers ----------

const children = [];
function start(command, cwd, env) {
  const child = spawn(command, { cwd, env: { ...process.env, ...env }, shell: true, stdio: 'ignore' });
  children.push(child);
}
function stopAll() {
  for (const child of children) {
    try {
      if (process.platform === 'win32') {
        execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
      } else {
        process.kill(-child.pid);
      }
    } catch {
      // Already stopped.
    }
  }
}
async function waitFor(url, label) {
  for (let i = 0; i < 180; i += 1) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${label} did not start at ${url}`);
}
async function startServers() {
  if (!reuse) {
    start('node scripts/start-e2e.js', path.join(root, 'backend'), {
      PORT: String(API_PORT),
      CORS_ORIGINS: WEB,
      APP_URL: WEB,
    });
    start(`node node_modules/vite/bin/vite.js --port ${WEB_PORT} --strictPort`, path.join(root, 'frontend'), {
      VITE_API_PROXY_TARGET: API,
    });
  }
  await waitFor(`${API}/api/health/ready`, 'API');
  await waitFor(WEB, 'Web');
}

// ---------- API client ----------

async function login({ email, password }) {
  const response = await fetch(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`login ${email}: ${JSON.stringify(body)}`);
  const token = body.data.accessToken;
  const call = async (method, url, data, { allowFail = false } = {}) => {
    const res = await fetch(`${API}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok && !allowFail) throw new Error(`${method} ${url}: ${res.status} ${JSON.stringify(json)}`);
    return allowFail ? { ok: res.ok, ...json } : json.data;
  };
  return {
    get: (url) => call('GET', url),
    post: (url, data, opts) => call('POST', url, data ?? {}, opts),
    patch: (url, data) => call('PATCH', url, data),
    put: (url, data) => call('PUT', url, data),
    /** Uploads a PNG photo and returns its attachment id. */
    upload: async (png) => {
      const res = await fetch(`${API}/api/attachments`, {
        method: 'POST',
        headers: { 'Content-Type': 'image/png', Authorization: `Bearer ${token}` },
        body: png,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(`upload: ${res.status} ${JSON.stringify(json)}`);
      return json.data.attachment.id;
    },
  };
}

/** A photo of a paper slip (bank slip, bill, receipt) drawn in the browser, as PNG bytes. */
async function slipPhoto(browser, title, rows) {
  const page = await browser.newPage({ viewport: { width: 420, height: 200 } });
  const cells = rows.map(([label, value]) => `<tr><td>${label}</td><td style="text-align:right">${value}</td></tr>`).join('');
  await page.setContent(
    `<body style="margin:0;background:#cbbfa8;font-family:'Courier New',monospace">
      <div style="margin:22px;padding:16px 18px;background:#fffdf6;box-shadow:0 3px 8px #0005;transform:rotate(-2deg)">
        <div style="font-weight:bold;font-size:16px;border-bottom:1px dashed #555;padding-bottom:6px;margin-bottom:8px">${title}</div>
        <table style="font-size:13px;width:100%;border-spacing:0 3px">${cells}</table>
      </div>
    </body>`,
  );
  const png = await page.screenshot({ fullPage: true });
  await page.close();
  return png;
}

/** Sells `items` as `api`; the expected total is read from the server's price check. */
async function sell(api, items, extra = {}) {
  const nonCash = extra.paymentMethod && extra.paymentMethod !== 'cash';
  const body = { clientRequestId: randomUUID(), items, discount: 0, expectedTotal: 0, ...(nonCash ? {} : { cashReceived: 0 }), ...extra };
  const first = await api.post('/api/sales', body, { allowFail: true });
  if (first.ok) return first.data.sale;
  const total = first.error?.details?.total;
  if (total === undefined) throw new Error(`sale: ${JSON.stringify(first)}`);
  const cashDue = total - (body.creditAmount ?? 0);
  const cashReceived = extra.cashReceived ?? Math.ceil(cashDue / 50_000) * 50_000;
  const { sale } = await api.post('/api/sales', { ...body, expectedTotal: total, ...(nonCash ? {} : { cashReceived }) });
  return sale;
}

// ---------- demo data ----------

async function seed() {
  const admin = await login(ADMIN);
  await admin.patch('/api/profile', { name: 'Haji Abdul Rauf' });
  await admin.post('/api/admin/users', MANAGER);
  await admin.post('/api/admin/users', CASHIER);
  const { user: kamran } = await admin.post('/api/admin/users', { name: 'Kamran Shah', email: 'kamran@madinastore.pk', password: 'Manager12345', role: 'manager' });
  await admin.put(`/api/admin/users/${kamran.id}/permissions`, {
    permissions: {
      catalog: true, stock: true, transfers: true, suppliers: true, supplierPayments: false,
      purchaseOrders: true, receivePurchaseOrders: true, voidsAndReturns: true, sell: true,
      customers: true, reports: false, accounts: true,
    },
  });
  // A senior cashier with two switches on besides Sell, for the cashier permissions shot.
  const { user: faisal } = await admin.post('/api/admin/users', { name: 'Faisal Mehmood', email: 'faisal@madinastore.pk', password: 'Cashier12345', role: 'cashier' });
  await admin.put(`/api/admin/users/${faisal.id}/permissions`, {
    permissions: {
      catalog: false, stock: false, transfers: false, suppliers: false, supplierPayments: false,
      purchaseOrders: false, receivePurchaseOrders: false, voidsAndReturns: true, sell: true,
      customers: true, reports: false, accounts: false,
    },
  });

  await admin.patch('/api/settings', {
    shopName: 'Madina Super Store',
    phone: '0300-1234567',
    address: 'Shop 12, Main Bazaar, Lahore',
    currencyLabel: 'Rs',
    timezone: 'Asia/Karachi',
    receiptFooter: 'Thank you for shopping with us! Exchange within 3 days with receipt.',
    maxCashierDiscountPercent: 5,
    scaleBarcode: { enabled: true, prefix: '27', codeDigits: 5 },
  });

  const mgr = await login(MANAGER);
  // Where the shop keeps money, with what each held on the first day.
  const account = async (fields) => (await mgr.post('/api/money-accounts', fields)).account;
  const accounts = {
    cash: await account({ name: 'Cash in shop', type: 'cash', openingBalance: rs(60_000) }),
    bank: await account({
      name: 'Meezan Bank', type: 'bank', bankName: 'Meezan Bank', accountTitle: 'Madina Super Store',
      accountNumber: '0101-0102345678', openingBalance: rs(250_000),
    }),
    wallet: await account({
      name: 'JazzCash', type: 'wallet', bankName: 'JazzCash', accountTitle: 'Madina Super Store',
      accountNumber: '0300 1234567', openingBalance: rs(12_000),
    }),
  };
  // Settings > Sales money: approved cash counts send cash and JazzCash sales to these accounts.
  // Bank transfer and card stay unsent; the manager records what the bank settles.
  await admin.patch('/api/settings', {
    salesAccounts: { cash: accounts.cash.id, jazzcash: accounts.wallet.id, easypaisa: null, bank: null, card: null },
  });
  // Photos of slips and bills for the payments, money in and expenses.
  const slipBrowser = await chromium.launch();
  const photo = async (title, rows) => mgr.upload(await slipPhoto(slipBrowser, title, rows));
  const photos = {
    ibft: await photo('Meezan Bank - Funds transfer', [
      ['To', 'HBL 0042-79001234-03'], ['Title', 'Al-Rehman Traders'], ['Amount', 'Rs 50,000'], ['Ref', 'IBFT 552019'],
    ]),
    jazzcash: await photo('JazzCash - Money sent', [
      ['To', '0345 9988776'], ['Name', 'Hamza Distributors'], ['Amount', 'Rs 5,000'], ['TID', '7781234'],
    ]),
    lesco: await photo('LESCO - Electricity bill', [
      ['Ref no', '04 11215 1234567'], ['Month', 'Nov 2026'], ['Units', '412'], ['Paid', 'Rs 18,450'],
    ]),
    card: await photo('Meezan Bank - Card settlement', [
      ['Merchant', 'Madina Super Store'], ['Batch', '000318'], ['Amount', 'Rs 4,800'],
    ]),
  };
  await slipBrowser.close();

  const cat = {};
  for (const name of ['Daal & Chawal', 'Atta & Flour', 'Ghee & Oil', 'Tea & Beverages', 'Biscuits & Snacks', 'Meat & Poultry', 'Household']) {
    cat[name] = (await mgr.post('/api/categories', { name })).category.id;
  }

  const product = async (fields) => (await mgr.post('/api/products', fields)).product;
  const p = {};
  p.daalMash = await product({
    name: 'Daal Mash', sku: 'DM-01', categoryId: cat['Daal & Chawal'], unitType: 'weight', salePrice: rs(480),
    scaleCode: 102, lowStockThreshold: { warehouse: 10_000, shop: 3_000 },
    units: [
      { label: '250 g', quantity: 250, barcode: shopBarcode() },
      { label: '500 g', quantity: 500, barcode: shopBarcode() },
      { label: '1 kg', quantity: 1000, barcode: shopBarcode() },
    ],
  });
  p.daalChana = await product({
    name: 'Daal Chana', sku: 'DC-01', categoryId: cat['Daal & Chawal'], unitType: 'weight', salePrice: rs(320),
    lowStockThreshold: { warehouse: 10_000, shop: 3_000 },
    units: [
      { label: '500 g', quantity: 500, barcode: shopBarcode() },
      { label: '1 kg', quantity: 1000, barcode: shopBarcode() },
    ],
  });
  p.chawal = await product({
    name: 'Basmati Chawal Super Kernel', sku: 'CH-01', categoryId: cat['Daal & Chawal'], unitType: 'weight', salePrice: rs(420),
    lowStockThreshold: { warehouse: 25_000, shop: 5_000 },
    units: [
      { label: '1 kg', quantity: 1000, barcode: shopBarcode() },
      { label: '5 kg bag', quantity: 5000, barcode: shopBarcode(), priceOverride: rs(2050) },
    ],
  });
  p.atta = await product({
    name: 'Chakki Atta', sku: 'AT-01', categoryId: cat['Atta & Flour'], unitType: 'weight', salePrice: rs(120),
    lowStockThreshold: { warehouse: 50_000, shop: 10_000 },
    units: [
      { label: '5 kg', quantity: 5000, barcode: shopBarcode() },
      { label: '10 kg bag', quantity: 10_000, barcode: shopBarcode(), priceOverride: rs(1150) },
    ],
  });
  p.ghee = await product({
    name: 'Banaspati Ghee 1 kg pouch', sku: 'GH-01', categoryId: cat['Ghee & Oil'], unitType: 'piece', salePrice: rs(560),
    lowStockThreshold: { warehouse: 24, shop: 12 },
    units: [
      { label: 'Pouch', quantity: 1, barcode: '8961234500017' },
      { label: 'Carton of 12', quantity: 12, barcode: shopBarcode(), priceOverride: rs(6600) },
    ],
  });
  p.oil = await product({
    name: 'Cooking Oil', sku: 'OL-01', categoryId: cat['Ghee & Oil'], unitType: 'volume', salePrice: rs(550),
    lowStockThreshold: { warehouse: 10_000, shop: 3_000 },
    units: [
      { label: '1 L', quantity: 1000, barcode: shopBarcode() },
      { label: '5 L tin', quantity: 5000, barcode: shopBarcode(), priceOverride: rs(2650) },
    ],
  });
  p.chai = await product({
    name: 'Chai Patti (loose)', sku: 'TE-01', categoryId: cat['Tea & Beverages'], unitType: 'weight', salePrice: rs(1600),
    lowStockThreshold: { warehouse: 5_000, shop: 2_000 },
    units: [
      { label: '250 g', quantity: 250, barcode: shopBarcode() },
      { label: '500 g', quantity: 500, barcode: shopBarcode() },
    ],
  });
  p.biscuits = await product({
    name: 'Zeera Biscuits', sku: 'BS-01', categoryId: cat['Biscuits & Snacks'], unitType: 'piece', salePrice: rs(50),
    lowStockThreshold: { warehouse: 40, shop: 16 },
    units: [
      { label: 'Packet', quantity: 1, barcode: '8964000100015' },
      { label: 'Box of 8', quantity: 8, barcode: '8964000100022', priceOverride: rs(380) },
    ],
  });
  p.chicken = await product({
    name: 'Chicken (fresh)', sku: 'MT-01', categoryId: cat['Meat & Poultry'], unitType: 'weight', salePrice: rs(650),
    shopOnly: true, scaleCode: 101, lowStockThreshold: { shop: 5_000 },
    units: [
      { label: '500 g', quantity: 500 },
      { label: '1 kg', quantity: 1000 },
    ],
  });
  p.ketchup = await product({
    name: 'Tomato Ketchup 800 g', sku: 'SN-02', categoryId: cat['Biscuits & Snacks'], unitType: 'piece', salePrice: rs(390),
    units: [{ label: 'Bottle', quantity: 1, barcode: '8961000200019' }],
  });
  p.attaBag = await product({
    name: 'Chakki Atta 50 kg bag', sku: 'AT-50', categoryId: cat['Atta & Flour'], unitType: 'piece', salePrice: rs(5800),
    units: [{ label: 'Bag', quantity: 1 }],
  });
  await mgr.patch(`/api/products/${p.attaBag.id}`, { conversion: { toProductId: p.atta.id, quantity: 50_000 } });
  // A company offer pack: two company barcodes, one product and one stock. The Offer has its own lower price.
  p.surf = await product({
    name: 'Surf Excel', sku: 'HH-01', categoryId: cat.Household, unitType: 'piece', salePrice: rs(480),
    lowStockThreshold: { warehouse: 12, shop: 6 },
    units: [
      { label: 'Regular', quantity: 1, barcode: ean13('896110070001') },
      { label: 'Offer', quantity: 1, barcode: ean13('896110070002'), priceOverride: rs(470) },
    ],
  });
  const unit = (prod, label) => prod.units.find((u) => u.label === label).id;

  const { supplier: rehman } = await mgr.post('/api/suppliers', {
    name: 'Al-Rehman Traders', phone: '0321-7654321', address: 'Akbari Mandi, Lahore', openingBalance: rs(15_000),
    notes: 'Daal, chawal, atta, ghee. Delivery on Mondays.',
    bankAccounts: [
      { bankName: 'HBL', accountTitle: 'Al-Rehman Traders', accountNumber: '0042-79001234-03' },
      { bankName: 'JazzCash', accountTitle: 'Abdul Rehman', accountNumber: '0321 7654321' },
    ],
  });
  const { supplier: poultry } = await mgr.post('/api/suppliers', {
    name: 'Bismillah Poultry', phone: '0333-1122334', address: 'Chungi Amar Sidhu, Lahore',
  });
  const { supplier: biscuitCo } = await mgr.post('/api/suppliers', {
    name: 'Hamza Distributors', phone: '0345-9988776',
    bankAccounts: [{ bankName: 'JazzCash', accountTitle: 'Hamza Distributors', accountNumber: '0345 9988776' }],
  });

  // Opening stock for products bought before the POS started.
  const adjust = (productId, location, quantity, reason, extra = {}) =>
    mgr.post('/api/inventory/adjustments', { clientRequestId: randomUUID(), productId, location, mode: 'delta', quantity, reason, ...extra });
  await adjust(p.daalChana.id, 'warehouse', 20_000, 'opening_stock', { unitCost: rs(270) });
  await adjust(p.daalChana.id, 'shop', 6_000, 'opening_stock', { unitCost: rs(270) });
  await adjust(p.ketchup.id, 'shop', 12, 'opening_stock', { unitCost: rs(330) });
  await adjust(p.attaBag.id, 'warehouse', 4, 'opening_stock', { unitCost: rs(5200) });
  await adjust(p.chai.id, 'shop', 500, 'stock_in', { unitCost: rs(1300), expiryDate: today(-3) }).catch(() => {});

  // A received purchase order with GST and freight, kaat and a part payment.
  const gst = { name: 'GST', type: 'percent', value: 1800 };
  const freight = { name: 'Freight', type: 'fixed', value: rs(500) };
  const { purchaseOrder: po1 } = await mgr.post('/api/purchase-orders', {
    supplierId: rehman.id,
    expectedDate: today(),
    items: [
      { productId: p.daalMash.id, quantity: 25_000, unitCost: rs(360) },
      { productId: p.chawal.id, quantity: 50_000, unitCost: rs(300) },
      { productId: p.atta.id, quantity: 100_000, unitCost: rs(88) },
      { productId: p.ghee.id, quantity: 36, unitCost: rs(420) },
      { productId: p.oil.id, quantity: 20_000, unitCost: rs(400) },
      { productId: p.chai.id, quantity: 5_000, unitCost: rs(1100) },
    ],
    taxes: [gst, freight],
  });
  await mgr.post(`/api/purchase-orders/${po1.id}/order`);
  await mgr.post(`/api/purchase-orders/${po1.id}/receive`, {
    supplierInvoiceNo: 'ART-2291',
    paidAmount: rs(50_000),
    accountId: accounts.bank.id,
    paidTo: 'HBL, Al-Rehman Traders, 0042-79001234-03',
    reference: 'IBFT 552019',
    attachmentIds: [photos.ibft],
    items: po1.items.map((line) => ({
      lineId: line.id,
      quantity: line.quantity,
      unitCost: line.unitCost,
      kaatQuantity: line.productId === p.chawal.id || line.product?.id === p.chawal.id ? 2_000 : 0,
      ...(line.productId === p.chai.id || line.product?.id === p.chai.id ? { expiryDate: today(240) } : {}),
    })),
  });

  // Biscuits from another supplier, with an expiry date soon.
  const { purchaseOrder: po2 } = await mgr.post('/api/purchase-orders', {
    supplierId: biscuitCo.id,
    items: [
      { productId: p.biscuits.id, quantity: 160, unitCost: rs(40) },
      { productId: p.ketchup.id, quantity: 12, unitCost: rs(330) },
    ],
  });
  await mgr.post(`/api/purchase-orders/${po2.id}/order`);
  await mgr.post(`/api/purchase-orders/${po2.id}/receive`, {
    paidAmount: 0,
    items: po2.items.map((line) => ({ lineId: line.id, quantity: line.quantity, unitCost: line.unitCost, expiryDate: today(12) })),
  });

  // Direct stock-in of chicken (shop only, goes straight to the shop).
  const { purchaseOrder: chickenPo } = await mgr.post('/api/purchase-orders', {
    supplierId: poultry.id,
    items: [{ productId: p.chicken.id, quantity: 25_000, unitCost: rs(540) }],
  });
  await mgr.post(`/api/purchase-orders/${chickenPo.id}/order`);
  await mgr.post(`/api/purchase-orders/${chickenPo.id}/receive`, {
    paidAmount: rs(13_500),
    accountId: accounts.cash.id,
    paidTo: 'Handed to the driver',
    items: chickenPo.items.map((line) => ({ lineId: line.id, quantity: line.quantity, unitCost: line.unitCost })),
  });

  // An order waiting to be received (used for the Receive screenshot), and a draft. Both have pack lines.
  const { purchaseOrder: po3 } = await mgr.post('/api/purchase-orders', {
    supplierId: rehman.id,
    expectedDate: today(1),
    items: [
      { productId: p.chawal.id, quantity: 50_000, unitCost: rs(305) },
      { productId: p.atta.id, unitId: unit(p.atta, '10 kg bag'), quantity: 50_000, unitCost: rs(89) },
      { productId: p.daalMash.id, quantity: 10_000, unitCost: rs(365) },
    ],
    taxes: [gst],
  });
  await mgr.post(`/api/purchase-orders/${po3.id}/order`);
  await mgr.post('/api/purchase-orders', {
    supplierId: rehman.id,
    items: [
      { productId: p.ghee.id, unitId: unit(p.ghee, 'Carton of 12'), quantity: 24, unitCost: rs(425) },
      { productId: p.oil.id, unitId: unit(p.oil, '1 L'), quantity: 6_000, unitCost: rs(410) },
      { productId: p.oil.id, unitId: unit(p.oil, '5 L tin'), quantity: 10_000, unitCost: rs(400) },
    ],
    taxes: [gst, { name: 'Freight', type: 'fixed', value: rs(300) }],
  });

  // Surf Excel bought per pack (Regular and Offer lines), so Packs can count each pack.
  const { purchaseOrder: surfPo } = await mgr.post('/api/purchase-orders', {
    supplierId: biscuitCo.id,
    items: [
      { productId: p.surf.id, unitId: unit(p.surf, 'Regular'), quantity: 48, unitCost: rs(360) },
      { productId: p.surf.id, unitId: unit(p.surf, 'Offer'), quantity: 24, unitCost: rs(360) },
    ],
    taxes: [gst],
  });
  await mgr.post(`/api/purchase-orders/${surfPo.id}/order`);
  await mgr.post(`/api/purchase-orders/${surfPo.id}/receive`, {
    supplierInvoiceNo: 'HD-5521',
    paidAmount: 0,
    items: surfPo.items.map((line) => ({ lineId: line.id, quantity: line.quantity, unitCost: line.unitCost })),
  });
  // The company raised the price, so the product report has a price change.
  p.surf = (await mgr.patch(`/api/products/${p.surf.id}`, { salePrice: rs(500) })).product;

  // Move stock to the shop.
  await mgr.post('/api/inventory/transfers', {
    clientRequestId: randomUUID(),
    from: 'warehouse',
    to: 'shop',
    note: 'Morning shelf filling',
    items: [
      { productId: p.daalMash.id, quantity: 8_000 },
      { productId: p.chawal.id, quantity: 20_000 },
      { productId: p.atta.id, quantity: 40_000 },
      { productId: p.ghee.id, quantity: 14 },
      { productId: p.oil.id, quantity: 8_000 },
      { productId: p.chai.id, quantity: 2_000 },
      { productId: p.biscuits.id, quantity: 96 },
      { productId: p.surf.id, quantity: 30 },
    ],
  });

  // Open one atta bag into loose atta.
  await mgr.post('/api/inventory/conversions', {
    clientRequestId: randomUUID(),
    location: 'warehouse',
    from: { productId: p.attaBag.id, quantity: 1 },
    to: { productId: p.atta.id, quantity: 50_000 },
    note: 'Opened one bag for loose atta',
  });

  // Damaged biscuits go back to the supplier.
  await mgr.post(`/api/suppliers/${biscuitCo.id}/returns`, {
    clientRequestId: randomUUID(),
    location: 'warehouse',
    reason: 'Two packets crushed in delivery',
    items: [{ productId: p.biscuits.id, quantity: 2 }],
  }).catch((error) => console.warn('supplier return skipped:', error.message));
  await mgr.post(`/api/suppliers/${rehman.id}/payments`, {
    clientRequestId: randomUUID(), amount: rs(20_000), accountId: accounts.cash.id,
    paidTo: 'Handed to Rashid (their salesman)', note: 'Cash, paid to the driver',
  });
  await mgr.post(`/api/suppliers/${biscuitCo.id}/payments`, {
    clientRequestId: randomUUID(), amount: rs(5_000), accountId: accounts.wallet.id,
    paidTo: 'JazzCash, Hamza Distributors, 0345 9988776', reference: 'TID 7781234',
    purchaseOrderId: po2.id, attachmentIds: [photos.jazzcash],
  });
  // One kg of chicken goes back after the bill was paid in full, and next week's chicken is paid
  // ahead, so this supplier holds an advance.
  await mgr.post(`/api/suppliers/${poultry.id}/returns`, {
    clientRequestId: randomUUID(),
    location: 'shop',
    reason: 'Not fresh, sent back',
    items: [{ productId: p.chicken.id, quantity: 1_000 }],
  });
  await mgr.post(`/api/suppliers/${poultry.id}/payments`, {
    clientRequestId: randomUUID(), amount: rs(10_000), accountId: accounts.cash.id,
    paidTo: 'Handed to their driver', note: "Advance for next week's chicken",
  });

  // Customers.
  const { customer: bilal } = await mgr.post('/api/customers', {
    name: 'Bilal Ahmed', phone: '0321-4567890', address: 'House 45, Street 7, Garden Town', creditLimit: rs(10_000),
  });
  await mgr.post('/api/customers', { name: 'Nasreen Bibi', phone: '0300-9876543', creditLimit: rs(5_000) });
  await mgr.post('/api/customers', { name: 'Imran Butt', phone: '0322-1112223' });

  // Sales by the manager.
  const s1 = await sell(mgr, [
    { productId: p.daalMash.id, unitId: unit(p.daalMash, '1 kg'), count: 1 },
    { productId: p.atta.id, unitId: unit(p.atta, '10 kg bag'), count: 1 },
    { productId: p.ghee.id, unitId: unit(p.ghee, 'Pouch'), count: 2 },
  ]);
  await sell(mgr, [
    { productId: p.chicken.id, quantity: 1_500 },
    { productId: p.biscuits.id, unitId: unit(p.biscuits, 'Box of 8'), count: 1 },
  ]);
  await sell(mgr, [
    { productId: p.chawal.id, unitId: unit(p.chawal, '5 kg bag'), count: 1 },
    { productId: p.chai.id, unitId: unit(p.chai, '250 g'), count: 1 },
    { productId: p.oil.id, unitId: unit(p.oil, '1 L'), count: 2 },
  ], { customerId: bilal.id, creditAmount: rs(2_500) });
  const toVoid = await sell(mgr, [{ productId: p.biscuits.id, unitId: unit(p.biscuits, 'Packet'), count: 3 }]);
  await mgr.post(`/api/sales/${toVoid.id}/void`, { reason: 'Customer changed mind before paying' });
  await mgr.post(`/api/sales/${s1.id}/returns`, {
    reason: 'One ghee pouch was leaking',
    items: [{ lineId: s1.items.find((line) => line.productId === p.ghee.id || line.product?.id === p.ghee.id)?.id ?? s1.items[2].id, quantity: 1, restock: false }],
  }).catch((error) => console.warn('return skipped:', error.message));
  await mgr.post(`/api/customers/${bilal.id}/payments`, { clientRequestId: randomUUID(), amount: rs(1_000), note: 'Part payment' });

  // A few sales by the cashier.
  const cashier = await login(CASHIER);
  await sell(cashier, [
    { productId: p.daalChana.id, unitId: unit(p.daalChana, '1 kg'), count: 2 },
    { productId: p.biscuits.id, unitId: unit(p.biscuits, 'Packet'), count: 4 },
  ]);
  await sell(cashier, [
    { productId: p.atta.id, unitId: unit(p.atta, '5 kg'), count: 1 },
    { productId: p.chicken.id, quantity: 1_000 },
  ]);
  await sell(cashier, [{ productId: p.chawal.id, unitId: unit(p.chawal, '1 kg'), count: 3 }]);
  // Surf Excel sold as Regular and Offer packs, and one Offer pack brought back to the shelf.
  const surfSale = await sell(cashier, [
    { productId: p.surf.id, unitId: unit(p.surf, 'Offer'), count: 2 },
    { productId: p.surf.id, unitId: unit(p.surf, 'Regular'), count: 1 },
  ]);
  await sell(cashier, [
    { productId: p.surf.id, unitId: unit(p.surf, 'Offer'), count: 1 },
    { productId: p.daalChana.id, unitId: unit(p.daalChana, '500 g'), count: 1 },
  ]);
  await sell(mgr, [{ productId: p.surf.id, unitId: unit(p.surf, 'Regular'), count: 2 }]);
  await mgr.post(`/api/sales/${surfSale.id}/returns`, {
    reason: 'Customer bought one too many',
    items: [{ lineId: surfSale.items.find((line) => line.unitLabel === 'Offer').id, quantity: 1, restock: true }],
  });
  // Non-cash bills, for the payment columns, Payments today and the Payments report.
  await sell(cashier, [{ productId: p.ghee.id, unitId: unit(p.ghee, 'Pouch'), count: 2 }], { paymentMethod: 'jazzcash', paymentReference: '4471902385' });
  await sell(cashier, [{ productId: p.oil.id, unitId: unit(p.oil, '5 L tin'), count: 1 }], { paymentMethod: 'easypaisa' });
  await sell(mgr, [{ productId: p.chai.id, unitId: unit(p.chai, '500 g'), count: 1 }], { paymentMethod: 'card', paymentReference: 'AUTH 22817' });

  // The owner adds cash for change, the manager banks most of the cash and records the card money
  // the bank settled (card sales are not sent to an account in Settings).
  await mgr.post(`/api/money-accounts/${accounts.cash.id}/money-in`, {
    clientRequestId: randomUUID(), amount: rs(35_000), note: "Owner's money for change",
  });
  await mgr.post('/api/money-accounts/transfers', {
    clientRequestId: randomUUID(), fromAccountId: accounts.cash.id, toAccountId: accounts.bank.id,
    amount: rs(30_000), note: 'Deposited at the Main Bazaar branch',
  });
  await mgr.post(`/api/money-accounts/${accounts.bank.id}/money-in`, {
    clientRequestId: randomUUID(), amount: rs(4_800), note: 'Card sales settled by the bank',
    attachmentIds: [photos.card],
  });

  // Expenses: a bill from the bank, cash for small things, products given from the shop shelf.
  const expense = async (fields) =>
    (await mgr.post('/api/expenses', { clientRequestId: randomUUID(), ...fields })).expense;
  await expense({
    category: 'Electricity and bills', paidTo: 'LESCO', amount: rs(18_450), accountId: accounts.bank.id,
    reference: '04 11215 1234567', note: 'November electricity bill', attachmentIds: [photos.lesco],
  });
  await expense({
    category: 'Staff', paidTo: 'Staff room', amount: rs(300), accountId: accounts.cash.id,
    note: 'Milk for the staff tea', items: [{ productId: p.chai.id, location: 'shop', quantity: 250 }],
  });
  await expense({ category: 'Transport', paidTo: 'Rickshaw to Akbari Mandi', amount: rs(800), accountId: accounts.cash.id });
  await expense({
    category: 'Office', paidTo: 'Office', note: 'For cleaning the shop floor',
    items: [{ productId: p.surf.id, location: 'shop', quantity: 1 }],
  });
  const twice = await expense({ category: 'Transport', paidTo: 'Rickshaw to Akbari Mandi', amount: rs(800), accountId: accounts.cash.id });
  await admin.post(`/api/expenses/${twice.id}/void`, { reason: 'Entered twice' });

  // A stock count in progress (shop, Daal & Chawal).
  const { count } = await mgr.post('/api/inventory/counts', {
    clientRequestId: randomUUID(), location: 'shop', categoryId: cat['Daal & Chawal'], note: 'Weekly count',
  });
  await mgr.patch(`/api/inventory/counts/${count.id}/lines`, {
    items: [
      { productId: p.daalMash.id, countedQuantity: 6_800 },
      { productId: p.daalChana.id, countedQuantity: 4_000 },
    ],
  });

  return { p, cat, suppliers: { rehman, poultry, biscuitCo }, bilal, po3, count, accounts };
}


// ---------- screenshots ----------

const failures = [];
const taken = [];

async function newPage(browser, account) {
  const context = await browser.newContext({
    baseURL: WEB,
    viewport: { width: 1360, height: 860 },
    deviceScaleFactor: 1.25,
    colorScheme: 'light',
    timezoneId: 'Asia/Karachi',
  });
  await context.addInitScript(() => {
    localStorage.setItem('theme', 'light');
    // Printing is checked by screenshot only; the real dialog would block the browser.
    window.print = () => {};
  });
  const page = await context.newPage();
  if (account) {
    await page.goto('/login');
    await page.getByLabel('Email').fill(account.email);
    await page.getByLabel('Password', { exact: true }).fill(account.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  }
  return page;
}

/** Waits for loaders to finish and animations to settle. */
async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page
    .waitForFunction(() => !document.querySelector('[aria-label^="Loading"], [data-slot="skeleton"]'), null, { timeout: 8000 })
    .catch(() => {});
  await page.waitForTimeout(1500);
}

/** Runs `fn` and saves `target` (the page or a locator returned by `fn`) as images/<name>.png. */
async function shot(name, page, fn, { fullPage = false } = {}) {
  if (only && !only.includes(name)) return;
  try {
    const result = await fn();
    // page.goto returns a response, so only a locator (or the page) is a screenshot target.
    const target = typeof result?.screenshot === 'function' ? result : page;
    await settle(page);
    const file = path.join(IMAGES, `${name}.png`);
    if (target === page && !fullPage) {
      // Cut the empty space under short pages.
      const { width, height } = page.viewportSize();
      const bottom = await page.evaluate(() => {
        const main = document.querySelector('main');
        if (!main) return Infinity;
        return Math.max(...[...main.querySelectorAll('*')].map((element) => element.getBoundingClientRect().bottom));
      });
      await page.screenshot({ path: file, clip: { x: 0, y: 0, width, height: Math.min(height, Math.max(420, bottom + 28)) } });
    } else if (target === page) await page.screenshot({ path: file, fullPage });
    else await target.screenshot({ path: file });
    taken.push(name);
    console.log(`  saved ${name}.png`);
  } catch (error) {
    failures.push(`${name}: ${error.message.split('\n')[0]}`);
    console.warn(`  FAILED ${name}: ${error.message.split('\n')[0]}`);
    await page.keyboard.press('Escape').catch(() => {});
  }
}

const dialog = (page, name) => (name ? page.getByRole('dialog', { name }) : page.getByRole('dialog').last());

async function openRowMenu(page, label, item) {
  await page.getByRole('button', { name: label }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

/** Prints through the app (window.print is a no-op) and captures the print layout. */
async function printPreview(page, click) {
  await click();
  await page.waitForTimeout(300);
  // A narrow window, about the width of the paper roll, so the picture is not mostly margin.
  await page.setViewportSize({ width: 360, height: 860 });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(300);
  return page.locator('.print-area > div').last();
}

async function takeScreenshots(data) {
  mkdirSync(IMAGES, { recursive: true });
  const browser = await chromium.launch();
  const { p, suppliers, bilal, po3, count, accounts } = data;
  const mgrApi = await login(MANAGER);
  const { purchaseOrders } = await mgrApi.get('/api/purchase-orders?limit=50');
  const received = purchaseOrders.find((order) => order.status === 'received' && order.supplier.id === suppliers.rehman.id);
  const draft = purchaseOrders.find((order) => order.status === 'draft');
  const { sales } = await mgrApi.get('/api/sales?limit=50');
  const returnedSale = sales.find((sale) => sale.returns?.length || sale.status === 'partially_returned') ?? sales.at(-1);

  console.log('Owner (super admin) screens');
  {
    const page = await newPage(browser);
    await shot('login', page, async () => {
      await page.goto('/login');
      await page.getByLabel('Email').fill('owner@madinastore.pk');
    });
    await page.context().close();
  }
  {
    const page = await newPage(browser, ADMIN);
    await shot('dashboard', page, () => page.goto('/'));
    await shot('staff', page, () => page.goto('/staff'));
    // Tall enough for all 12 switches and the buttons.
    await page.setViewportSize({ width: 1360, height: 1150 });
    await shot('staff-permissions', page, async () => {
      await page.goto('/staff');
      await settle(page);
      await openRowMenu(page, 'Actions for kamran@madinastore.pk', 'Permissions');
      return dialog(page);
    });
    await page.keyboard.press('Escape');
    await shot('staff-permissions-cashier', page, async () => {
      await page.goto('/staff');
      await settle(page);
      await openRowMenu(page, 'Actions for faisal@madinastore.pk', 'Permissions');
      return dialog(page);
    });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1360, height: 860 });
    await shot('staff-add', page, async () => {
      await page.goto('/staff');
      await page.getByRole('button', { name: 'Add staff' }).click();
      const d = dialog(page, 'Add staff');
      await d.getByLabel('Name').fill('Sana Iqbal');
      await d.getByLabel('Email').fill('sana@madinastore.pk');
      return d;
    });
    await page.keyboard.press('Escape');
    await shot('settings', page, () => page.goto('/settings'), { fullPage: true });
    await shot('audit-log', page, () => page.goto('/audit-log'));
    await page.context().close();
  }

  console.log('Manager screens');
  {
    const page = await newPage(browser, MANAGER);
    await shot('products', page, () => page.goto('/products'));
    await shot('product-form', page, async () => {
      await page.goto('/products');
      await settle(page);
      await page.setViewportSize({ width: 1360, height: 1500 });
      await openRowMenu(page, 'Actions for Daal Mash', 'Edit');
      await page.evaluate(() => document.activeElement?.blur());
      return dialog(page);
    });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1360, height: 860 });
    await shot('barcode-labels', page, async () => {
      await page.goto('/products');
      await settle(page);
      await openRowMenu(page, 'Actions for Zeera Biscuits', 'Print labels');
      const d = dialog(page);
      await d.getByLabel('Copies of Packet').fill('3');
      await d.getByLabel('Copies of Box of 8').fill('1');
      return d;
    });
    await shot('labels-print', page, () =>
      printPreview(page, () => dialog(page).getByRole('button', { name: /^Print \d+ labels?/ }).click()),
    );
    await page.emulateMedia({ media: 'screen' });
    await page.setViewportSize({ width: 1360, height: 860 });
    await page.keyboard.press('Escape');
    await shot('adjust-stock', page, async () => {
      await page.goto('/products');
      await settle(page);
      await openRowMenu(page, 'Actions for Daal Chana', 'Adjust stock');
      return dialog(page);
    });
    await page.keyboard.press('Escape');
    await shot('convert-stock', page, async () => {
      await page.goto('/products');
      await settle(page);
      await openRowMenu(page, 'Actions for Chakki Atta 50 kg bag', 'Convert stock');
      return dialog(page);
    });
    await page.keyboard.press('Escape');
    await shot('packs', page, async () => {
      await page.goto('/products');
      await settle(page);
      await openRowMenu(page, 'Actions for Surf Excel', 'Packs');
      return dialog(page, 'Packs: Surf Excel');
    });
    await page.keyboard.press('Escape');
    // Filtered to the shop and a little wider, so the cost, value and sales columns fit next to the stock.
    await shot('stock-overview', page, async () => {
      await page.setViewportSize({ width: 1600, height: 860 });
      await page.goto('/inventory/stock?location=shop');
    }, { fullPage: true });
    await page.setViewportSize({ width: 1360, height: 860 });
    // The top of the report: the stock and value cards, and the sales and purchases of this month.
    await shot('product-report', page, async () => {
      await page.setViewportSize({ width: 1360, height: 1000 });
      await page.goto(`/inventory/stock/${p.surf.id}`);
    });
    await page.setViewportSize({ width: 1360, height: 860 });
    await shot('categories', page, () => page.goto('/categories'));
    await shot('purchase-orders', page, () => page.goto('/purchase-orders'));
    await shot('po-form', page, () => page.goto(`/purchase-orders/${draft.id}/edit`), { fullPage: true });
    await shot('po-receive', page, async () => {
      await page.goto(`/purchase-orders/${po3.id}`);
      await settle(page);
      await page.getByRole('button', { name: 'Receive', exact: true }).click();
      const d = dialog(page);
      await d.getByLabel('Kaat of Basmati Chawal Super Kernel').fill('2');
      // The final bill adds freight to the GST that was on the order.
      await d.getByRole('button', { name: 'Add tax' }).click();
      await d.getByLabel('Tax 2 name').fill('Freight');
      await d.getByRole('combobox', { name: 'Tax 2 type' }).click();
      await page.getByRole('option', { name: 'Fixed amount' }).click();
      await d.getByLabel('Tax 2 value').fill('500');
      await d.getByLabel('Supplier invoice number (optional)').fill('ART-2307');
      return d;
    });
    await page.keyboard.press('Escape');
    await shot('po-detail', page, () => page.goto(`/purchase-orders/${received.id}`), { fullPage: true });
    await shot('suppliers', page, () => page.goto('/suppliers'));
    await shot('supplier-detail', page, () => page.goto(`/suppliers/${suppliers.rehman.id}`), { fullPage: true });
    await shot('supplier-return', page, async () => {
      await page.goto(`/suppliers/${suppliers.biscuitCo.id}`);
      await settle(page);
      await page.getByRole('tab', { name: 'Returns' }).click();
    });
    await shot('transfers', page, () => page.goto('/inventory/transfers'));
    await shot('transfer-new', page, async () => {
      await page.goto('/inventory/transfers');
      await settle(page);
      await page.getByRole('button', { name: 'New transfer' }).click();
      const d = dialog(page);
      const search = d.getByRole('combobox', { name: 'Search products' });
      await search.fill('Daal Mash');
      await d.getByRole('option', { name: /Daal Mash/ }).first().click();
      await page.waitForTimeout(300);
      await search.fill('8964000100022');
      await search.press('Enter');
      return d;
    });
    await page.keyboard.press('Escape');
    await shot('movements', page, () => page.goto('/inventory/movements'));
    await shot('expiry', page, () => page.goto('/inventory/expiry'));
    await shot('stock-count', page, () => page.goto(`/inventory/counts/${count.id}`), { fullPage: true });
    await shot('conversions', page, () => page.goto('/inventory/conversions'));
    await shot('reorder', page, () => page.goto('/reorder'));
    await shot('customers', page, () => page.goto('/customers'));
    await shot('customer-khata', page, () => page.goto(`/customers/${bilal.id}`), { fullPage: true });
    await shot('sales', page, () => page.goto('/sales'));
    await shot('sale-detail', page, () => page.goto(`/sales/${returnedSale.id}`), { fullPage: true });
    await shot('return-items', page, async () => {
      await page.goto(`/sales/${sales[0].id}`);
      await settle(page);
      await page.getByRole('button', { name: 'Return items' }).click();
      return dialog(page);
    });
    await page.keyboard.press('Escape');
    // Items brought back without the receipt, scanned into Return on the till (not refunded).
    await shot('till-return', page, async () => {
      await page.goto('/pos');
      await settle(page);
      await page.keyboard.press('Alt+T');
      const d = dialog(page, 'Return items');
      const box = d.getByRole('combobox', { name: 'Search products' });
      for (const code of ['8961000200019', '8964000100015', '8964000100015']) {
        await box.fill(code);
        await box.press('Enter');
      }
      await d.getByLabel('Reason (optional)').fill('Customer changed their mind');
      return d;
    });
    await page.keyboard.press('Escape');
    await shot('reports', page, () => page.goto('/reports'));
    // The sales charts are new: each card is saved only when it exists on that page.
    const reportCard = async (url, title) => {
      await page.goto(url);
      await settle(page);
      const card = page
        .locator('[data-slot="card"]')
        .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
        .first();
      await card.waitFor({ timeout: 5000 }).catch(() => {
        throw new Error(`the "${title}" card is not on ${url} yet`);
      });
      // The sticky top bar would cover a card that is scrolled into view.
      await page.addStyleTag({ content: 'header { position: static !important; }' });
      await card.scrollIntoViewIfNeeded();
      await page.waitForTimeout(1500);
      return card;
    };
    await shot('payments-today', page, () => reportCard('/', 'Payments today'));
    await shot('reports-daily', page, () => reportCard('/', 'Daily sales'));
    await shot('reports-monthly', page, () => reportCard('/', 'Monthly sales'));
    await shot('reports-top-products', page, () => reportCard('/', 'Top products'));
    await shot('reports-categories', page, () => reportCard('/', 'Sales by category'));
    await shot('reports-by-month', page, () => reportCard('/reports', 'Sales by month'));
    await shot('reports-by-hour', page, () => reportCard('/reports', 'Sales by hour'));
    await shot('reports-profit', page, () => reportCard('/reports', 'Profit'));
    await shot('reports-margins', page, () => reportCard('/reports', 'Product margins'));
    await page.context().close();
  }

  // The dialogs are filled in but not saved, so no other shot changes.
  console.log('Finance screens');
  {
    const page = await newPage(browser, MANAGER);
    const chooseAccount = async (scope, name) => {
      await scope.getByRole('combobox', { name: 'From account' }).click();
      await page.getByRole('option', { name: new RegExp(`^${name} \\(`) }).click();
    };
    const addPhoto = async (scope, title, rows) => {
      await scope.getByLabel('Photos (receipt, bank slip)').setInputFiles({
        name: 'slip.png',
        mimeType: 'image/png',
        buffer: await slipPhoto(browser, title, rows),
      });
      await scope.getByRole('img', { name: 'Photo 1' }).waitFor();
    };
    await shot('finance-overview', page, () => page.goto('/finance'), { fullPage: true });
    await shot('finance-accounts', page, () => page.goto('/finance/accounts'));
    await shot('finance-account-ledger', page, () => page.goto(`/finance/accounts/${accounts.bank.id}`), {
      fullPage: true,
    });
    await shot('finance-record-payment', page, async () => {
      await page.setViewportSize({ width: 1360, height: 1250 });
      await page.goto(`/suppliers/${suppliers.rehman.id}`);
      await settle(page);
      await page.getByRole('tab', { name: 'Payments' }).click();
      await page.getByRole('button', { name: 'Record payment' }).click();
      const d = dialog(page, 'Record payment');
      await d.getByLabel('Amount').fill('15000');
      await chooseAccount(d, 'Meezan Bank');
      await d.getByRole('button', { name: /^HBL, Al-Rehman Traders/ }).click();
      await d.getByLabel('Reference (optional)').fill('IBFT 552087');
      await d.getByRole('combobox', { name: 'For purchase order (optional)' }).click();
      await page.getByRole('option', { name: new RegExp(`^${po3.poNumber}`) }).click();
      await addPhoto(d, 'Meezan Bank - Funds transfer', [
        ['To', 'HBL 0042-79001234-03'], ['Title', 'Al-Rehman Traders'], ['Amount', 'Rs 15,000'], ['Ref', 'IBFT 552087'],
      ]);
      await page.evaluate(() => document.activeElement?.blur());
      return d;
    });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1360, height: 860 });
    await shot('finance-payments', page, () => page.goto('/finance/payments'));
    await shot('finance-expenses', page, () => page.goto('/finance/expenses'));
    await shot('finance-add-expense', page, async () => {
      await page.setViewportSize({ width: 1360, height: 1350 });
      await page.goto('/finance/expenses');
      await settle(page);
      await page.getByRole('button', { name: 'Add expense' }).click();
      const d = dialog(page, 'Add expense');
      await d.getByRole('combobox', { name: 'Category' }).click();
      await page.getByRole('option', { name: 'Office', exact: true }).click();
      await d.getByLabel('Paid to', { exact: true }).fill('Office');
      await d.getByLabel('Amount', { exact: true }).fill('650');
      await chooseAccount(d, 'Cash in shop');
      await d.getByLabel('Reference (optional)').fill('Bill 118');
      await d.getByLabel('Note (optional)').fill('Tea and biscuits for a supplier meeting');
      const search = d.getByRole('combobox', { name: 'Search products' });
      const barcodeOf = (prod, label) => prod.units.find((u) => u.label === label).barcode;
      for (const code of [barcodeOf(p.chai, '250 g'), barcodeOf(p.biscuits, 'Box of 8')]) {
        await search.fill(code);
        await search.press('Enter');
        await page.waitForTimeout(300);
      }
      await addPhoto(d, 'Bismillah Milk Shop', [['Milk 2 L', 'Rs 440'], ['Sugar 1 kg', 'Rs 210'], ['Total', 'Rs 650']]);
      await page.evaluate(() => document.activeElement?.blur());
      return d;
    });
    await page.keyboard.press('Escape');
    await page.context().close();
  }

  console.log('Cashier screens');
  {
    const page = await newPage(browser, CASHIER);
    await shot('dashboard-cashier', page, () => page.goto('/'));
    await page.goto('/pos');
    await settle(page);
    const search = page.getByRole('combobox', { name: 'Search products' });
    const scan = async (code) => {
      await search.fill(code);
      await search.press('Enter');
      await page.waitForTimeout(250);
    };
    const unitBarcode = (prod, label) => prod.units.find((u) => u.label === label).barcode;
    // Cooking Oil has 1 L left in the shop: "Enough for 1" on the 1 L, "Not enough in shop" on the 5 L tin.
    await shot('pos-units', page, async () => {
      await search.fill('Cooking Oil');
      await page.getByRole('option', { name: /Cooking Oil/ }).first().click();
      const d = dialog(page, 'Cooking Oil');
      await d.getByLabel('Custom quantity', { exact: true }).fill('0.5');
      return d;
    });
    // On the till, Esc with no window open would ask to clear the cart.
    if (await dialog(page).isVisible()) await page.keyboard.press('Escape');
    await search.fill('Chicken');
    await page.getByRole('option', { name: /Chicken/ }).first().click();
    await dialog(page).getByLabel('Custom quantity', { exact: true }).fill('1.25');
    await dialog(page).getByRole('button', { name: 'Add to cart' }).click().catch(() => {});
    await scan(unitBarcode(p.daalMash, '1 kg'));
    await scan(unitBarcode(p.biscuits, 'Box of 8'));
    await scan(unitBarcode(p.ghee, 'Pouch'));
    await scan(unitBarcode(p.ghee, 'Pouch'));
    await scan(unitBarcode(p.atta, '5 kg'));
    await page.getByLabel('Discount').fill('20');
    await page.getByLabel('Cash received (F4)').fill('5000');
    await shot('till-cart', page, async () => page);
    await shot('price-check', page, async () => {
      await page.keyboard.press('F6');
      const d = dialog(page, 'Price check');
      const box = d.getByRole('combobox', { name: 'Search products' });
      await box.fill(unitBarcode(p.daalMash, '500 g'));
      await box.press('Enter');
      return d;
    });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await shot('sale-complete', page, async () => {
      await page.getByRole('button', { name: /Complete sale/ }).click();
      return dialog(page, 'Sale complete');
    });
    await dialog(page).getByRole('button', { name: 'New sale' }).click().catch(() => {});
    const checkout = page.getByRole('form', { name: 'Checkout' });
    await shot('pos-other-menu', page, async () => {
      await page.goto('/pos');
      await settle(page);
      await scan(unitBarcode(p.ghee, 'Pouch'));
      await scan(unitBarcode(p.daalMash, '1 kg'));
      await checkout.getByRole('button', { name: 'Other' }).click();
      await page.getByRole('menuitem', { name: 'JazzCash' }).waitFor();
      // The menu floats outside the form, so the shot covers the right-hand column of the page.
      const box = await checkout.boundingBox();
      const clip = { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: Math.min(852 - box.y, box.height + 200) };
      return { screenshot: (options) => page.screenshot({ ...options, clip }) };
    });
    await page.getByRole('menuitem', { name: 'JazzCash' }).click().catch(() => {});
    await shot('pos-paid-by', page, async () => {
      await checkout.getByLabel('Reference').fill('4471903120');
      return checkout;
    });
    // Complete it, so the khata shot starts with an empty cart on cash.
    await page.keyboard.press('F9');
    await dialog(page, 'Sale complete').getByRole('button', { name: 'New sale' }).click().catch(() => {});
    await shot('pos-khata', page, async () => {
      await page.goto('/pos');
      await settle(page);
      await scan(unitBarcode(p.chawal, '5 kg bag'));
      await scan(unitBarcode(p.oil, '5 L tin'));
      await page.getByText('Walk-in customer').click();
      await page.getByPlaceholder('Search by name or phone').fill('Bilal');
      await page.getByRole('option', { name: /Bilal Ahmed/ }).click();
      await page.getByLabel('On khata').fill('3000');
      return page.getByRole('form', { name: 'Checkout' });
    });
    await shot('keyboard-shortcuts', page, async () => {
      await page.goto('/pos');
      await settle(page);
      await page.setViewportSize({ width: 1360, height: 1300 });
      await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
      return dialog(page, 'Keyboard shortcuts');
    });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1360, height: 860 });
    await page.context().close();
  }

  const unitBarcode = (prod, label) => prod.units.find((u) => u.label === label).barcode;
  const scanner = (page, scope = page) => async (code) => {
    const box = scope.getByRole('combobox', { name: 'Search products' });
    await box.fill(code);
    await box.press('Enter');
    await page.waitForTimeout(250);
  };

  console.log('Cashier: a receipt with an offer');
  {
    const page = await newPage(browser, CASHIER);
    await shot('receipt-print', page, async () => {
      await page.goto('/pos');
      await settle(page);
      const scan = scanner(page);
      await scan(unitBarcode(p.surf, 'Offer'));
      await scan(unitBarcode(p.daalMash, '1 kg'));
      await scan(unitBarcode(p.atta, '5 kg'));
      await page.getByLabel('Discount').fill('20');
      await page.getByLabel('Cash received (F4)').fill('2000');
      await page.getByRole('button', { name: /Complete sale/ }).click();
      await dialog(page, 'Sale complete').waitFor();
      return printPreview(page, () => dialog(page, 'Sale complete').getByRole('button', { name: 'Print receipt' }).click());
    });
    await page.context().close();
  }

  // One till used by two people: their offline bills share this browser's storage.
  console.log('Offline till');
  {
    const page = await newPage(browser, MANAGER);
    const context = page.context();
    const offline = async (target) => {
      await context.setOffline(true);
      await target.getByRole('banner').getByText(/^Offline/).waitFor();
    };
    // The manager refunds a ketchup bottle without a receipt while offline, then signs out.
    await page.goto('/pos');
    await settle(page);
    await offline(page);
    await page.keyboard.press('Alt+T');
    const refund = dialog(page, 'Return items');
    await scanner(page, refund)(p.ketchup.units[0].barcode);
    await refund.getByLabel('Reason (optional)').fill('Cap was broken');
    await refund.getByRole('button', { name: /^Refund Rs/ }).click();
    await page.getByText(/^Refund saved on this till/).waitFor();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL((url) => url.pathname.startsWith('/login'));
    await page.close();

    // The cashier signs in on the same till when the internet is back, then it drops again.
    // Signing out offline never reached the server, so the manager's refresh cookie is still here and a
    // new page would sign him back in (his refund would sync at once). The cashier signs in on top of it.
    await context.setOffline(false);
    await context.clearCookies();
    const till = await context.newPage();
    await till.goto('/login');
    await till.getByLabel('Email').fill(CASHIER.email);
    await till.getByLabel('Password', { exact: true }).fill(CASHIER.password);
    await till.getByRole('button', { name: 'Sign in' }).click();
    await till.waitForURL((url) => !url.pathname.startsWith('/login'));
    await till.goto('/pos');
    await settle(till);
    await offline(till);
    const scan = scanner(till);
    const checkout = till.getByRole('form', { name: 'Checkout' });

    await scan(unitBarcode(p.daalMash, '1 kg'));
    await scan(unitBarcode(p.ghee, 'Pouch'));
    await checkout.getByLabel('Cash received (F4)').fill('1500');
    await checkout.getByRole('button', { name: /Complete sale/ }).click();
    await dialog(till, 'Sale complete').waitFor();
    await shot('offline-slip', till, () =>
      printPreview(till, () => dialog(till, 'Sale complete').getByRole('button', { name: 'Print receipt' }).click()),
    );
    await till.emulateMedia({ media: 'screen' });
    await till.setViewportSize({ width: 1360, height: 860 });
    await dialog(till, 'Sale complete').getByRole('button', { name: 'New sale' }).click();

    await scan(unitBarcode(p.surf, 'Offer'));
    await checkout.getByRole('button', { name: 'Exact' }).click();
    await checkout.getByRole('button', { name: /Complete sale/ }).click();
    await dialog(till, 'Sale complete').getByRole('button', { name: 'New sale' }).click();

    await scan(unitBarcode(p.atta, '5 kg'));
    await scan(unitBarcode(p.biscuits, 'Packet'));
    await scan(unitBarcode(p.biscuits, 'Packet'));
    await checkout.getByLabel('Cash received (F4)').fill('1000');
    await shot('offline-till', till, async () => till);
    await shot('offline-bills', till, async () => {
      await till.getByRole('button', { name: /to sync$/ }).click();
      return dialog(till, 'Offline bills');
    });
    await context.close();
  }

  // The cashier counted once (it matched) and the manager approved it, so its money went to the
  // accounts. Then she sold more, took a khata payment and counts again at closing Rs 50 short;
  // that count waits for approval. The manager sees both counts.
  console.log('Cash count');
  {
    const cashierApi = await login(CASHIER);
    /** Cash in paisa as the drawer holds it: notes from the largest down, and Rs 10 to 19 in coins. */
    const drawer = (paisa) => {
      let rest = Math.max(0, Math.floor(paisa / 1000) * 1000 - 1000);
      const coins = paisa - rest;
      const notes = {};
      for (const value of [5000, 1000, 500, 100, 50, 20, 10]) {
        const count = Math.floor(rest / (value * 100));
        if (count) notes[value] = count;
        rest -= count * value * 100;
      }
      return { notes, coins };
    };
    const first = await cashierApi.get('/api/cash-counts/today');
    const { cashCount: firstCount } = await cashierApi.post('/api/cash-counts', {
      clientRequestId: randomUUID(), ...drawer(first.expected.total),
    });
    const managerApi = await login(MANAGER);
    await managerApi.post(`/api/cash-counts/${firstCount.id}/approve`, {});
    await sell(cashierApi, [{ productId: p.daalChana.id, unitId: p.daalChana.units.find((u) => u.label === '1 kg').id, count: 1 }]);
    await cashierApi.post(`/api/customers/${bilal.id}/payments`, { clientRequestId: randomUUID(), amount: rs(500), note: 'Paid at the till' });
    const { expected } = await cashierApi.get('/api/cash-counts/today');
    const closing = drawer(expected.total - rs(50));
    const note = 'May have given Rs 50 too much change';

    const page = await newPage(browser, CASHIER);
    await shot('cash-count-dialog', page, async () => {
      await page.setViewportSize({ width: 1360, height: 1100 });
      await page.goto('/');
      await settle(page);
      await page.getByRole('button', { name: 'Count cash' }).click();
      const d = dialog(page, 'Count cash');
      for (const [value, count] of Object.entries(closing.notes)) {
        await d.getByLabel(`Rs ${Number(value).toLocaleString('en-US')}`, { exact: true }).fill(String(count));
      }
      await d.getByLabel('Coins (total)').fill(String(closing.coins / 100));
      await d.getByLabel('Note (optional)').fill(note);
      await page.evaluate(() => document.activeElement?.blur());
      return d;
    });
    const countDialog = dialog(page, 'Count cash');
    if (await countDialog.isVisible()) {
      await countDialog.getByRole('button', { name: 'Save count' }).click();
      await countDialog.waitFor({ state: 'hidden' });
    } else {
      await cashierApi.post('/api/cash-counts', { clientRequestId: randomUUID(), ...closing, note });
    }
    await page.setViewportSize({ width: 1360, height: 860 });
    await shot('cash-count-card', page, async () => {
      await page.goto('/');
      await settle(page);
      return page
        .locator('[data-slot="card"]')
        .filter({ has: page.getByRole('heading', { name: 'Cash count', exact: true }) });
    });
    await page.context().close();

    const manager = await newPage(browser, MANAGER);
    // Wide enough for the Sent to accounts column and the Approve and Reject buttons.
    await shot('cash-counts', manager, async () => {
      await manager.setViewportSize({ width: 2100, height: 860 });
      await manager.goto('/cash-counts');
      await settle(manager);
      return manager.locator('main');
    });
    await manager.setViewportSize({ width: 1360, height: 860 });
    await shot('finance-sales-takings', manager, () => manager.goto(`/finance/accounts/${accounts.cash.id}`), {
      fullPage: true,
    });
    await manager.context().close();
  }

  // An evening transfer takes Surf Excel and Zeera Biscuits down to their warehouse alert levels, so
  // the system drafts one order for both from their last supplier. Daal Chana (never bought on an
  // order) and Chai Patti (low since it came in) stay on no order. Last, so no other shot changes.
  console.log('Auto orders');
  {
    const managerApi = await login(MANAGER);
    await managerApi.post('/api/inventory/transfers', {
      clientRequestId: randomUUID(),
      from: 'warehouse',
      to: 'shop',
      note: 'Evening shelf filling',
      items: [
        { productId: p.surf.id, quantity: 30 },
        { productId: p.biscuits.id, quantity: 24 },
        { productId: p.daalChana.id, quantity: 10_000 },
      ],
    });
    const page = await newPage(browser, MANAGER);
    await shot('auto-orders', page, () => page.goto('/purchase-orders/auto'));
    await page.context().close();
  }
  await browser.close();
}

async function main() {
  try {
    console.log(reuse ? 'Using running servers' : 'Starting servers on ports 5490 and 5491');
    await startServers();
    console.log('Adding demo data');
    const data = await seed();
    await takeScreenshots(data);
  } finally {
    stopAll();
  }
  console.log(`\nSaved ${taken.length} screenshots in ${IMAGES}`);
  if (failures.length) {
    console.log(`Not taken (${failures.length}):\n  ${failures.join('\n  ')}`);
  }
}

await main();
