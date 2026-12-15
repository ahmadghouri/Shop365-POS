/**
 * Adds demo shop data for trying the POS locally: categories, products with sale units and
 * barcodes, scale codes, suppliers, purchase orders (one with kaat), opening stock with expiry
 * dates, a transfer, a conversion, a supplier return, a stock count, khata customers, sales, and a
 * bank account and mobile wallet to keep money in.
 *
 *   pnpm --filter backend seed          (first: creates the staff accounts)
 *   pnpm --filter backend seed:demo
 *
 * - Development only: refuses to run when NODE_ENV is production.
 * - Runs once: it stops without changes when the demo products already exist.
 * - Goes through the API validators and services, so the data follows every business rule.
 */
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const { config } = require('../src/config/env');
const { lineTotal, roundToCash } = require('../src/lib/pricing');
const { CASE_INSENSITIVE, Category } = require('../src/models/Category');
const { ean13CheckDigit } = require('../src/models/Counter');
const { MoneyAccount } = require('../src/models/MoneyAccount');
const { Product } = require('../src/models/Product');
const { Settings, SETTINGS_KEY } = require('../src/models/Settings');
const { User } = require('../src/models/User');
const categoryService = require('../src/services/category.service');
const customerPaymentService = require('../src/services/customer-payment.service');
const customerService = require('../src/services/customer.service');
const inventoryService = require('../src/services/inventory.service');
const moneyAccountService = require('../src/services/money-account.service');
const productService = require('../src/services/product.service');
const purchaseOrderService = require('../src/services/purchase-order.service');
const saleService = require('../src/services/sale.service');
const settingsService = require('../src/services/settings.service');
const stockConversionService = require('../src/services/stock-conversion.service');
const stockCountService = require('../src/services/stock-count.service');
const supplierReturnService = require('../src/services/supplier-return.service');
const supplierService = require('../src/services/supplier.service');
const { createCategoryBody } = require('../src/validators/category.validators');
const {
  createCustomerBody,
  createPaymentBody,
} = require('../src/validators/customer.validators');
const {
  createAdjustmentBody,
  createTransferBody,
} = require('../src/validators/inventory.validators');
const { createAccountBody } = require('../src/validators/money-account.validators');
const { createProductBody, updateProductBody } = require('../src/validators/product.validators');
const {
  createPurchaseOrderBody,
  receivePurchaseOrderBody,
} = require('../src/validators/purchase-order.validators');
const { createSaleBody } = require('../src/validators/sale.validators');
const { updateSettingsBody } = require('../src/validators/settings.validators');
const { createConversionBody } = require('../src/validators/stock-conversion.validators');
const {
  createCountBody,
  updateCountLinesBody,
} = require('../src/validators/stock-count.validators');
const { createReturnBody } = require('../src/validators/supplier-return.validators');
const { createSupplierBody } = require('../src/validators/supplier.validators');
const { seedCashAccount, CASH_ACCOUNT_NAME } = require('./seed');

const DAY_MS = 24 * 60 * 60 * 1000;

const rs = (rupees) => Math.round(rupees * 100);
const kg = (amount) => amount * 1000;
/** The calendar day `offset` days from today in `timeZone`, as YYYY-MM-DD. */
const calendarDay = (timeZone, offset) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(Date.now() + offset * DAY_MS);
const requestId = () => crypto.randomUUID();

