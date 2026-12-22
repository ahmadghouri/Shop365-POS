/**
 * A small stand-in for the Shop365 partner API (docs/SHOP365-AGENT-GUIDE.md section 5), for
 * tests and for trying the POS before the real Shop365 API exists.
 *
 *   node scripts/fake-shop365.js            (listens on http://localhost:5060)
 *
 * Then in the POS: Settings -> Online store, address http://localhost:5060 and the key it
 * prints. Only the endpoints the POS already uses are here; add more as the POS grows:
 * GET me, GET products, PUT products/links, PUT products/catalog, PUT stock, GET orders,
 * PUT orders/:id/status, GET riders, PUT orders/:id/rider, PUT orders/:id/send-to-platform.
 */
const http = require('node:http');

const DEFAULT_KEY = 's365pos_FakeShop_0123456789abcdefghijABCDEFGHIJ0123';
const API_PREFIX = '/api/pos/v1/';

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

const sendError = (res, status, code, message, details = {}) =>
  sendJson(res, status, { error: { code, message, details } });

const tracked = () => ({
  sku: null,
  barcode: null,
  pos_ref: null,
  track_stock: false,
  stock_quantity: null,
});

/** Two sample products: one without sizes, one with two sizes. */
function sampleProducts() {
  return [
    {
      id: '6750a1b2c3d4e5f6a7b8c901',
      title: 'Lux Soap',
      type: 'grocery',
      is_active: true,
      price_paisa: 15000,
      ...tracked(),
      sizes: [],
    },
    {
      id: '6750a1b2c3d4e5f6a7b8c902',
      title: 'Daal Mash',
      type: 'grocery',
      is_active: true,
      price_paisa: 48000,
      ...tracked(),
      sizes: [
        { id: '6750a1b2c3d4e5f6a7b8c903', name: '500 g', price_paisa: 24000, ...tracked() },
        { id: '6750a1b2c3d4e5f6a7b8c904', name: '1 kg', price_paisa: 48000, ...tracked() },
      ],
    },
  ];
}

/** The product or size a contract item names, or null. */
function findTarget(products, productId, sizeId) {
  const product = products.find((candidate) => candidate.id === productId);
  if (!product) {
    return null;
  }
  if (sizeId === null) {
    return product.sizes.length === 0 ? product : null;
  }
  return product.sizes.find((size) => size.id === sizeId) ?? null;
}

let orderSequence = 0;

/**
 * An order in the contract shape. `items` take `{ product_id, size_id, pos_ref, quantity,
 * unit_price_paisa }` and the rest is filled in.
 */
function makeOrder({ items = [], status = 'pending', at = new Date(), ...fields } = {}) {
  orderSequence += 1;
  const id = `6750a1b2c3d4e5f6a7b9${String(orderSequence).padStart(4, '0')}`;
  const lines = items.map((item, index) => ({
    id: `${id.slice(0, 20)}${String(index).padStart(4, '0')}`,
    title: 'Item',
    size_name: null,
    size_id: null,
    pos_ref: null,
    extras: [],
    ...item,
    line_total_paisa: item.unit_price_paisa * item.quantity,
  }));
  const iso = at.toISOString();
  return {
    id,
    number: `S365-${id.slice(-6).toUpperCase()}`,
    status,
    created_at: iso,
    updated_at: iso,
    customer: { name: 'Bilal', phone: '03001234567', address: 'House 12, Model Town, Lahore' },
    delivery_mode: 'platform',
    delivery_fee_paisa: 10000,
    voucher_discount_paisa: 0,
    total_paisa: lines.reduce((sum, line) => sum + line.line_total_paisa, 10000),
    payment: { method: 'cash_on_delivery' },
    items: lines,
    status_history: [{ status, at: iso }],
    cancel_reason: null,
    rider: null,
    ...fields,
  };
}

// Moves the POS may make (docs/SHOP365-AGENT-GUIDE.md 5.4).
const POS_MOVES = {
  confirmed: ['pending'],
  preparing: ['confirmed'],
  cancelled: ['pending', 'confirmed', 'preparing'],
};

/** Changes an order as Shop365 would, moving its `updated_at`. */
function moveOrder(order, status, extra = {}) {
  const at = new Date(Math.max(Date.now(), Date.parse(order.updated_at) + 1)).toISOString();
  Object.assign(order, extra, { status, updated_at: at });
  order.status_history.push({ status, at });
  return order;
}

