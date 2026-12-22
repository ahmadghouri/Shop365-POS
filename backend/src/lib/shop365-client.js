const { z } = require('zod');

// Contract: docs/SHOP365-AGENT-GUIDE.md section 5. Paths are relative to the Shop365 address.
const API_PATH = 'api/pos/v1/';

/** Error codes the POS can explain to the owner. Any other code is shown as unexpected. */
const SHOP365_ERROR_MESSAGES = Object.freeze({
  POS_KEY_INVALID: 'Shop365 did not accept this key. Make a new key on your Shop365 dashboard, under POS Connection.',
  POS_CONNECTION_PAUSED: 'The Shop365 admin has switched off POS for this shop.',
  BUSINESS_INACTIVE: 'This shop is switched off on Shop365.',
  RATE_LIMITED: 'Shop365 is busy. Try again in a minute.',
  SHOP365_UNREACHABLE: 'Shop365 could not be reached. Check the address and the internet.',
  SHOP365_TIMEOUT: 'Shop365 took too long to answer. Try again.',
  SHOP365_BAD_RESPONSE: 'This address did not answer like Shop365. Check the address.',
  SHOP365_NOT_FOUND:
    'This address has no Shop365 POS connection. Check the address, or ask Shop365 if it is live.',
  PRODUCT_NOT_FOUND:
    'This item is no longer on Shop365. Load the Shop365 products again and pick another.',
  VALIDATION_ERROR: 'Shop365 did not accept this change.',
  ORDER_NOT_FOUND: 'Shop365 has no such order for this shop.',
  PRODUCT_TAKEN: 'The Shop365 product this is linked to already mirrors another POS product.',
  POS_REF_IN_USE: 'A size of this product is linked to another Shop365 product. Unlink it first.',
  NO_SALE_SIZES: 'Add a sale unit (for example 1 kg) to this product before selling it online.',
  ORDER_STATUS_NOT_ALLOWED: 'Shop365 did not allow this change: the order has moved on.',
  RIDER_NOT_ALLOWED: 'Shop365 did not allow this rider for this order.',
  SHOP365_ERROR: 'Shop365 had a problem. Try again later.',
});

/** The code to show for a failed call: a known code, else one chosen by the HTTP status. */
function knownCode(code, status) {
  if (Object.hasOwn(SHOP365_ERROR_MESSAGES, code)) {
    return code;
  }
  return status === 404 ? 'SHOP365_NOT_FOUND' : 'SHOP365_ERROR';
}

/**
 * `code` is one of SHOP365_ERROR_MESSAGES; `remoteCode` is what Shop365 itself sent and
 * `details` its error details (an object).
 */
class Shop365Error extends Error {
  constructor(code, status = null, details = {}, remoteMessage = null) {
    const shown = knownCode(code, status);
    super(SHOP365_ERROR_MESSAGES[shown]);
    this.name = 'Shop365Error';
    this.code = shown;
    this.remoteCode = code;
    this.status = status;
    this.details = details && typeof details === 'object' ? details : {};
    // Shop365's own wording (for example "Asif is offline right now"), at most 200 characters.
    this.remoteMessage = typeof remoteMessage === 'string' ? remoteMessage.slice(0, 200) : null;
  }
}

const meResponse = z.object({
  business: z.object({
    id: z.string().min(1),
    name: z.string(),
    status: z.string(),
  }),
  connection: z.object({ status: z.string() }),
  server_time: z.string(),
});

const nullableText = z.string().nullable();
const trackedFields = {
  sku: nullableText,
  barcode: nullableText,
  pos_ref: nullableText,
  track_stock: z.boolean(),
  stock_quantity: z.number().nullable(),
};