// `units` rows are [label, quantity in base units, fixed price?]; every unit gets a barcode.
const PRODUCTS = Object.freeze([
  {
    key: 'daal',
    name: 'Daal Mash',
    category: 'Daal & Chawal',
    unitType: 'weight',
    scaleCode: 102,
    salePrice: rs(480),
    units: [
      ['250 g', 250],
      ['500 g', 500],
      ['1 kg', 1000],
    ],
    lowStockThreshold: { warehouse: kg(10), shop: kg(5) },
  },
  {
    key: 'rice',
    name: 'Chawal Basmati',
    category: 'Daal & Chawal',
    unitType: 'weight',
    salePrice: rs(360),
    units: [
      ['1 kg', 1000],
      ['5 kg', 5000],
    ],
  },
  {
    key: 'atta',
    name: 'Atta',
    category: 'Atta & Cheeni',
    unitType: 'weight',
    salePrice: rs(120),
    units: [
      ['5 kg', 5000],
      ['10 kg bag', 10000, rs(1150)],
    ],
  },
  {
    // Bought in sealed bags and opened into loose atta (the conversion recipe).
    key: 'attaBag',
    name: 'Atta 50 kg bag',
    category: 'Atta & Cheeni',
    unitType: 'piece',
    salePrice: rs(5600),
    units: [['Bag', 1]],
  },
  {
    key: 'sugar',
    name: 'Cheeni',
    category: 'Atta & Cheeni',
    unitType: 'weight',
    // A thin margin, so the margins report flags it.
    salePrice: rs(145),
    units: [['1 kg', 1000]],
    lowStockThreshold: { shop: kg(5) },
  },
  {
    key: 'chicken',
    name: 'Chicken',
    category: 'Meat',
    unitType: 'weight',
    shopOnly: true,
    scaleCode: 101,
    salePrice: rs(650),
    units: [
      ['500 g', 500],
      ['1 kg', 1000],
      ['2 kg', 2000],
    ],
    lowStockThreshold: { shop: kg(5) },
  },
  {
    key: 'ghee',
    name: 'Ghee 1 kg pack',
    category: 'Ghee & Oil',
    unitType: 'piece',
    salePrice: rs(560),
    units: [['Pack', 1]],
  },
  {
    key: 'tea',
    name: 'Chai Patti 190 g',
    category: 'Tea',
    unitType: 'piece',
    salePrice: rs(450),
    units: [['Pack', 1]],
  },
  {
    key: 'ketchup',
    name: 'Ketchup 800 g',
    category: 'Sauces',
    unitType: 'piece',
    salePrice: rs(380),
    units: [['Bottle', 1]],
  },
  {
    key: 'surf',
    name: 'Excel Surf 1 kg',
    category: 'Household',
    unitType: 'piece',
    salePrice: rs(500),
    units: [
      ['Regular', 1],
      ['Promo', 1, rs(450)],
    ],
  },
  {
    key: 'biscuits',
    name: 'Biscuits',
    category: 'Snacks',
    unitType: 'piece',
    salePrice: rs(50),
    units: [
      ['Packet', 1],
      ['Box of 8', 8],
    ],
    lowStockThreshold: { shop: 16 },
  },
]);

// [product key, location, quantity, cost per kg or piece, expiry offset in days?]
const OPENING_STOCK = Object.freeze([
  ['daal', 'warehouse', kg(40), rs(400)],
  ['daal', 'shop', kg(8), rs(400)],
  ['rice', 'warehouse', kg(50), rs(300)],
  ['rice', 'shop', kg(10), rs(300)],
  ['atta', 'warehouse', kg(100), rs(100)],
  ['atta', 'shop', kg(20), rs(100)],
  ['attaBag', 'warehouse', 6, rs(4800)],
  ['sugar', 'warehouse', kg(50), rs(140)],
  ['sugar', 'shop', kg(3), rs(140)],
  ['ghee', 'warehouse', 24, rs(520)],
  ['ghee', 'shop', 6, rs(520)],
  ['tea', 'warehouse', 30, rs(400)],
  ['tea', 'shop', 10, rs(400)],
  ['ketchup', 'warehouse', 12, rs(330), 200],
  ['ketchup', 'shop', 4, rs(330), -5],
  ['surf', 'warehouse', 40, rs(440)],
  ['surf', 'shop', 20, rs(440)],
  ['biscuits', 'warehouse', 80, rs(40), 20],
  ['biscuits', 'shop', 16, rs(40), 20],
]);

// Money accounts next to the "Cash in shop" account from the main seed.
const DEMO_ACCOUNTS = Object.freeze([
  {
    name: 'Meezan Bank',
    type: 'bank',
    bankName: 'Meezan Bank',
    accountTitle: 'Demo Grocery Store',
    accountNumber: '0101-0102345678',
    openingBalance: rs(150000),
  },
  {
    name: 'JazzCash',
    type: 'wallet',
    bankName: 'JazzCash',
    accountTitle: 'Demo Grocery Store',
    accountNumber: '0300 1234567',
    openingBalance: rs(8000),
  },
]);

// Demo sales paid by JazzCash go to the wallet, bank transfers and cards to the bank.
const DEMO_SALES_ACCOUNTS = Object.freeze({
  jazzcash: 'JazzCash',
  bank: 'Meezan Bank',
  card: 'Meezan Bank',
});

/**
 * Adds the demo bank account and wallet that no account has the name of yet, and sends sales
 * money to them for payment methods that Settings give no account.
 */