function listOrders(state, searchParams) {
  const since = searchParams.get('updated_since');
  const afterId = searchParams.get('after_id');
  const limit = Number(searchParams.get('limit') ?? 100);
  const sorted = [...state.orders].sort(
    (a, b) => a.updated_at.localeCompare(b.updated_at) || a.id.localeCompare(b.id),
  );
  const matching = sorted.filter((order) => {
    if (!since) return true;
    if (afterId) {
      return order.updated_at > since || (order.updated_at === since && order.id > afterId);
    }
    return order.updated_at >= since;
  });
  const page = matching.slice(0, limit);
  const last = page.at(-1);
  // Nothing new: like Shop365, the cursor moves up to now (there is no settle wait here).
  const now = new Date().toISOString();
  const emptyCursor =
    !since || now > since
      ? { updated_since: now, after_id: null }
      : { updated_since: since, after_id: afterId };
  return {
    orders: page,
    next_cursor: last ? { updated_since: last.updated_at, after_id: last.id } : emptyCursor,
    has_more: matching.length > limit,
  };
}

function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null);
      } catch {
        resolve(null);
      }
    });
  });
}

function applyLinks(state, links) {
  const targets = links.map((link) => findTarget(state.products, link.product_id, link.size_id));
  const missing = targets.findIndex((target) => target === null);
  if (missing !== -1) {
    return { status: 404, code: 'PRODUCT_NOT_FOUND', details: { index: missing } };
  }
  links.forEach((link, index) => {
    const target = targets[index];
    const wasTracked = target.track_stock;
    target.pos_ref = link.pos_ref;
    target.track_stock = link.track_stock;
    if (!link.track_stock) {
      target.stock_quantity = null;
    } else if (!wasTracked) {
      target.stock_quantity = 0;
    }
  });
  return { status: 200, body: { updated: links.length } };
}

const FIRST_PULL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Quantity of one item in orders that are not cancelled and were created at or after
 * `seenUntil` (guide 5.4, the `orders_seen_until` rule).
 */
function orderedSince(state, seenUntil, productId, sizeId) {
  const since = seenUntil ?? new Date(Date.now() - FIRST_PULL_WINDOW_MS).toISOString();
  return state.orders
    .filter((order) => order.status !== 'cancelled' && order.created_at >= since)
    .flatMap((order) => order.items)
    .filter((line) => line.product_id === productId && (line.size_id ?? null) === (sizeId ?? null))
    .reduce((sum, line) => sum + line.quantity, 0);
}

function applyStock(state, body) {
  const skipped = [];
  let applied = 0;
  for (const item of body.items) {
    const target = findTarget(state.products, item.product_id, item.size_id);
    if (!target || !target.track_stock) {
      skipped.push({ product_id: item.product_id, size_id: item.size_id, code: 'ITEM_NOT_TRACKED' });
    } else {
      const ordered = orderedSince(state, body.orders_seen_until, item.product_id, item.size_id);
      target.stock_quantity = Math.max(0, item.stock_quantity - ordered);
      applied += 1;
    }
  }
  return { applied, skipped };
}

/**
 * `state` can be changed while the server runs:
 *   connection: 'allowed' | 'paused' (admin switched POS off) | 'revoked' (key replaced or removed), businessStatus: 'active' | 'inactive'.
 */
let idSequence = 0;
/** A fresh 24-hex id, like a Mongo ObjectId. */
const nextId = () => `fa4e${String((idSequence += 1)).padStart(20, '0')}`;

/** The fields Shop365 sets on an item the POS catalog sync links. */
const linkedFields = (size, current) => ({
  pos_ref: size.pos_ref,
  sku: size.sku ?? null,
  barcode: size.barcode ?? null,
  track_stock: current ? current.track_stock : true,
  stock_quantity: current ? current.stock_quantity : 0,
});

/**
 * PUT products/catalog, simplified from Shop365: makes or updates one product per
 * `pos_product_ref` (hidden when new), keeps size ids by `pos_ref`. A product made by hand
 * (`product_id`) only gets its title and linked prices changed.
 */