const productsResponse = z.object({
  products: z.array(
    z.object({
      id: z.string().min(1),
      title: z.string(),
      type: z.string().nullable().optional(),
      is_active: z.boolean(),
      price_paisa: z.number().int(),
      ...trackedFields,
      sizes: z.array(
        z.object({
          id: z.string().min(1),
          name: z.string(),
          price_paisa: z.number().int(),
          ...trackedFields,
        }),
      ),
    }),
  ),
  pagination: z.object({ page: z.number(), limit: z.number(), total: z.number() }),
});

const linksResponse = z.object({ updated: z.number() });

const catalogResponse = z.object({
  items: z.array(
    z.union([
      z.object({
        pos_product_ref: z.string(),
        product_id: z.string().min(1),
        created: z.boolean(),
        sizes: z.array(
          z.object({ pos_ref: z.string(), size_id: z.string().nullable(), linked: z.boolean() }),
        ),
      }),
      z.object({
        pos_product_ref: z.string(),
        error: z.object({ code: z.string(), message: z.string() }).passthrough(),
      }),
    ]),
  ),
});

const stockResponse = z.object({
  applied: z.number(),
  skipped: z.array(
    z.object({ product_id: z.string(), size_id: z.string().nullable(), code: z.string() }),
  ),
});

const orderSchema = z.object({
  id: z.string().min(1),
  number: z.string(),
  status: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  customer: z.object({ name: z.string(), phone: z.string(), address: z.string() }),
  delivery_mode: z.string().nullable(),
  delivery_fee_paisa: z.number().int(),
  voucher_discount_paisa: z.number().int(),
  total_paisa: z.number().int(),
  payment: z.object({ method: z.string() }),
  items: z.array(
    z.object({
      id: z.string().min(1),
      product_id: z.string(),
      size_id: z.string().nullable(),
      title: z.string(),
      size_name: z.string().nullable(),
      pos_ref: z.string().nullable(),
      quantity: z.number().int(),
      unit_price_paisa: z.number().int(),
      extras: z.array(z.object({ name: z.string(), price_paisa: z.number().int() })),
      line_total_paisa: z.number().int(),
    }),
  ),
  status_history: z.array(z.object({ status: z.string(), at: z.string() })),
  cancel_reason: z.string().nullable(),
  // The rider on the order; older Shop365 versions do not send it.
  rider: z
    .object({
      id: z.string().min(1),
      name: z.string(),
      phone: z.string(),
      stage: z.string().nullable(),
    })
    .nullable()
    .default(null),
});

const ridersResponse = z.object({
  riders: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string(),
      phone: z.string(),
      is_online: z.boolean(),
      busy: z.boolean(),
    }),
  ),
});

const ordersResponse = z.object({
  orders: z.array(orderSchema),
  next_cursor: z.object({ updated_since: z.string(), after_id: z.string().nullable() }),
  has_more: z.boolean(),
});

// GET /products: at most 200 a page; 100 pages is far more than one shop sells.
const PRODUCTS_PAGE_SIZE = 200;
const MAX_PRODUCT_PAGES = 100;

/** The full URL of a contract path under the Shop365 address (which may have its own path). */
function endpointUrl(baseUrl, path) {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return new URL(`${API_PATH}${path}`, base);
}

/**
 * One call to the Shop365 partner API. Resolves with the parsed JSON body, or throws a
 * Shop365Error. Redirects are refused so the key is never sent to another address.
 */