async function seedDemoAccounts(userId) {
  for (const account of DEMO_ACCOUNTS) {
    if (!(await MoneyAccount.exists({ name: account.name }))) {
      await moneyAccountService.createAccount({ userId, ...createAccountBody.parse(account) });
    }
  }
  await settingsService.getSettings();
  for (const [method, name] of Object.entries(DEMO_SALES_ACCOUNTS)) {
    const { _id } = await MoneyAccount.findOne({ name }, '_id').lean();
    await Settings.updateOne(
      { key: SETTINGS_KEY, [`salesAccounts.${method}`]: null },
      { $set: { [`salesAccounts.${method}`]: _id } },
    );
  }
}

async function findOrCreateCategory(name, userId) {
  const existing = await Category.findOne({ name }).collation(CASE_INSENSITIVE).lean();
  if (existing && !existing.isActive) {
    throw new Error(`Category "${existing.name}" is inactive. Activate it, then run again.`);
  }
  if (existing) {
    return String(existing._id);
  }
  return (await categoryService.createCategory({ ...createCategoryBody.parse({ name }), userId })).id;
}

async function createProducts(userId) {
  // Categories first, so a category problem stops the run before any product exists.
  const categoryIds = new Map();
  for (const category of new Set(PRODUCTS.map((product) => product.category))) {
    categoryIds.set(category, await findOrCreateCategory(category, userId));
  }
  const products = {};
  for (const { key, category, units, ...fields } of PRODUCTS) {
    const unitRows = [];
    for (const [label, quantity, priceOverride = null] of units) {
      const barcode = await productService.generateBarcode();
      unitRows.push({ label, quantity, barcode, priceOverride });
    }
    products[key] = await productService.createProduct({
      ...createProductBody.parse({ ...fields, categoryId: categoryIds.get(category), units: unitRows }),
      userId,
    });
  }
  return products;
}

function addStock(userId, product, location, quantity, unitCost, expiryDate) {
  return inventoryService.createAdjustment({
    userId,
    ...createAdjustmentBody.parse({
      clientRequestId: requestId(),
      productId: product.id,
      location,
      mode: 'delta',
      quantity,
      reason: 'opening_stock',
      unitCost,
      ...(expiryDate === undefined ? {} : { expiryDate }),
    }),
  });
}

/** Creates a purchase order; `lines` are [product, quantity, cost]. */
function createOrder(userId, supplier, lines, extra = {}) {
  return purchaseOrderService.createPurchaseOrder({
    userId,
    ...createPurchaseOrderBody.parse({
      supplierId: supplier.id,
      items: lines.map(([product, quantity, unitCost]) => ({
        productId: product.id,
        quantity,
        unitCost,
      })),
      ...extra,
    }),
  });
}

/**
 * Receives every line as ordered; `expiry` maps a product id to an expiry date and `kaat` to the
 * quantity deducted for bag weight or moisture.
 */
function receiveOrder(userId, order, { expiry = {}, kaat = {}, ...receipt }) {
  return purchaseOrderService.receivePurchaseOrder({
    userId,
    purchaseOrderId: order.id,
    ...receivePurchaseOrderBody.parse({
      items: order.items.map((item) => ({
        lineId: item.id,
        quantity: item.quantity,
        unitCost: item.unitCost,
        kaatQuantity: kaat[item.productId] ?? 0,
        ...(expiry[item.productId] === undefined ? {} : { expiryDate: expiry[item.productId] }),
      })),
      ...receipt,
    }),
  });
}

/**
 * Sells `lines` ([product, unit label, count] or [product, quantity]) with cash rounded up, or
 * all on `customer`'s khata when one is given.
 */
function sell(cashier, lines, customer = null) {
  const items = lines.map(([product, unitOrQuantity, count]) => {
    if (typeof unitOrQuantity === 'number') {
      const amount = lineTotal(unitOrQuantity, product.salePrice, product.unitType);
      return { item: { productId: product.id, quantity: unitOrQuantity }, amount };
    }
    const unit = product.units.find((candidate) => candidate.label === unitOrQuantity);
    return {
      item: { productId: product.id, unitId: unit.id, count },
      amount: unit.price * count,
    };
  });
  const { total } = roundToCash(items.reduce((sum, line) => sum + line.amount, 0));
  return saleService.createSale({
    actor: { userId: String(cashier._id), role: cashier.role },
    ...createSaleBody.parse({
      clientRequestId: requestId(),
      items: items.map((line) => line.item),
      cashReceived: customer ? 0 : Math.ceil(total / rs(100)) * rs(100),
      expectedTotal: total,
      ...(customer ? { customerId: customer.id, creditAmount: total } : {}),
    }),
  });
}