function applyCatalog(state, items) {
  const results = items.map((item) => {
    let product = state.products.find((candidate) => candidate.pos_product_ref === item.pos_product_ref);
    if (!product && item.product_id) {
      product = state.products.find((candidate) => candidate.id === item.product_id);
      if (!product) {
        return {
          pos_product_ref: item.pos_product_ref,
          error: { code: 'PRODUCT_NOT_FOUND', message: 'Product not found' },
        };
      }
    }
    if (!product) {
      product = {
        id: nextId(),
        type: item.type,
        is_active: false,
        managed: true,
        ...tracked(),
        sizes: [],
      };
      state.products.push(product);
      product.created = true;
    }
    product.pos_product_ref = item.pos_product_ref;
    product.title = item.title;
    if (product.managed) {
      const byRef = new Map(product.sizes.map((size) => [size.pos_ref, size]));
      const own = product.pos_ref ? { [product.pos_ref]: { ...product } } : {};
      const currentOf = (ref) => byRef.get(ref) ?? own[ref] ?? null;
      product.type = item.type;
      product.price_paisa = item.sizes[0].price_paisa;
      if (item.sizes.length === 1) {
        Object.assign(product, linkedFields(item.sizes[0], currentOf(item.sizes[0].pos_ref)));
        product.sizes = [];
      } else {
        product.sizes = item.sizes.map((size) => {
          const current = currentOf(size.pos_ref);
          return {
            id: byRef.get(size.pos_ref)?.id ?? nextId(),
            name: size.name,
            price_paisa: size.price_paisa,
            ...linkedFields(size, current),
          };
        });
        Object.assign(product, tracked());
      }
    } else {
      for (const size of item.sizes) {
        const target = product.pos_ref === size.pos_ref ? product : product.sizes.find((s) => s.pos_ref === size.pos_ref);
        if (target) target.price_paisa = size.price_paisa;
      }
    }
    if (!item.is_active) {
      product.is_active = false;
    }
    const created = Boolean(product.created);
    delete product.created;
    return {
      pos_product_ref: item.pos_product_ref,
      product_id: product.id,
      created,
      sizes: item.sizes.map((size) => {
        if (product.pos_ref === size.pos_ref) {
          return { pos_ref: size.pos_ref, size_id: null, linked: true };
        }
        const target = product.sizes.find((s) => s.pos_ref === size.pos_ref);
        return { pos_ref: size.pos_ref, size_id: target?.id ?? null, linked: Boolean(target) };
      }),
    };
  });
  return { items: results };
}

/** The shop's own riders in the contract shape (GET riders). */
function sampleRiders() {
  return [
    { id: '6750a1b2c3d4e5f6a7c00001', name: 'Asif', phone: '03001111111', is_online: true, busy: false },
    { id: '6750a1b2c3d4e5f6a7c00002', name: 'Kamran', phone: '03002222222', is_online: false, busy: false },
  ];
}

/** PUT orders/:id/rider as Shop365 does it: a "preparing" order, an online rider who is free. */
function assignRider(state, order, riderId) {
  const rider = state.riders.find((candidate) => candidate.id === riderId);
  if (order.status !== 'preparing') {
    return { error: 'Assign a rider only after the order is preparing' };
  }
  if (!rider) {
    return { error: 'Rider not found for your business' };
  }
  if (!rider.is_online) {
    return { error: `${rider.name} is offline right now. Assign another rider.` };
  }
  if (rider.busy) {
    return { error: `${rider.name} is already on a delivery. Assign another rider or wait.` };
  }
  const { id, name, phone } = rider;
  return {
    order: moveOrder(order, order.status, {
      delivery_mode: 'restaurant',
      rider: { id, name, phone, stage: 'accepted' },
    }),
  };
}

