const { Category } = require('../../src/models/Category');
const { Product } = require('../../src/models/Product');
const { PurchaseOrder } = require('../../src/models/PurchaseOrder');
const { Sale } = require('../../src/models/Sale');
const { Stock } = require('../../src/models/Stock');
const { StockBatch } = require('../../src/models/StockBatch');
const { Supplier } = require('../../src/models/Supplier');
const { User } = require('../../src/models/User');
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

  it('builds a shop through the services: stock, purchases, a transfer and sales', async () => {
    await createStaff();

    await expect(seedDemo()).resolves.toEqual({
      products: 10,
      suppliers: 2,
      purchaseOrders: 3,
      sales: 2,
    });

    // Every unit has its own unique barcode.
    const products = await Product.find().lean();
    const barcodes = products.flatMap((product) => product.units.map((unit) => unit.barcode));
    expect(barcodes.every(Boolean)).toBe(true);
    expect(new Set(barcodes).size).toBe(barcodes.length);

    // Chicken is shop-only: 15 kg received into the shop, 1.5 kg sold.
    expect(await stockOf('Chicken', 'warehouse')).toBe(0);
    expect(await stockOf('Chicken', 'shop')).toBe(13_500);
    // 8 kg opening + 5 kg transfer - 1 kg sold (2 x 500 g); 40 + 25 received - 5 moved.
    expect(await stockOf('Daal Mash', 'shop')).toBe(12_000);
    expect(await stockOf('Daal Mash', 'warehouse')).toBe(60_000);

    const statuses = (await PurchaseOrder.find().lean()).map((order) => order.status).sort();
    expect(statuses).toEqual(['ordered', 'received', 'received']);
    const wholesaler = await Supplier.findOne({ name: 'Karachi Wholesale Traders' }).lean();
    // Rs 15,000 opening + Rs 12,170 received - Rs 5,000 paid.
    expect(wholesaler.balance).toBe(2_217_000);

    expect(await Sale.countDocuments({ status: 'completed' })).toBe(2);
    expect(await StockBatch.countDocuments({ expiryDate: { $lt: new Date() } })).toBe(1);
  });
});