async function shop365Request({ baseUrl, key, timeoutMs, method = 'GET', path, body }) {
  let response;
  try {
    response = await fetch(endpointUrl(baseUrl, path), {
      method,
      headers: {
        Accept: 'application/json',
        'X-Pos-Key': key,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error.name === 'TimeoutError' || error.name === 'AbortError';
    throw new Shop365Error(timedOut ? 'SHOP365_TIMEOUT' : 'SHOP365_UNREACHABLE');
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const code = data?.error?.code;
    throw new Shop365Error(
      typeof code === 'string' ? code : 'SHOP365_BAD_RESPONSE',
      response.status,
      data?.error?.details,
      data?.error?.message,
    );
  }
  if (data === null) {
    throw new Shop365Error('SHOP365_BAD_RESPONSE', response.status);
  }
  return data;
}

/** GET /me: which Shop365 business this key belongs to, if the connection is allowed. */
async function getMe(options) {
  return parseOrThrow(meResponse, await shop365Request({ ...options, path: 'me' }));
}

function parseOrThrow(schema, data) {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new Shop365Error('SHOP365_BAD_RESPONSE');
  }
  return parsed.data;
}

/** GET /products, every page: the shop's Shop365 products and sizes, for linking. */
async function listProducts(options) {
  const products = [];
  for (let page = 1; page <= MAX_PRODUCT_PAGES; page += 1) {
    const data = parseOrThrow(
      productsResponse,
      await shop365Request({ ...options, path: `products?page=${page}&limit=${PRODUCTS_PAGE_SIZE}` }),
    );
    products.push(...data.products);
    if (data.products.length < PRODUCTS_PAGE_SIZE || products.length >= data.pagination.total) {
      break;
    }
  }
  return products;
}

/** PUT /products/links: link or unlink Shop365 items, all or nothing. */
async function putLinks(options, links) {
  return parseOrThrow(
    linksResponse,
    await shop365Request({ ...options, method: 'PUT', path: 'products/links', body: { links } }),
  );
}

/** PUT /products/catalog: create or update Shop365 products from POS products, per item. */
async function putCatalog(options, items) {
  return parseOrThrow(
    catalogResponse,
    await shop365Request({ ...options, method: 'PUT', path: 'products/catalog', body: { items } }),
  );
}

/** PUT /stock: set the online stock of tracked items. */
async function putStock(options, body) {
  return parseOrThrow(
    stockResponse,
    await shop365Request({ ...options, method: 'PUT', path: 'stock', body }),
  );
}

/** GET /orders: one page of orders changed after the cursor, oldest first. */
async function listOrders(options, { updatedSince = null, afterId = null, limit = 100 } = {}) {
  const query = new URLSearchParams({ limit: String(limit) });
  if (updatedSince) {
    query.set('updated_since', updatedSince);
    if (afterId) {
      query.set('after_id', afterId);
    }
  }
  return parseOrThrow(
    ordersResponse,
    await shop365Request({ ...options, path: `orders?${query}` }),
  );
}

/** PUT /orders/:id/status: accept, pack or reject. Answers with the order. */
async function setOrderStatus(options, orderId, { status, reason }) {
  return parseOrThrow(
    orderSchema,
    await shop365Request({
      ...options,
      method: 'PUT',
      path: `orders/${encodeURIComponent(orderId)}/status`,
      body: status === 'cancelled' ? { status, reason } : { status },
    }),
  );
}

/** GET /riders: the shop's own active riders, with whether each is online and busy. */
async function listRiders(options) {
  return parseOrThrow(ridersResponse, await shop365Request({ ...options, path: 'riders' }));
}

/** PUT /orders/:id/rider: gives a "preparing" order to one of the shop's riders. */
async function assignRider(options, orderId, riderId) {
  return parseOrThrow(
    orderSchema,
    await shop365Request({
      ...options,
      method: 'PUT',
      path: `orders/${encodeURIComponent(orderId)}/rider`,
      body: { rider_id: riderId },
    }),
  );
}

/** PUT /orders/:id/send-to-platform: hands the order to the Shop365 platform riders. */
async function sendToPlatform(options, orderId) {
  return parseOrThrow(
    orderSchema,
    await shop365Request({
      ...options,
      method: 'PUT',
      path: `orders/${encodeURIComponent(orderId)}/send-to-platform`,
      body: {},
    }),
  );
}

module.exports = {
  Shop365Error,
  SHOP365_ERROR_MESSAGES,
  endpointUrl,
  shop365Request,
  getMe,
  listProducts,
  putLinks,
  putCatalog,
  putStock,
  listOrders,
  setOrderStatus,
  listRiders,
  assignRider,
  sendToPlatform,
};