function createFakeShop365({
  key = DEFAULT_KEY,
  business = { id: '6750a1b2c3d4e5f6a7b8c9d0', name: 'Madina Super Store' },
} = {}) {
  const state = {
    connection: 'allowed',
    businessStatus: 'active',
    allowedAt: new Date().toISOString(),
    requests: [],
    // Shop365 products in the contract shape; links and stock pushes change them.
    products: sampleProducts(),
    // Bodies of PUT products/links and PUT stock, oldest first.
    linkCalls: [],
    stockPushes: [],
    // Bodies of PUT products/catalog, oldest first.
    catalogCalls: [],
    // Orders in the contract shape (makeOrder); GET orders lists them, PUT status moves them.
    orders: [],
    statusCalls: [],
    // The shop's riders (GET riders) and the rider calls made, oldest first.
    riders: sampleRiders(),
    riderCalls: [],
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://fake');
    const { pathname: path } = url;
    const body = await readJson(req);
    state.requests.push({ method: req.method, path, key: req.headers['x-pos-key'] ?? null });

    if (!path.startsWith(API_PREFIX)) {
      sendError(res, 404, 'NOT_FOUND', 'Not found');
      return;
    }
    if (req.headers['x-pos-key'] !== key || state.connection === 'revoked') {
      sendError(res, 401, 'POS_KEY_INVALID', 'Invalid POS key');
      return;
    }
    if (state.connection === 'paused') {
      sendError(res, 403, 'POS_CONNECTION_PAUSED', 'Connection paused');
      return;
    }
    if (state.businessStatus !== 'active') {
      sendError(res, 403, 'BUSINESS_INACTIVE', 'Business inactive');
      return;
    }

    const route = `${req.method} ${path.slice(API_PREFIX.length)}`;
    if (route === 'GET me') {
      sendJson(res, 200, {
        business: { ...business, status: state.businessStatus },
        connection: { status: 'allowed', allowed_at: state.allowedAt },
        server_time: new Date().toISOString(),
      });
      return;
    }
    if (route === 'GET products') {
      const page = Number(url.searchParams.get('page') ?? 1);
      const limit = Number(url.searchParams.get('limit') ?? 200);
      sendJson(res, 200, {
        products: state.products.slice((page - 1) * limit, page * limit),
        pagination: { page, limit, total: state.products.length },
      });
      return;
    }
    if (route === 'PUT products/links') {
      state.linkCalls.push(body);
      const result = applyLinks(state, body.links);
      if (result.status !== 200) {
        sendError(res, result.status, result.code, 'Product not found', result.details);
        return;
      }
      sendJson(res, 200, result.body);
      return;
    }
    if (route === 'PUT products/catalog') {
      state.catalogCalls.push(body);
      sendJson(res, 200, applyCatalog(state, body.items));
      return;
    }
    if (route === 'GET orders') {
      sendJson(res, 200, listOrders(state, url.searchParams));
      return;
    }
    const statusRoute = /^PUT orders\/([^/]+)\/status$/.exec(route);
    if (statusRoute) {
      state.statusCalls.push({ id: statusRoute[1], ...body });
      const order = state.orders.find((candidate) => candidate.id === statusRoute[1]);
      if (!order) {
        sendError(res, 404, 'ORDER_NOT_FOUND', 'Order not found');
        return;
      }
      if (!(POS_MOVES[body?.status] ?? []).includes(order.status)) {
        sendError(res, 409, 'ORDER_STATUS_NOT_ALLOWED', 'Not allowed', { current: order.status });
        return;
      }
      const extra = body.status === 'cancelled' ? { cancel_reason: body.reason } : {};
      sendJson(res, 200, moveOrder(order, body.status, extra));
      return;
    }
    if (route === 'GET riders') {
      sendJson(res, 200, { riders: state.riders });
      return;
    }
    const riderRoute = /^PUT orders\/([^/]+)\/(rider|send-to-platform)$/.exec(route);
    if (riderRoute) {
      const [, orderId, action] = riderRoute;
      state.riderCalls.push({ id: orderId, action, ...body });
      const order = state.orders.find((candidate) => candidate.id === orderId);
      if (!order) {
        sendError(res, 404, 'ORDER_NOT_FOUND', 'Order not found');
        return;
      }
      if (action === 'rider') {
        const result = assignRider(state, order, body?.rider_id);
        if (result.error) {
          sendError(res, 409, 'RIDER_NOT_ALLOWED', result.error);
          return;
        }
        sendJson(res, 200, result.order);
        return;
      }
      if (!['pending', 'confirmed', 'preparing'].includes(order.status)) {
        sendError(res, 409, 'ORDER_STATUS_NOT_ALLOWED', 'This order is already with a rider or finished');
        return;
      }
      sendJson(res, 200, moveOrder(order, order.status, { delivery_mode: 'platform', rider: null }));
      return;
    }
    if (route === 'PUT stock') {
      state.stockPushes.push(body);
      sendJson(res, 200, applyStock(state, body));
      return;
    }
    sendError(res, 404, 'NOT_FOUND', 'Not found');
  });

  return {
    key,
    business,
    state,
    server,
    /** Starts listening (port 0 = any free port) and resolves with the base URL. */
    listen: (port = 0) =>
      new Promise((resolve) => {
        server.listen(port, '127.0.0.1', () => {
          resolve(`http://127.0.0.1:${server.address().port}`);
        });
      }),
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

if (require.main === module) {
  const port = Number(process.env.FAKE_SHOP365_PORT) || 5060;
  const fake = createFakeShop365();
  fake.listen(port).then(() => {
    console.log(`Fake Shop365 on http://localhost:${port}`);
    console.log(`POS key: ${fake.key}`);
  });
}

module.exports = {
  createFakeShop365,
  sampleProducts,
  sampleRiders,
  makeOrder,
  moveOrder,
  DEFAULT_KEY,
};