/** A label-scale EAN-13: prefix + scale code + grams + check digit. */
function scaleLabel({ prefix, codeDigits }, scaleCode, grams) {
  const gramDigits = 12 - prefix.length - codeDigits;
  const digits =
    prefix + String(scaleCode).padStart(codeDigits, '0') + String(grams).padStart(gramDigits, '0');
  return digits + ean13CheckDigit(digits);
}

/** Saves the bag-to-loose recipe, then opens one bag in the warehouse. */
async function openAttaBag(userId, { attaBag, atta }) {
  const bagWeight = kg(50);
  await productService.updateProduct(attaBag.id, {
    userId,
    ...updateProductBody.parse({ conversion: { toProductId: atta.id, quantity: bagWeight } }),
  });
  await stockConversionService.createConversion({
    userId,
    ...createConversionBody.parse({
      clientRequestId: requestId(),
      location: 'warehouse',
      from: { productId: attaBag.id, quantity: 1 },
      to: { productId: atta.id, quantity: bagWeight },
      note: 'Opened one bag for loose sale',
    }),
  });
}

/** Counts a category in the shop: everything matches except `short` grams of `product`. */
async function countShelf(userId, categoryName, product, short) {
  const category = await Category.findOne({ name: categoryName }).lean();
  const { count } = await stockCountService.createCount({
    userId,
    ...createCountBody.parse({
      clientRequestId: requestId(),
      location: 'shop',
      categoryId: String(category._id),
      note: 'Weekly shelf count',
    }),
  });
  await stockCountService.updateCountLines({
    countId: count.id,
    ...updateCountLinesBody.parse({
      items: count.items.map((item) => ({
        productId: item.productId,
        countedQuantity: item.systemQuantity - (item.productId === product.id ? short : 0),
      })),
    }),
  });
  return stockCountService.completeCount({ userId, countId: count.id });
}

