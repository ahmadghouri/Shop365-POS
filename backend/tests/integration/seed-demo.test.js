const { Category } = require('../../src/models/Category');
const { Customer } = require('../../src/models/Customer');
const { CustomerPayment } = require('../../src/models/CustomerPayment');
const { Product } = require('../../src/models/Product');
const { PurchaseOrder } = require('../../src/models/PurchaseOrder');
const { Sale } = require('../../src/models/Sale');
const { Stock } = require('../../src/models/Stock');
const { StockBatch } = require('../../src/models/StockBatch');
const { StockConversion } = require('../../src/models/StockConversion');
const { StockCount } = require('../../src/models/StockCount');
const { Supplier } = require('../../src/models/Supplier');
const { SupplierReturn } = require('../../src/models/SupplierReturn');
const { User } = require('../../src/models/User');
const reportService = require('../../src/services/report.service');
const settingsService = require('../../src/services/settings.service');
const { seedDemo } = require('../../scripts/seed-demo');
const { useTestDatabase } = require('../helpers/db');

useTestDatabase();

const createStaff = () =>
  User.insertMany(
    ['super_admin', 'manager', 'cashier'].map((role) => ({
      name: `Demo ${role}`,
      email: `${role}@example.com`,
      passwordHash: 'not-a-real-hash',
      role,
    })),
  );

const stockOf = async (name, location) => {
  const product = await Product.findOne({ name }).lean();
  return (await Stock.findOne({ product: product._id, location }).lean()).quantity;
};

describe('seedDemo', () => {
  it('needs the staff accounts from the main seed', async () => {
    await expect(seedDemo()).rejects.toThrow('Run `pnpm --filter backend seed` first');
    expect(await Product.countDocuments()).toBe(0);
  });

  it('stops before adding products when a demo category is inactive', async () => {
    await createStaff();
    await Category.create({ name: 'atta & cheeni', isActive: false });

    await expect(seedDemo()).rejects.toThrow('Category "atta & cheeni" is inactive');
    expect(await Product.countDocuments()).toBe(0);
  });

  // One run covers everything: the whole seed is slow, so it has a longer timeout.
  it('builds a shop through the services: stock, purchases, counts, khata and sales', async () => {
    await createStaff();

    await expect(seedDemo()).resolves.toEqual({
      products: 11,
      suppliers: 2,
      purchaseOrders: 3,
      sales: 3,
      customers: 2,
      scaleLabel: '2700101015009',
    });

    // Every unit has its own unique barcode.
    const products = await Product.find().lean();
    const barcodes = products.flatMap((product) => product.units.map((unit) => unit.barcode));
    expect(barcodes.every(Boolean)).toBe(true);
    expect(new Set(barcodes).size).toBe(barcodes.length);

    // Chicken is shop-only: 15 kg received into the shop, 1.5 kg sold.
    expect(await stockOf('Chicken', 'warehouse')).toBe(0);
    expect(await stockOf('Chicken', 'shop')).toBe(13_500);
    // 8 kg opening + 5 kg transfer - 1 kg sold (2 x 500 g) - 200 g short in the count.
    expect(await stockOf('Daal Mash', 'shop')).toBe(11_800);
    // 40 + 25 received - 5 moved.
    expect(await stockOf('Daal Mash', 'warehouse')).toBe(60_000);

    const statuses = (await PurchaseOrder.find().lean()).map((order) => order.status).sort();
    expect(statuses).toEqual(['ordered', 'received', 'received']);
    const wholesaler = await Supplier.findOne({ name: 'Karachi Wholesale Traders' }).lean();
    // Rs 15,000 opening + Rs 26,670 received - Rs 5,000 paid - Rs 80 returned.
    expect(wholesaler.balance).toBe(3_659_000);

    expect(await Sale.countDocuments({ status: 'completed' })).toBe(3);
    const credit = await Sale.aggregate([{ $group: { _id: null, total: { $sum: '$creditAmount' } } }]);
    expect(credit[0].total).toBe(85_000);
    expect(await CustomerPayment.find().lean()).toMatchObject([{ amount: 30_000 }]);
    expect(await StockBatch.countDocuments({ expiryDate: { $lt: new Date() } })).toBe(1);

    // Scale barcodes are on, with chicken and daal on the label scale.
    const { scaleBarcode } = await settingsService.getSettings();
    expect(scaleBarcode).toMatchObject({ enabled: true, prefix: '27' });
    const scaleCodes = await Product.find({ scaleCode: { $ne: null } }, 'name scaleCode').lean();
    expect(scaleCodes.map((product) => product.name).sort()).toEqual(['Chicken', 'Daal Mash']);

    // 50 kg rice with 2 kg kaat: 48 kg stocked on top of the 50 kg opening stock.
    expect(await stockOf('Chawal Basmati', 'warehouse')).toBe(98_000);

    // One of six bags opened into 50 kg of loose atta.
    const bag = await Product.findOne({ name: 'Atta 50 kg bag' }).lean();
    expect(bag.conversion.quantity).toBe(50_000);
    expect(await StockConversion.countDocuments()).toBe(1);
    expect(await stockOf('Atta 50 kg bag', 'warehouse')).toBe(5);
    expect(await stockOf('Atta', 'warehouse')).toBe(150_000);

    const [supplierReturn] = await SupplierReturn.find().lean();
    expect(supplierReturn.items).toMatchObject([{ productName: 'Biscuits', quantity: 2 }]);

    const count = await StockCount.findOne().lean();
    expect(count).toMatchObject({ status: 'completed', location: 'shop', categoryName: 'Daal & Chawal' });
    expect(count.items.filter((item) => item.variance < 0)).toMatchObject([
      { productName: 'Daal Mash', variance: -200 },
    ]);

    const owing = await Customer.find({ balance: { $gt: 0 } }).lean();
    expect(owing).toMatchObject([{ name: 'Bilal Ahmed', balance: 55_000 }]);
    expect(await Customer.countDocuments()).toBe(2);

    const { products: margins } = await reportService.margins({});
    expect(margins.find((row) => row.name === 'Cheeni').flag).toBe('low');
    const { products: dead } = await reportService.deadStock({ days: 30 });
    expect(dead.map((row) => row.name)).toContain('Ketchup 800 g');
  }, 120_000);
});
