/**
 * End-to-end check of the whole online store flow (docs/ONLINE-STORE-FLOW.md, Phase 5):
 * the real Shop365 backend and this POS backend run together, each on its own in-memory
 * MongoDB database, so no real data is touched. It drives connect -> link -> stock ->
 * customer order -> accept -> pack -> rider delivers -> POS sale, a rejected order and a
 * till sale, and prints PASS or FAIL per step.
 *
 * Usage (from backend/): node scripts/e2e-shop365.js <path to Shop365 Backend-Node>
 * The Shop365 folder needs its `npm install` done; this one needs its dev dependencies.
 */
const path = require('path');

const shopDir = process.argv[2];
const posDir = path.join(__dirname, '..');
if (!shopDir) {
  console.error('Usage: node scripts/e2e-shop365.js <path to Shop365 Backend-Node>');
  process.exit(1);
}
const shopRequire = (p) => require(path.join(shopDir, p));
const posRequire = (p) => require(path.join(posDir, p));

let failures = 0;
// Shop365 hands out an order only after it settled for a few seconds (SETTLE_MS).
const settle = () => new Promise((resolve) => setTimeout(resolve, 6000));

function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  got ${JSON.stringify(actual)} expected ${JSON.stringify(expected)}`}`);
}

(async () => {
  const { MongoMemoryReplSet } = posRequire('node_modules/mongodb-memory-server');
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const base = mongo.getUri();
  const uriFor = (db) => { const u = new URL(base); u.pathname = `/${db}`; return u.toString(); };

  // ---- Shop365, loaded first with its own environment ----
  Object.assign(process.env, {
    NODE_ENV: 'test', LOG_LEVEL: 'silent', TRUST_PROXY: '0',
    MONGODB_URI: uriFor('shop365_e2e_test'),
    JWT_SECRET: 'e2e-only-secret-long-enough-xxxxxxxx',
  });
  const shopMongoose = shopRequire('node_modules/mongoose');
  const { connectDatabase } = shopRequire('src/config/database');
  const shopApp = shopRequire('src/app');
  await connectDatabase();
  const User = shopRequire('src/modules/users/user.model');
  const Business = shopRequire('src/modules/businesses/business.model');
  const Product = shopRequire('src/modules/products/product.model');
  const Cart = shopRequire('src/modules/cart/cart.model');
  const Order = shopRequire('src/modules/orders/order.model');
  const Address = shopRequire('src/modules/addresses/address.model');
  const connectionService = shopRequire('src/modules/pos-integration/pos-connection.service');
  const orderService = shopRequire('src/modules/orders/order.service');

  const admin = await User.create({ name: 'Admin', phone_no: '03000000001', password: 'x', role: 'admin' });
  const business = await Business.create({ name: 'Madina Super Store', type: 'grocery' });
  const provider = await User.create({ name: 'Owner', phone_no: '03000000002', password: 'x', role: 'restaurant_admin', business_id: business._id });
  await connectionService.setAllowed(business._id, true, admin);
  const { key } = await connectionService.connect(business._id, provider);
  const rice = await Product.create({
    title: 'Basmati Rice', description: 'Long grain', type: 'grocery', price: 480, business_id: business._id,
    sizes: [{ name: '1 kg', price: 480 }, { name: '5 kg', price: 2300 }],
  });
  const customer = await User.create({ name: 'Bilal', phone_no: '03001234567', password: 'x', role: 'end_user' });
  await Address.create({ user_id: customer._id, is_active: true, address: 'House 12, Model Town', city: 'Lahore' }).catch(() => null);
  const shopServer = shopApp.listen(0, '127.0.0.1');
  await new Promise((resolve) => shopServer.once('listening', resolve));
  const shopUrl = `http://127.0.0.1:${shopServer.address().port}`;
  const shopStock = async () => (await Product.findById(rice._id).lean()).sizes[0].stock_quantity;

  // ---- POS, loaded second with its own environment ----
  Object.assign(process.env, {
    MONGODB_URI: uriFor('pos_e2e_test'),
    JWT_ACCESS_SECRET: 'e2e-only-pos-secret-value-long-enough-123',
    BCRYPT_ROUNDS: '4', EMAIL_TRANSPORT: 'memory',
    CORS_ORIGINS: 'http://localhost:5173', APP_URL: 'http://localhost:5173',
    RATE_LIMIT_API_MAX: '10000', RATE_LIMIT_AUTH_MAX: '10000', RATE_LIMIT_REFRESH_MAX: '10000',
  });
  const posMongoose = posRequire('node_modules/mongoose');
  const request = posRequire('node_modules/supertest');
  const { createApp } = posRequire('src/app');
  await posMongoose.connect(process.env.MONGODB_URI);
  await posMongoose.connection.syncIndexes();
  const posApp = createApp();
  const { createUserAndLogin } = posRequire('tests/helpers/auth');
  const { createProduct } = posRequire('tests/helpers/fixtures');
  const { syncOnce } = posRequire('src/services/online-sync.service');
  const { Stock } = posRequire('src/models/Stock');
  const { MoneyAccount } = posRequire('src/models/MoneyAccount');
  const { OnlineOrder } = posRequire('src/models/OnlineOrder');
  const { Sale } = posRequire('src/models/Sale');

  const owner = await createUserAndLogin(posApp, { role: 'super_admin', email: 'owner@example.com' });
  const api = (method, url, body) => {
    const call = request(posApp)[method](`/api${url}`).set('Authorization', `Bearer ${owner.accessToken}`);
    return body ? call.send(body) : call;
  };
  const posShop = async (productId) => (await Stock.findOne({ product: productId, location: 'shop' }).lean()).quantity;

  // 1. Connect
  const connected = await api('put', '/online-store', { url: shopUrl, key });
  check('1. POS connects to Shop365', [connected.status, connected.body.data?.connection?.status, connected.body.data?.connection?.business?.name], [200, 'connected', 'Madina Super Store']);

  // 2. Link: POS rice (12 kg in the shop, avg cost Rs 400/kg), its 1 kg unit -> Shop365 "1 kg"
  const product = await createProduct({ name: 'Basmati Rice', stock: { shop: 12000 }, avgCost: 40_000, salePrice: 48_000 });
  const unitId = String(product.units.find((unit) => unit.label === '1 kg')._id);
  const items = await api('get', '/online-links/shop365-products');
  const remote = items.body.data.products.find((item) => item.title === 'Basmati Rice');
  const size = remote.sizes.find((s) => s.name === '1 kg');
  const linked = await api('put', `/online-links/products/${product.id}`, {
    unitId, shop365ProductId: remote.id, shop365SizeId: size.id, title: remote.title, sizeName: size.name,
  });
  check('2. Product linked', linked.status, 200);
  check('2. Shop365 now tracks the stock of that size', (await Product.findById(rice._id).lean()).sizes[0].track_stock, true);

  // 3. Stock push
  await syncOnce({ all: true });
  check('3. Shop365 shows 12 x 1 kg', await shopStock(), 12);

  // 4. Customer orders 2 x 1 kg on Shop365 (real cart + checkout, stock taken atomically)
  await Cart.create({ user_id: customer._id, product_id: rice._id, quantity: 2, variant: { id: String(rice.sizes[0]._id), name: '1 kg', price: 480 } });
  const [placed] = await orderService.placeOrder(customer._id, { payment_method: 'cod' });
  check('4. Shop365 took 2 at checkout', await shopStock(), 10);

  // 5. POS pulls it; its 2 kg are held
  await settle();
  await syncOnce();
  const pulled = await OnlineOrder.findOne({ shop365Id: String(placed._id) }).lean();
  check('5. POS has the order as New', pulled?.status, 'pending');
  check('5. Its line is linked (2000 g held)', pulled?.items.map((i) => i.baseQuantity), [2000]);
  const catalog = await api('get', '/products/catalog');
  const inCatalog = catalog.body.data.products?.find((item) => item.id === product.id);
  check('5. Till shows 2000 g held online', inCatalog?.heldOnline, 2000);
  check('5. Shop365 still 10 (12 kg - 2 held)', await shopStock(), 10);

  // 6. Accept, then Packing, from the POS
  const accept = await api('post', `/online-orders/${pulled._id}/status`, { status: 'confirmed' });
  const pack = await api('post', `/online-orders/${pulled._id}/status`, { status: 'preparing' });
  check('6. Accept and Packing reach Shop365', [accept.status, pack.status, (await Order.findById(placed._id).lean()).status], [200, 200, 'preparing']);

  // 7. Rider picks it up and delivers it on Shop365
  for (const status of ['picked_up', 'out_for_delivery', 'delivered']) {
    await orderService.updateOrderStatus(placed._id, status);
  }
  await settle();
  await syncOnce();
  const delivered = await OnlineOrder.findById(pulled._id).lean();
  const sale = await Sale.findById(delivered.sale).lean();
  check('7. POS made an online sale', [delivered.status, sale?.channel, sale?.online?.number], ['delivered', 'online', delivered.number]);
  check('7. Sale total = order less delivery fee', sale?.total, delivered.total - delivered.deliveryFee);
  check('7. Sale cost = 2 kg x Rs 400', sale?.items[0].lineCost, 80_000);
  check('7. POS shop stock 12 kg -> 10 kg', await posShop(product._id), 10_000);
  check('7. Shop365 stays 10 (nothing held now)', await shopStock(), 10);
  const wallet = await MoneyAccount.findOne({ name: 'Shop365 online' }).lean();
  check('7. Money in "Shop365 online"', wallet?.balance, sale?.total + sale?.online.deliveryIncome);

  // 8. A second order, rejected from the POS with a reason
  await Cart.create({ user_id: customer._id, product_id: rice._id, quantity: 3, variant: { id: String(rice.sizes[0]._id), name: '1 kg', price: 480 } });
  const [second] = await orderService.placeOrder(customer._id, { payment_method: 'cod' });
  await settle();
  await syncOnce();
  const secondPos = await OnlineOrder.findOne({ shop365Id: String(second._id) }).lean();
  const reject = await api('post', `/online-orders/${secondPos._id}/status`, { status: 'cancelled', reason: 'Out of stock' });
  const secondShop = await Order.findById(second._id).lean();
  check('8. Reject reaches Shop365 with the reason', [reject.status, secondShop.status, secondShop.cancel_reason], [200, 'cancelled', 'Out of stock']);
  await settle();
  await syncOnce();
  check('8. Shop365 stock back to 10, no POS sale', [await shopStock(), await Sale.countDocuments({ channel: 'online' })], [10, 1]);

  // 9. A till sale lowers the online stock on the next cycle
  const tillSale = await api('post', '/sales', {
    clientRequestId: '11111111-1111-4111-8111-111111111111',
    items: [{ productId: product.id, unitId, count: 3 }],
    discount: 0, cashReceived: 144_000, expectedTotal: 144_000,
  });
  check('9. Till sells 3 kg', tillSale.status, 201);
  await syncOnce();
  check('9. Shop365 shows 7', await shopStock(), 7);

  // 10. Reports split
  const summary = await api('get', '/reports/sales-summary');
  check('10. Report: shop vs online sales', summary.body.data.byChannel?.map((row) => [row.channel, row.saleCount]), [['till', 1], ['online', 1]]);

  console.log(failures === 0 ? '\nALL PASSED' : `\n${failures} FAILED`);
  shopServer.close();
  await shopMongoose.disconnect();
  await posMongoose.disconnect();
  await mongo.stop();
  process.exit(failures === 0 ? 0 : 1);
})().catch((error) => { console.error(error); process.exit(1); });