async function seedDemo() {
  const [admin, manager, cashier] = await Promise.all(
    ['super_admin', 'manager', 'cashier'].map((role) => User.findOne({ role, isActive: true })),
  );
  if (!admin || !manager || !cashier) {
    throw new Error('Run `pnpm --filter backend seed` first: the demo needs all three staff roles');
  }
  const managerId = String(manager._id);
  const { timezone } = await settingsService.getSettings();
  const day = (offset) => calendarDay(timezone, offset);

  const products = await createProducts(managerId);
  for (const [key, location, quantity, unitCost, expiryInDays] of OPENING_STOCK) {
    const expiryDate = expiryInDays === undefined ? undefined : day(expiryInDays);
    await addStock(managerId, products[key], location, quantity, unitCost, expiryDate);
  }

  // Chicken and daal are weighed on a label scale; its barcodes start with 27.
  const { scaleBarcode } = await settingsService.updateSettings(
    updateSettingsBody.parse({ scaleBarcode: { enabled: true, prefix: '27', codeDigits: 5 } }),
    String(admin._id),
  );
  await openAttaBag(managerId, products);

  const wholesaler = await supplierService.createSupplier(
    createSupplierBody.parse({
      name: 'Karachi Wholesale Traders',
      phone: '0300 1234567',
      address: 'Jodia Bazar, Karachi',
      bankAccounts: [
        {
          bankName: 'HBL',
          accountTitle: 'Karachi Wholesale Traders',
          accountNumber: '0042-79001234-03',
        },
      ],
      openingBalance: rs(15000),
    }),
  );
  const poultry = await supplierService.createSupplier(
    createSupplierBody.parse({ name: 'Fresh Poultry Supply', phone: '0321 7654321' }),
  );
  await seedDemoAccounts(managerId);
  // Suppliers are paid from the till's cash account.
  await seedCashAccount();
  const cashAccountId = String((await MoneyAccount.findOne({ name: CASH_ACCOUNT_NAME }).lean())._id);

  // A received order: a box of biscuits counts as 8 packets, the batch has an expiry date, and
  // 2 kg of the 50 kg rice is kaat (billed, but not stocked).
  const received = await createOrder(managerId, wholesaler, [
    [products.daal, kg(25), rs(410)],
    [products.rice, kg(50), rs(290)],
    [products.biscuits, 48, rs(40)],
  ]);
  await purchaseOrderService.orderPurchaseOrder(received.id);
  await receiveOrder(managerId, received, {
    expiry: { [products.biscuits.id]: day(60) },
    kaat: { [products.rice.id]: kg(2) },
    supplierInvoiceNo: 'KWT-1001',
    paidAmount: rs(5000),
    accountId: cashAccountId,
    paidTo: 'Handed to the salesman in cash',
  });

  // Two crushed biscuit packets go back to the wholesaler, off what the shop owes.
  await supplierReturnService.createReturn({
    userId: managerId,
    supplierId: wholesaler.id,
    ...createReturnBody.parse({
      clientRequestId: requestId(),
      location: 'warehouse',
      items: [{ productId: products.biscuits.id, quantity: 2 }],
      reason: 'Damaged packets',
    }),
  });

  // Fresh chicken arrives every morning and goes straight to the shop (direct stock-in).
  const chicken = await createOrder(managerId, poultry, [[products.chicken, kg(15), rs(520)]]);
  await receiveOrder(managerId, chicken, { paidAmount: rs(7800), accountId: cashAccountId });

  // An order still on its way, ready for the one-click Receive.
  const pending = await createOrder(
    managerId,
    wholesaler,
    [
      [products.atta, kg(50), rs(100)],
      [products.sugar, kg(25), rs(140)],
    ],
    { expectedDate: day(2), notes: 'Deliver before 10 am' },
  );
  await purchaseOrderService.orderPurchaseOrder(pending.id);

  await inventoryService.createTransfer({
    userId: managerId,
    ...createTransferBody.parse({
      clientRequestId: requestId(),
      from: 'warehouse',
      to: 'shop',
      items: [
        { productId: products.daal.id, quantity: kg(5) },
        { productId: products.surf.id, quantity: 10 },
      ],
      note: 'Morning refill',
    }),
  });

  // Khata customers: Bilal buys on credit and pays part of it back; Ayesha owes nothing.
  const bilal = await customerService.createCustomer({
    userId: managerId,
    ...createCustomerBody.parse({
      name: 'Bilal Ahmed',
      phone: '0333 1122334',
      address: 'Gulshan-e-Iqbal, Karachi',
      creditLimit: rs(10000),
    }),
  });
  await customerService.createCustomer({
    userId: managerId,
    ...createCustomerBody.parse({ name: 'Ayesha Khan', phone: '0345 9988776' }),
  });

  // The cashier's sales and a khata payment.
  const cashierActor = { userId: String(cashier._id), role: cashier.role };
  await sell(cashier, [
    [products.surf, 'Promo', 1],
    [products.daal, '500 g', 2],
    [products.chicken, 1500],
  ]);
  await sell(cashier, [
    [products.biscuits, 'Box of 8', 1],
    [products.tea, 'Pack', 2],
    [products.atta, '5 kg', 1],
  ]);
  await sell(
    cashier,
    [
      [products.ghee, 'Pack', 1],
      [products.sugar, kg(2)],
    ],
    bilal,
  );
  await customerPaymentService.createPayment({
    actor: cashierActor,
    customerId: bilal.id,
    ...createPaymentBody.parse({ clientRequestId: requestId(), amount: rs(300), note: 'Part payment' }),
  });
  // The evening shelf count finds 200 g of daal missing in the shop.
  await countShelf(managerId, 'Daal & Chawal', products.daal, 200);

  return {
    products: PRODUCTS.length,
    suppliers: 2,
    purchaseOrders: 3,
    sales: 3,
    customers: 2,
    // 1.5 kg of chicken, as the label scale prints it.
    scaleLabel: scaleLabel(scaleBarcode, products.chicken.scaleCode, 1500),
  };
}

async function main() {
  if (config.isProduction) {
    throw new Error('Demo data is for development only');
  }
  await mongoose.connect(config.mongodbUri, { serverSelectionTimeoutMS: 10_000 });

  try {
    if (await Product.exists({ name: PRODUCTS[0].name })) {
      console.log('[seed:demo] Demo products already exist. Nothing changed.');
      return;
    }
    const counts = await seedDemo();
    console.log(
      `[seed:demo] Added ${counts.products} products, ${counts.suppliers} suppliers, ` +
        `${counts.purchaseOrders} purchase orders, ${counts.sales} sales and ` +
        `${counts.customers} khata customers.`,
    );
    console.log(`[seed:demo] Scale label for 1.5 kg chicken: ${counts.scaleLabel}`);
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`[seed:demo] Failed: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { seedDemo, seedDemoAccounts };
