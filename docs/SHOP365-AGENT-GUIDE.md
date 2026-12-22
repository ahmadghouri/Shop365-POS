# Shop365 side of the Grocery POS integration: agent guide

This file is written for a coding agent (or developer) working in the **Shop365
repository** who has **only the Shop365 code and this file**. It is self-contained.
For the whole picture in plain words (connect, stock, orders, printing, money), see
[ONLINE-STORE-FLOW.md](ONLINE-STORE-FLOW.md); hand both files to the Shop365 developer.

The POS side of `GET /me` (Phase 1) is built and tested against a fake Shop365
(`backend/scripts/fake-shop365.js` in the POS repo), so build `GET /me` first and connect a
real POS to it.

- It is the **single source of truth for the POS ↔ Shop365 API contract** (section 5).
  The Grocery POS is being built against exactly this contract right now. Do not rename,
  drop or retype any field, path, status or error code in section 5.
- Every Shop365 file path, function and line number below was checked by reading the
  Shop365 code (branch with last commit `2540af7`). Line numbers drift; search for the
  function name if a line does not match.
- Paths are relative to the Shop365 repo root (`Backend-Node/`, `Frontend/`, `mobile/`,
  `rider-app/`). The `Backend/` folder is the old Laravel code: do not touch it.

---

## 1. Purpose

1. A grocery shop runs the Grocery POS on a PC in the shop and sells on Shop365 as a
   provider (`Business`).
2. The Shop365 super admin only switches POS on or off per provider. The provider
   (`restaurant_admin`) makes, replaces and removes its own key on its own dashboard
   (POS Connection page).
3. The POS owns the stock: it pushes how many of each linked item Shop365 may sell, and
   Shop365 never sells more than that.
4. Shop365 online orders for that provider appear in the POS, where the shop manager
   accepts, packs or rejects them; delivered orders become POS sales.
5. Shop365 keeps its own prices, delivery flow, riders and notifications exactly as today.

## 2. How the two systems talk

- The POS sits on a shop's local network with no public address. **Shop365 never calls
  the POS.** The POS starts every request: it pulls orders, pushes stock and pushes
  order status changes, every 20-30 seconds or right after a change.
- All POS calls go to a new partner API on Shop365: base path **`/api/pos/v1`**,
  authenticated by a per-business key in the header **`X-Pos-Key`**.
- If the shop's internet is down, the POS simply catches up later (cursor for orders,
  absolute values for stock, idempotent `sync_id` for stock pushes).
- Nothing in Shop365 needs to know the POS address, and no webhook, socket or push is
  sent to the POS.

```
POS (shop PC)                                   Shop365 (cloud)
─────────────                                   ───────────────
GET  /api/pos/v1/me               ───────────▶  which business is this key? still allowed?
GET  /api/pos/v1/products         ───────────▶  the shop's products and sizes, for linking
PUT  /api/pos/v1/products/links   ───────────▶  link / unlink items, switch stock tracking
PUT  /api/pos/v1/stock            ───────────▶  set online stock of linked items
GET  /api/pos/v1/orders           ───────────▶  orders changed since the cursor
PUT  /api/pos/v1/orders/:id/status ──────────▶  Accept / Packing / Reject (cancel)
GET  /api/pos/v1/riders           ───────────▶  the shop's own riders (online, busy)
PUT  /api/pos/v1/orders/:id/rider ───────────▶  give a packing order to a shop rider
PUT  /api/pos/v1/orders/:id/send-to-platform ▶  hand the order to Shop365 riders
```

## 3. Decisions D1-D7 (final)

The owner accepted these. They are final for v1; do not reopen them.

| # | Question | Final decision |
|---|---|---|
| D1 | Online orders take stock from | the POS **shop** stock (not the warehouse). Shop365 only sees the number the POS pushes. |
| D2 | Prices | Changed 2026-12-17 by the owner: for products the POS sends with `PUT /products/catalog`, the **POS controls the name, sizes and prices**; Shop365 keeps photos, descriptions and discounts. Products the shop made by hand and only links keep their own prices, except linked sizes, whose price follows the POS once the POS sends that product. |
| D3 | Walk-in buffer | handled in the POS (per product, default 0). Shop365 just receives the resulting number. |
| D4 | Delivery | unchanged. Shop365 riders or the shop's own riders, exactly as today. |
| D5 | Missing item | v1: the POS manager **rejects (cancels)** the order with a reason. Partial edits of an order are a later phase. |
| D6 | One POS ↔ how many Shop365 shops | **one** `Business` per POS, and one key per `Business`. |
| D7 | Shop365 security fixes first | **required**: Phase 0 (section 6.1) must ship before the partner API goes live. |

## 4. Shop365 today (verified facts that matter here)

| Topic | Where | What it does today |
|---|---|---|
| Stack | `Backend-Node/package.json` | Node 22, Express 5, Mongoose 9, zod 4, pino, socket.io, jest (installed, unused). **npm** with `package-lock.json`. No `test` script, no tests, no `supertest`, no `helmet`, no rate limiter. |
| App setup | `Backend-Node/src/app.js` | `cors` (line 13), `morgan('dev')`, `express.json({ limit: '50mb' })` (line 15), all modules mounted under `/api` (lines 29-50), `/api/admin` (53), `/api/restaurantAdmin` (56, 60), `/api/rider` (61), then `notFoundHandler`, `errorHandler`. |
| Env | `Backend-Node/src/config/env.js` | `required()` / `optional()` helpers; `JWT_EXPIRES_IN` default `'9999d'` (line 20). The committed `.env` also sets it to `9999d`. |
| CORS bug | `Backend-Node/src/app.js` line 6 | `const corsOptions = require('./config/cors')` but `config/cors.js` exports `{ corsOptions }`, so `cors()` gets the wrong object and runs with defaults (any origin). |
| Auth | `src/middleware/auth.middleware.js` | `authenticate`: Bearer JWT + `LoginSession` check, sets `req.user`. |
| Roles | `src/middleware/role.middleware.js` | `requireAdmin` (role `admin`), `requireRestaurantAdmin` (`restaurant_admin` or `admin`). Wrong role answers **401**, not 403. A provider user has `User.business_id`. |
| Errors | `src/middleware/error.middleware.js` | Any error with `statusCode` → `{ message }`. CastError → 400, duplicate key → 409, Mongoose validation → 422, else 500. `src/common/errors/index.js` has `AppError` classes but nothing uses them; code throws `Object.assign(new Error(msg), { statusCode })`. |
| Validation | `src/middleware/validation.middleware.js` | `validate(schema, source)` with zod; failure → **422** `{ message: 'Validation failed', errors }`. Only `auth.routes.js` uses it. |
| Responses | `src/utils/api-response.js` | `successResponse(res, data, message)` → `{ status: true, message, data }`. |
| Business | `src/modules/businesses/business.model.js` | `name, type, category_id, image, opening_time, closing_time, discount, minimum_order, delivery_fee, delivery_time, status ('active'/'inactive'), parent_id, location, rider_radius_km`, timestamps. Public `GET /api/business` returns raw documents through an aggregation, and `users/admin.controller.js getAdmins` `$lookup`s businesses: **any field you put on Business is exposed** (aggregations ignore `select: false`). |
| Product | `src/modules/products/product.model.js` | `title, description, type, price (rupees), image, business_id, discount, discount_type, status (Boolean, the provider's "In stock" switch), is_active (visible), sizes [{ name, price }], extras [{ name, price }], prescription_id, deleted_at`, timestamps. No SKU, barcode or stock. Sizes and extras get an `_id` from Mongoose. |
| Size `_id` instability | `src/modules/products/product.controller.js` `update` (line 101) + `normalizeProductOptions` (line 12) | The provider edit screen sends sizes as `{ name, price }` without `_id` (`Frontend/src/pages/RestaurantAdmin/RestaurantAdminDashboard.vue` around lines 1024 and 1056-1075). `normalizeProductOptions` keeps only `{ name, price }` and `Object.assign(product, data)` replaces the array, so **every product edit gives every size a new `_id`**. Links by `size_id` would break. Fixed in 6.2. |
| Order | `src/modules/orders/order.model.js` | `user_id, rider_id, total_price (rupees), delivery_fee, status, voucher_id, delivery_mode ('restaurant'/'platform'/null), rider_cancel, address_id, estimated_delivery_at, delivered_at, rider_stage, rider_accepted_at, cash_collected, rider_earning, rider_silent_at, status_history [{ status, at }]`, `timestamps: true`. **No `business_id`, no order number, no voucher discount amount, no cancel reason.** Since commit `85f1350` it has `payment_method` (`cod`, `jazzcash`, `meezan`, default `cod`) and `payment_screenshot` (proof of an online transfer). |
| OrderItem | `src/modules/orders/order-item.model.js` | `order_id, product_id, price (unit price after discount + extras), quantity, variant { id, name, price }, extras [{ id, name, price }]`. `variant.id` **already holds the chosen size `_id` as a string** (`pricing.js resolveOptions`, line 48). |
| Statuses | `src/common/enums/index.js` | `pending, confirmed, preparing, picked_up, out_for_delivery, delivered, cancelled`. |
| Place order | `src/modules/orders/order.service.js` `placeOrder` (line 101) | Loads cart, groups items by business (`groups[bid]`, lines 117-126), validates vouchers, prices lines from the product (lines 178-186), Pass 1 checks minimum order (190-200), Pass 2 creates **one Order per business** (203-273) with `voucherDiscount` computed but not stored, inserts OrderItems, notifies the shop (`notifyBusinessStaff`) and riders, deletes used cart rows, notifies the customer. No transactions. No quantity validation. |
| Status change | `order.service.js` `updateOrderStatus(orderId, status)` (line 469) | `findByIdAndUpdate` with `$push status_history`, ETA, `delivered_at`; settles `rider_cancel` on cancel; `emitToBusinessStaff(..., 'order_updated')`, rider refresh/alert, `notifyUser` with a message per status. **No check of the previous status.** |
| Who calls it | `order.controller.js updateStatus` (line 135, route `PUT /api/orders/:id/status`, provider or admin); `admin.controller.js adminCancelOrder` (line 405, route `PUT /api/admin/orders/:id/cancel`) | These are the **only** two ways an order becomes `cancelled`. Customers cannot cancel in Shop365 today. |
| Rider status | `src/modules/riders/rider.controller.js riderUpdateStatus` (line 874) | Own guarded `Order.findOneAndUpdate` (around line 985). Riders may claim and pick up an order while it is still `pending` (`BEFORE_PICKUP` line 46 includes `pending`), so an order can go `pending → picked_up` without being confirmed. |
| Rider drop | `rider.controller.js riderCancelDelivery` (line 763) | After pickup, a dropped delivery moves the order **back** to `preparing` (around line 827). |
| Background writes | `src/services/rider-watch.job.js` line 51, `riderUpdateLocation` (around line 1123) | Set/clear `rider_silent_at` with `updateOne`/`updateMany`, which also moves `updatedAt`. |
| Notifications | `src/services/socket.service.js` | `notifyUser`, `notifyBusinessStaff(businessIds, payload)`, `emitToBusinessStaff(businessIds, event, payload)`, `refreshRider`, `alertRider`, `refreshPlatformPool`, `alertPlatformRiders`. |
| Cart | `src/modules/cart/cart.controller.js` `addToCart` (line 10), `updateQuantity` (line 78) | Quantity is `Number(quantity) \|\| 1` with no integer or sign check; `updateQuantity` stores `req.body.quantity` as is. |
| Former "POS" module | `src/modules/pos-products/` (removed 2026-12-17) | An unrelated legacy ERP product import (`POS_PRODUCTS_URL`), with the admin "POS Products" page. Removed because it is not used; the POS module is `pos-integration`. |
| CI | `.github/workflows/backend-node-ci.yml` | Only starts the server for 10 s against a `mongo:7` service (standalone, **no transactions**). It does not run tests. |
| Deploy | `deploy.sh` | `npm install` + `pm2 restart shoptest` (one process) + nginx reload. |

## 5. API contract v1 (single source of truth)

Base path: **`/api/pos/v1`**. JSON only (`Content-Type: application/json`). HTTPS only in
production (plain HTTP is fine on localhost for testing).

### 5.1 Authentication

- Header **`X-Pos-Key: <key>`** on every request. Never in the URL or the body.
- Key format: **`s365pos_<prefix>_<secret>`**, where `<prefix>` is 8 base62 characters and
  `<secret>` is 32 or more base62 characters (`[0-9A-Za-z]`), from a cryptographically
  secure random source. Example shape: `s365pos_Ab3dE6gH_q8W...` (do not hard-code keys).
- Storage: the **prefix is stored in clear** (to find the record); the full key is stored
  only as a **`sha256` hex hash**. The check compares hashes with
  `crypto.timingSafeEqual`. The full key is shown to the admin exactly once.
- A key identifies exactly **one `Business`**. Every endpoint is scoped to that business;
  ids of products, sizes or orders of another business behave as "not found" (404).
- Auth failures:

| HTTP | `error.code` | When |
|---|---|---|
| 401 | `POS_KEY_INVALID` | header missing, malformed, unknown prefix, hash mismatch, no key (never connected or disconnected), or an old key after New key |
| 403 | `POS_CONNECTION_PAUSED` | the admin switched POS off for this business (`allowed: false`); the key is kept and works again when switched on |
| 403 | `BUSINESS_INACTIVE` | `Business.status` is `inactive` |
| 429 | `RATE_LIMITED` | more than **120 requests per minute per key** (also send a `Retry-After` header in seconds) |

- Order of checks: key valid (401) → POS switched off (403) → business inactive (403).
- Every successful request updates the connection's `last_seen_at`, **at most once a
  minute** (conditional update, so it is not a write per request).

### 5.2 Conventions

- **Money: integer paisa** in this API, in fields ending `_paisa`. Shop365 stores rupees as
  `Number`; convert with `Math.round(rupees * 100)` (and `paisa / 100` if ever needed). No
  floats cross the boundary.
- **Quantities are whole sellable items** (a pack, or one size such as "1 kg"), never grams.
  Integers only.
- **Timestamps:** ISO 8601 UTC strings with milliseconds, `Date.prototype.toISOString()`
  (for example `2026-12-06T10:04:30.123Z`). Inputs are parsed with `new Date(value)` and
  must be valid.
- **Ids:** Mongo ObjectId strings (24 hex characters).
- **Success bodies** are exactly the shapes below. Do **not** wrap them in Shop365's usual
  `{ status, message, data }`.
- **Error body** (every non-2xx response under `/api/pos/v1`):
  ```json
  { "error": { "code": "SOME_CODE", "message": "Human text", "details": {} } }
  ```
  `details` is always an object (empty when there is nothing to add).

### 5.3 All error codes

| HTTP | `error.code` | Where | `details` |
|---|---|---|---|
| 400 | `VALIDATION_ERROR` | any endpoint: bad JSON, bad query, unknown or missing field, wrong type, limit exceeded | `{ "issues": [ { "path": "links.3.product_id", "message": "Invalid id" } ] }` |
| 401 | `POS_KEY_INVALID` | any | `{}` |
| 403 | `POS_CONNECTION_PAUSED` | any | `{}` |
| 403 | `BUSINESS_INACTIVE` | any | `{}` |
| 404 | `PRODUCT_NOT_FOUND` | `PUT /products/links`: a `product_id` or `size_id` that does not exist, is deleted, or belongs to another business | `{ "index": 3, "product_id": "…", "size_id": "…" }` |
| 404 | `ORDER_NOT_FOUND` | `PUT /orders/:id/status`, `/rider`, `/send-to-platform`: unknown id, invalid id, or another business's order | `{}` |
| 404 | `NOT_FOUND` | unknown path or method under `/api/pos/v1` | `{}` |
| 409 | `ORDER_STATUS_NOT_ALLOWED` | `PUT /orders/:id/status`: move not allowed from the current status; `PUT /orders/:id/send-to-platform`: order already with a rider or finished | `{ "current": "picked_up" }` (status only) |
| 409 | `RIDER_NOT_ALLOWED` | `PUT /orders/:id/rider`: order not `preparing`, rider not of this shop, inactive, offline or on another delivery, or a platform rider already took it. `message` says which, in words the POS shows as is | `{}` |
| 413 | `PAYLOAD_TOO_LARGE` | body over 1 MB | `{}` |
| 429 | `RATE_LIMITED` | any | `{ "retry_after_seconds": 12 }` |
| 500 | `INTERNAL_ERROR` | unexpected server error (log it; never leak stack traces) | `{}` |

The POS treats unknown codes by HTTP status, but use exactly these codes.

### 5.4 Endpoints

#### `GET /me`

Checks the key. Response **200**:
```json
{ "business": { "id": "…", "name": "Madina Super Store", "status": "active" },
  "connection": { "status": "allowed", "allowed_at": "2026-12-06T10:00:00.000Z" },
  "server_time": "2026-12-06T10:05:00.000Z" }
```
- `connection.status` is always `"allowed"` in a 200 (switched off gives 403, no key 401).
- `allowed_at` is when the admin first switched POS on for this business.

#### `GET /products?page=1&limit=200`

The business's products for linking: `business_id` = the key's business,
`deleted_at: null`, `type` not `easy_buy` (same rule as the provider's own product list),
sorted by `_id` ascending so pages are stable.
- `page`: integer ≥ 1, default 1. `limit`: integer 1-200, default 200. Anything else → 400.

Response **200**:
```json
{ "products": [
    { "id": "…", "title": "Daal Mash", "type": "grocery", "is_active": true,
      "price_paisa": 48000, "sku": null, "barcode": null, "pos_ref": null,
      "track_stock": false, "stock_quantity": null,
      "sizes": [ { "id": "…", "name": "500 g", "price_paisa": 24000,
                   "sku": null, "barcode": null, "pos_ref": null,
                   "track_stock": false, "stock_quantity": null } ] }
  ],
  "pagination": { "page": 1, "limit": 200, "total": 312 } }
```
- `price_paisa` is the list price (`Product.price` / `size.price`) **before** discount.
- `is_active` is `Product.is_active`.
- Missing values are `null`, never omitted. `sizes` is `[]` for a product without sizes.
- `stock_quantity` is `null` when `track_stock` is false.

#### `PUT /products/links`

Link or unlink items. Body (**1 to 500** items):
```json
{ "links": [
    { "product_id": "…", "size_id": null, "pos_ref": "posProduct:unit",
      "sku": "DAAL-1KG", "barcode": "2000000000039", "track_stock": true },
    { "product_id": "…", "size_id": "…", "pos_ref": null, "track_stock": false }
  ] }
```
Field rules:
- `product_id`: ObjectId, required.
- `size_id`: ObjectId or `null`, required. `null` means the product itself and is only
  valid for a product **without sizes**; for a product with sizes it must name one of its
  sizes (otherwise 400 `VALIDATION_ERROR`).
- `pos_ref`: string 1-200 characters, or `null`. Opaque to Shop365; store and return it.
- `sku`, `barcode`: optional; string up to 64 characters, or `null`. **Omitted → unchanged;
  `null` → cleared.**
- `track_stock`: boolean, required. `true` requires a non-null `pos_ref`.
- The same `(product_id, size_id)` twice in one request → 400.

Effects:
- **Link** (`track_stock: true`): store `pos_ref` (and `sku`/`barcode` if sent), set
  `track_stock: true`. If the item was not tracked before, set `stock_quantity: 0` (out of
  stock until the POS's first `PUT /stock`, which it sends right after linking). If it was
  already tracked, keep the current `stock_quantity`.
- **Unlink** (`pos_ref: null, track_stock: false`): clear `pos_ref`, set
  `track_stock: false`, clear `stock_quantity` (`null`). The item sells as before
  (untracked).
- `pos_ref` set with `track_stock: false`: linked but not stock-tracked; `stock_quantity`
  cleared.
- **All-or-nothing:** validate every item first; if any is invalid, change nothing.
  Response **200** `{ "updated": 2 }` (number of items in the request that were applied).
  400 `VALIDATION_ERROR` with per-item `issues`; 404 `PRODUCT_NOT_FOUND` with the first bad
  item's `index`.

#### `PUT /products/catalog`

Added 2026-12-17. Creates or updates the shop's products from POS products the online
manager ticked. Each item is handled on its own: one bad item never fails the others, so
the answer is always **200** with one result per item, in order.

Body:

```json
{
  "items": [
    {
      "pos_product_ref": "6761...",
      "product_id": null,
      "title": "Atta",
      "type": "Flour",
      "is_active": true,
      "sizes": [
        { "pos_ref": "6761...:6762...", "name": "1 kg", "price_paisa": 15000, "barcode": "2000000000015" },
        { "pos_ref": "6761...:6763...", "name": "500 g", "price_paisa": 7600 }
      ]
    }
  ]
}
```

- `pos_product_ref` (1-200): the POS product. One Shop365 product per value and business
  (unique index on `business_id + pos_product_ref`).
- `product_id` (optional, nullable): a product the shop made by hand that the POS already
  links to. Used only when no product has this `pos_product_ref` yet.
- `title` (1-200), `type` (1-100, the POS category name), `is_active` (false when the POS
  stopped selling it online), `sizes` (1-20; `pos_ref` unique, `name` 1-60, `price_paisa`
  0-1,000,000,000 whole paisa, `sku` / `barcode` optional, up to 64).

What Shop365 does:

1. **New product** (no product with this `pos_product_ref`, no `product_id`): creates it
   with `title`, `description` = `title`, `type`, `price` (first size), `is_active: false`
   (hidden until the shop adds a photo and switches it on), `pos_managed: true`. One size
   becomes the product itself (`pos_ref` on the product, no sizes); more sizes become sizes.
   Every POS item is linked (`track_stock: true`, `stock_quantity: 0` until the next
   `PUT /stock`).
2. **Product the POS manages** (`pos_managed`): sets `title`, `type`, `price` and the sizes.
   Sizes are matched by `pos_ref` and keep their id and stock; new POS sizes are added out
   of stock; POS sizes no longer sent are removed; sizes the shop added by hand (no
   `pos_ref`) stay. Photo, description and discount are never touched.
3. **Product made by hand** (`product_id`, `pos_managed: false`): takes the
   `pos_product_ref`, sets `title`, and sets the price of each size (or the product) whose
   `pos_ref` matches. Its type and sizes do not change.
4. `is_active: false` hides the product and marks `pos_hidden: true`; `is_active: true`
   shows it again only when the POS hid it (`pos_hidden`). A new product is never shown by
   the POS.

Response **200**:

```json
{
  "items": [
    {
      "pos_product_ref": "6761...",
      "product_id": "6764...",
      "created": true,
      "sizes": [
        { "pos_ref": "6761...:6762...", "size_id": "6765...", "linked": true },
        { "pos_ref": "6761...:6763...", "size_id": "6766...", "linked": true }
      ]
    },
    {
      "pos_product_ref": "6767...",
      "error": { "code": "POS_REF_IN_USE", "message": "A size is linked to another product", "product_id": "6768..." }
    }
  ]
}
```

`size_id` is null when the product itself is the item. `linked: false` means the size is
not on that product (only for a product made by hand). Item error codes:
`PRODUCT_NOT_FOUND` (`product_id` is not a product of this business), `PRODUCT_TAKEN`
(that product already mirrors another POS product), `POS_REF_IN_USE` (a `pos_ref` is on
another product of this business). A bad body is **400** `VALIDATION_ERROR` as everywhere.

#### `PUT /stock`

Set online stock. Body (**0 to 1000** items):
```json
{ "sync_id": "8b9d…uuid", "orders_seen_until": "2026-12-06T10:04:30.000Z", "items": [
    { "product_id": "…", "size_id": null, "stock_quantity": 12 },
    { "product_id": "…", "size_id": "…", "stock_quantity": 0 } ] }
```
Field rules:
- `sync_id`: string 1-100 characters (the POS sends a UUID), required.
- `orders_seen_until`: ISO timestamp or `null` (the POS sends `null` before its first order
  pull). A missing key is treated as `null`.
- `items[].product_id`: ObjectId; `items[].size_id`: ObjectId or `null`;
  `items[].stock_quantity`: integer 0 to 1,000,000. The same `(product_id, size_id)` twice
  → 400.

Effects:
- It **sets** (does not add) `stock_quantity`, only for items that are currently
  `track_stock: true` in this business. Every other item (not linked, not tracked, unknown
  id, deleted product, size removed, another business's product) is listed in `skipped`
  with code `ITEM_NOT_TRACKED`; the rest are still applied (not all-or-nothing).
- **`orders_seen_until` rule.** It is the `updated_since` value of the POS's order cursor:
  the POS has already counted every order created up to that time. For each applied item
  Shop365 stores
  `max(0, stock_quantity − Q)`, where `Q` is the total quantity of that item (same
  `product_id` and same size, `OrderItem.variant.id`, or no variant for `size_id: null`)
  in **this business's orders that are not `cancelled` and were created at or after
  `orders_seen_until`**. When `orders_seen_until` is `null`, use "now minus 7 days" (the
  first-pull window). This way an order placed between the POS's last pull and this push is
  never sold twice. The POS sends a number that already holds only the orders placed
  **before** `orders_seen_until`, so an order created exactly at it is not taken off twice.
- **Idempotent by `sync_id`:** the same `sync_id` for the same business within 24 hours
  returns the first response without applying anything again.
- Response **200**:
  ```json
  { "applied": 2, "skipped": [ { "product_id": "…", "size_id": null, "code": "ITEM_NOT_TRACKED" } ] }
  ```
  `skipped` is `[]` when nothing was skipped.

#### `GET /orders?updated_since=<ISO>&after_id=<id>&limit=100`

Orders of this business whose `updatedAt` moved after the cursor, **oldest first**, sorted
by `(updated_at, id)` ascending.
- `updated_since`: ISO timestamp, optional. **Omitted (first sync): orders updated in the
  last 7 days.**
- `after_id`: ObjectId, optional, only together with `updated_since`.
- `limit`: integer 1-100, default 100.
- Cursor rule: with `updated_since` and `after_id`, return orders where
  `updatedAt > updated_since`, or `updatedAt == updated_since` and `_id > after_id`. With
  only `updated_since`, return `updatedAt >= updated_since`. The POS de-duplicates by order
  `id`, so seeing an order again is harmless; **missing one is not**.
- Settle window: only return orders with `updatedAt <= server now − 5 seconds`, so a write
  that is still in flight is never skipped by the cursor.

Response **200**:
```json
{ "orders": [
    { "id": "…", "number": "S365-104233", "status": "pending",
      "created_at": "…", "updated_at": "…",
      "customer": { "name": "Bilal", "phone": "03xx…", "address": "House 12, …" },
      "delivery_mode": "platform", "delivery_fee_paisa": 10000,
      "voucher_discount_paisa": 0, "total_paisa": 129000,
      "payment": { "method": "cash_on_delivery" },
      "items": [
        { "id": "…", "product_id": "…", "size_id": "…", "title": "Daal Mash",
          "size_name": "1 kg", "pos_ref": "posProduct:unit", "quantity": 2,
          "unit_price_paisa": 48000, "extras": [ { "name": "…", "price_paisa": 0 } ],
          "line_total_paisa": 96000 } ],
      "status_history": [ { "status": "pending", "at": "…" } ],
      "cancel_reason": null,
      "rider": null } ],
  "next_cursor": { "updated_since": "…", "after_id": "…" }, "has_more": false }
```
Field mapping:
- `id`: `Order._id`. `number`: `"S365-" + last 6 characters of the id, upper case` (the same
  `#XXXXXX` the customer and shop already see in notifications).
- `status`: the raw Shop365 status (any of the seven).
- `created_at` / `updated_at`: `Order.createdAt` / `Order.updatedAt`.
- `customer.name` / `customer.phone`: `User.name` / `User.phone_no` of `Order.user_id`.
  `customer.address`: the checkout address (`Order.address_id` → `Address`: `address`,
  `street`, `area`, `city` joined with `", "`, empties dropped), else the user's own
  `address` / `street` / `area` / `city`; `""` if none.
- `delivery_mode`: `Order.delivery_mode`; `null` on old orders becomes `"platform"`.
- `delivery_fee_paisa`, `total_paisa`: from `Order.delivery_fee`, `Order.total_price`.
  `total_paisa` is the amount the customer pays and is the truth; line totals may differ
  from it by rounding.
- `voucher_discount_paisa`: from the new `Order.voucher_discount` (6.2); for old orders
  `max(0, sum of item lines + delivery_fee − total_price)`.
- `payment.method`: from `Order.payment_method`: `cod` (or no value, on old orders) →
  `"cash_on_delivery"`, `jazzcash` → `"jazzcash"`, `meezan` → `"meezan_bank"`. The POS
  uses it to choose the account the money goes to. A method added to Shop365 later needs a
  new value here first; until then send it as its own lower-case name.
- `items[]`: one per `OrderItem`. `id`: `OrderItem._id`. `product_id`. `size_id`:
  `variant.id` if it is a valid ObjectId, else `null`. `title`: the product's current
  title (or `""` if the product was deleted). `size_name`: `variant.name` or `null`.
  `pos_ref`: the **current** `pos_ref` of that product or size, or `null`.
  `quantity`: `OrderItem.quantity`. `unit_price_paisa`: `Math.round(OrderItem.price * 100)`
  (after discount, extras included). `extras`: `[{ name, price_paisa }]` from
  `OrderItem.extras` (`[]` if none). `line_total_paisa`: `unit_price_paisa * quantity`.
- `status_history`: `Order.status_history` as `[{ status, at }]`.
- `cancel_reason`: the new `Order.cancel_reason` or `null`.
- `rider` (added 2026-12-16): `null` when `Order.rider_id` is empty, else
  `{ "id", "name", "phone", "stage" }` from the `Rider` (`name`, `phone_no`) and
  `Order.rider_stage` (`accepted`, `at_shop` or `null`). The shop's own riders and platform
  riders both show here. The POS treats a missing field as `null`.
- `next_cursor`: the `(updated_at, id)` of the last order in this page. If the page is
  empty: `{ "updated_since": <now − 5 s>, "after_id": null }` when that is later than the
  request's `updated_since` (or there was none), otherwise the request's own cursor
  echoed back. Never `null`.
- `has_more`: `true` if more orders match after this page (query `limit + 1` rows).
- The POS keeps `next_cursor` and calls again while `has_more` is `true`.

#### `PUT /orders/:id/status`

Body:
```json
{ "status": "confirmed" }
{ "status": "preparing" }
{ "status": "cancelled", "reason": "Out of stock" }
```
- `status`: one of `confirmed`, `preparing`, `cancelled`. `reason`: required for
  `cancelled`, 1-200 characters after trimming; optional and ignored for the others.
- Allowed moves from the POS:

| From | To |
|---|---|
| `pending` | `confirmed` |
| `confirmed` | `preparing` |
| `pending`, `confirmed`, `preparing` | `cancelled` |

- Anything else (including the same status again) → **409 `ORDER_STATUS_NOT_ALLOWED`**
  with `details.current` = the order's current status. (The POS uses `details.current` to
  see that a retried request already took effect.)
- The check and the write must be **one atomic update** guarded by the allowed "from"
  statuses, so a rider changing the order at the same moment cannot be overwritten.
- It must go through the **existing status-change code** (`orderService.updateOrderStatus`)
  so customers, shop staff and riders get the same notifications as when the provider
  changes the status in Shop365. On `cancelled`, store `reason` in `Order.cancel_reason`
  and put tracked stock back once (6.4).
- Response **200**: the order in exactly the same shape as one element of `GET /orders`
  `orders`.

#### `GET /riders` (added 2026-12-16)

The shop's own riders (`Rider.business_id` = this business, `status: active`, not deleted),
sorted by name. Response **200**:
```json
{ "riders": [ { "id": "…", "name": "Asif", "phone": "03xx…", "is_online": true, "busy": false } ] }
```
- `is_online`: `Rider.is_online` (`true` when not set).
- `busy`: the rider is on another order whose status is `pending`, `confirmed`,
  `preparing`, `picked_up` or `out_for_delivery`.

#### `PUT /orders/:id/rider` (added 2026-12-16)

Body: `{ "rider_id": "<Rider id>" }`. Gives a `preparing` order to one of the shop's own
riders through the **existing** `orderService.assignRider` (same rules, notifications and
rider alert as the provider panel). Refusals → **409 `RIDER_NOT_ALLOWED`** with the reason
in `message` (for example `"Asif is offline right now. Assign another rider."`). Response
**200**: the order, same shape as `GET /orders`.

#### `PUT /orders/:id/send-to-platform` (added 2026-12-16)

No body. Hands an order that is `pending`, `confirmed` or `preparing` to the Shop365
platform riders through the existing `orderService.sendToPlatform` (`delivery_mode` becomes
`platform`, the shop's own rider is taken off). Otherwise → **409
`ORDER_STATUS_NOT_ALLOWED`**. Response **200**: the order, same shape as `GET /orders`.

### 5.5 What the POS will see in practice (not errors)

- Statuses can arrive in any order the Shop365 flow allows: a rider may pick up a
  `pending` order (`pending → picked_up` without `confirmed`), and a rider who drops a
  delivery after pickup moves it **back** to `preparing`.
- An order may come again in `GET /orders` without a visible change (rider location
  bookkeeping moves `updated_at`).
- `delivered` and `cancelled` are final.

### 5.6 Limits at a glance

| Thing | Limit |
|---|---|
| Requests | 120 per minute per key |
| Body size | 1 MB |
| `GET /products` `limit` | 1-200, default 200 |
| `PUT /products/links` | 1-500 links |
| `PUT /products/catalog` | 1-100 items, 1-20 sizes each |
| `PUT /stock` | 0-1000 items; `stock_quantity` 0-1,000,000 |
| `GET /orders` `limit` | 1-100, default 100; first sync = last 7 days |
| `reason` | 1-200 characters |
| `sync_id` | 1-100 characters, remembered 24 h per business |
| `pos_ref` | 1-200 characters; `sku` / `barcode` up to 64 |

---

## 6. Work list for Shop365 (build in this order)

Use npm in `Backend-Node/` and `Frontend/` (this repo uses npm lock files). Keep the
module style: `src/modules/<name>/<name>.{model,routes,controller,service}.js`.

### 6.1 Phase 0: security fixes (must ship before the partner API)

The admin who mints POS keys and the provider whose stock the POS controls must not be
spoofable. Today several write routes have no authentication at all.

1. **Secrets in git.** `Backend-Node/.env` is tracked by git even though both
   `.gitignore` files already ignore it (also tracked: `Frontend/.env`, `local.env`,
   `web.env`, `cordova.env`). Untrack with `git rm --cached` (keep the local files),
   keep `Backend-Node/.env.example` (already without values) and add any new variables to
   it. Then **rotate every secret the committed `.env` contained**: the MongoDB user and
   password in `MONGODB_URI`, `JWT_SECRET` (this logs everyone out), `CLOUDINARY_API_KEY`
   and `CLOUDINARY_API_SECRET`; restrict the Google Maps key in the Frontend env files to
   the site domains. Old values stay in git history, so rotation is required. Do not copy
   values anywhere.
2. **Password reset without proof (critical).** `POST /api/update-password`
   (`auth/auth.routes.js` line 17 → `auth/forgot-password.controller.js updatePassword`)
   sets a new password for **any phone number** with no OTP or token. Anyone can take over
   any account, including the super admin. Require a verified one-time code (or disable
   the route until one exists). `Frontend/src/pages/ForgotPassword.vue` must follow.
3. **Unauthenticated write routes.** Add `authenticate` plus the right guard and an
   ownership check. "Owner" = `req.user.role === 'admin'`, or a `restaurant_admin` whose
   `business_id` equals the target business (or its `parent_id`, for sub-businesses).

   | File | Route(s) | Fix |
   |---|---|---|
   | `users/user.routes.js` | `PUT /update/:id`, `PUT /update/:id/avatar` | `authenticate`; only the same user (`req.params.id === req.user.id`) or admin |
   | `users/user.routes.js` | `DELETE /users/cleanup` | `authenticate, requireAdmin` |
   | `businesses/business.routes.js` | `POST /business`, `PUT /business/:id`, `DELETE /business/:id` | `authenticate`; create/delete admin only (provider may create a sub-business under its own business if `SubBusiness.vue` needs it); update owner |
   | `products/product.routes.js` | `POST /products`, `PUT /products/:id`, `DELETE /products/:id`, `POST /product/:id/status` | `authenticate, requireRestaurantAdmin` + product's business owned by caller |
   | `products/product.routes.js` | `POST /update-grocery-business-id`, `DELETE /delete-products/:businessId` | `authenticate, requireAdmin` |
   | `restaurants/restaurant.routes.js` | `POST /products/:productId/apply-discount`, `PATCH /products/:product/toggle-active` | already authenticated, but add the ownership check (any provider can change any product today) |
   | `grocery-products/grocery-product.routes.js` | `POST /import-grocery-products` | `authenticate, requireAdmin` |
   | `vouchers/voucher.routes.js` | `POST /vouchers`, `GET /vouchers`, `DELETE /vouchers/:id` | `authenticate, requireAdmin` |
   | `towns/town.routes.js` | `POST`, `PUT`, `DELETE /towns...` | `authenticate, requireAdmin` |
   | `header-images/header-image.routes.js` | `POST`, `PUT`, `DELETE`, `POST /header-images/reorder` | `authenticate, requireAdmin` |
   | `complaints/complaint.routes.js` | `PUT /complaints/:id`, `DELETE /complaints/:id` (and `GET /complaints` lists everyone's) | admin, or owner where it applies |
   | `reviews/review.routes.js` | `DELETE /reviews/:id` | admin or the review's author |
   | `households/household.routes.js` | `PUT /update/household` | `authenticate` |
   | `upload/upload.routes.js` | `POST /upload/image`, `POST /upload/images` | `authenticate` (stops anonymous Cloudinary use) |
   | `internship-applications/...routes.js` | `GET /internship-applications` (personal data) | `authenticate, requireAdmin` |

   Then grep every `router.(post|put|patch|delete)` once more for anything missed. Check
   the Vue and mobile callers still send the token (the axios client
   `Frontend/src/api/http.js` already attaches it).
4. **Quantities.** `cart.controller.js addToCart` (line 10) and `updateQuantity` (line 78)
   accept any number, including negatives and fractions. Accept only integers 1-999 (422
   otherwise), and `placeOrder` must re-check every cart quantity. This becomes critical
   with stock: a negative quantity would **add** stock in Phase 3.
5. **JWT expiry.** Change the `'9999d'` default in `config/env.js` (line 20) and the
   committed value to something like `30d`. `LoginSession` revocation stays. Check that the
   mobile and web apps send the user to login on 401.
6. **Rate limiting.** `npm install express-rate-limit`. Limit failed logins on
   `/api/login`, `/api/register`, `/api/update-password`, a general limit on `/api`, and the
   partner limit (120/min per key, 5.1) on `/api/pos/v1`. The app runs behind nginx: set
   `app.set('trust proxy', 1)`. One pm2 process, so the memory store is fine; if pm2
   cluster mode is ever used, switch to a shared store.
7. **Body size.** `express.json({ limit: '50mb' })` (line 15) and the urlencoded twin:
   use `1mb`. File uploads go through multer and are not affected.
8. **Headers.** `npm install helmet`, `app.use(helmet())`.
9. **CORS import bug** (low risk, fix carefully): `app.js` line 6 should be
   `const { corsOptions } = require('./config/cors')`. Make sure `CORS_ORIGINS` in
   production lists every web origin (and the Cordova app origin) **before** deploying this,
   or the website will break.
10. Tests for each fixed route: 401 without a token, 401/403 for the wrong role, 403 for
    another business's resource, 200 for the owner.

### 6.2 Phase 1: data model changes

**New model `PosConnection`** (`src/modules/pos-integration/pos-connection.model.js`).
Keep it **out of `Business`**, because `Business` documents are returned raw by public
endpoints and `$lookup`s, which would leak the key hash.
```js
{
  business_id: { type: ObjectId, ref: 'Business', required: true, unique: true },
  // The admin's switch
  allowed: { type: Boolean, default: false },
  allowed_by: { type: ObjectId, ref: 'User' },
  allowed_at: Date,      // first switched on
  disallowed_at: Date,   // last switched off
  // The provider's key (unset when not connected)
  key_prefix: { type: String, unique: true, sparse: true },
  key_hash: { type: String, select: false },          // sha256 hex of the full key
  key_created_by: { type: ObjectId, ref: 'User' },
  key_created_at: Date,
  disconnected_at: Date,
  last_seen_at: Date,
}, { timestamps: true }
```

**`Product`** (`src/modules/products/product.model.js`), on the product and on each size:
```js
sku: { type: String, trim: true, default: null },
barcode: { type: String, trim: true, default: null },
pos_ref: { type: String, default: null },        // opaque id the POS uses
track_stock: { type: Boolean, default: false },
stock_quantity: { type: Number, min: 0, default: null }, // whole items; only when track_stock
```
- Turn `sizes` into a sub-schema: `{ name, price, sku, barcode, pos_ref, track_stock,
  stock_quantity }` (keeps the automatic `_id`).
- Indexes: `{ business_id: 1, sku: 1 }`, `{ business_id: 1, barcode: 1 }`,
  `{ business_id: 1, pos_ref: 1 }` (all `sparse` or partial on non-null).
- Virtual `in_stock` on the product and on each size:
  `!track_stock || stock_quantity > 0`. (The existing `status` switch still hides "out of
  stock" items as today; clients show an item as orderable only when
  `status && is_active && in_stock`.)
- `toJSON`: remove `pos_ref` (product and sizes) from customer-facing JSON; the partner API
  builds its own shapes and does not use `toJSON`.

**Keep size `_id`s stable** (otherwise every provider edit breaks the POS links):
- `product.controller.js normalizeProductOptions` (line 12): accept and keep an optional
  `_id` (valid ObjectId) on each row.
- `product.controller.js update` (line 101): merge incoming sizes into the existing ones:
  match by `_id`, else by trimmed, case-insensitive `name` (each existing size used once);
  a matched size keeps its `_id` and its `sku/barcode/pos_ref/track_stock/stock_quantity`
  and only takes the new `name` and `price`; unmatched rows are new sizes. Removed sizes
  disappear (the POS will get `ITEM_NOT_TRACKED` for them and re-link).
- `Frontend/src/pages/RestaurantAdmin/RestaurantAdminDashboard.vue`: carry `_id` in the
  edit form sizes (around line 1024) and through `cleanOptionRows` (around line 1056).
- Provider and admin product writes (`store`, `update`, `addProduct`, and anything else
  doing `Object.assign(product, req.body)`) must **ignore** `sku`, `barcode`, `pos_ref`,
  `track_stock`, `stock_quantity` on the product and in sizes. Only the partner API sets
  them.

**`Order`** (`src/modules/orders/order.model.js`) add:
- `business_id: { type: ObjectId, ref: 'Business', default: null }`, set for every new
  order in `placeOrder` Pass 2 from the `businessId` loop key (line 203). Index
  `{ business_id: 1, updatedAt: 1, _id: 1 }` and `{ business_id: 1, createdAt: 1 }`.
- `voucher_discount: { type: Number, default: 0 }`, set from `voucherDiscount` (line 208).
- `cancel_reason: { type: String, default: null }`.
- `stock_restored: { type: Boolean, default: false }` (guard for 6.4).
- Backfill `business_id` for older orders with a one-off script in `src/scripts/`
  (`OrderItem.product_id → Product.business_id`), limited to recent orders (for example
  the last 30 days). **Run it only with the owner's OK.** Orders without `business_id` are
  invisible to the partner API.
- No order-number field: `number` is derived (5.4).

**`OrderItem`** (`src/modules/orders/order-item.model.js`) add
`stock_decremented: { type: Boolean, default: false }` (true when placement took tracked
stock for this line). The size id is already in `variant.id`; no new size field is needed.

**New model `PosSyncLog`** (`src/modules/pos-integration/pos-sync-log.model.js`):
`business_id, sync_id, response (Mixed), createdAt` with a unique index
`{ business_id: 1, sync_id: 1 }` and a TTL index of 24 h on `createdAt`. Used for
`PUT /stock` idempotency.

### 6.3 Phase 2: the partner API module

Create `Backend-Node/src/modules/pos-integration/`:

| File | Content |
|---|---|
| `pos-key.js` | `generateKey()` → `{ key, prefix, hash }` (base62 from `crypto.randomBytes`), `hashKey(key)` (sha256 hex), `parseKey(header)` |
| `pos-key.middleware.js` | reads `X-Pos-Key`, parses it, finds `PosConnection` by `key_prefix` with `+key_hash`, compares hashes with `crypto.timingSafeEqual`, applies the checks and order of 5.1, loads the `Business`, sets `req.posBusiness` and `req.posConnection`, updates `last_seen_at` at most once a minute (`updateOne` with `last_seen_at < now − 60 s` or null) |
| `pos-rate-limit.js` | `express-rate-limit`, 120/min, `keyGenerator` = key prefix (fall back to IP), handler sends 429 `RATE_LIMITED` with `Retry-After` |
| `pos.validators.js` | zod 4 schemas, strict objects (`z.strictObject`), exactly the rules in 5.4 |
| `pos.errors.js` | `PosError(status, code, message, details)` and the router's error handler that renders `{ error: { code, message, details } }` (zod → 400 `VALIDATION_ERROR` with `issues`, body-parser size → 413, JSON syntax → 400, anything unknown → 500 `INTERNAL_ERROR` and `logger.error`) |
| `pos.service.js` | the business logic for every endpoint: product listing and mapping to paisa, links (all-or-nothing), stock set with the `orders_seen_until` rule and `PosSyncLog`, order listing with the cursor and settle window, order serialization, status change |
| `pos.controller.js` | thin `async (req, res, next)` handlers calling the service |
| `pos.routes.js` | `router.use(posRateLimit, express.json({ limit: '1mb' }), posKeyAuth)`, the six routes, a router-level 404 `NOT_FOUND`, then the error handler |

Wiring and rules:
1. Mount in `src/app.js` **before** the global `express.json` line and before the `/api`
   routers: `app.use('/api/pos/v1', require('./modules/pos-integration/pos.routes'))`, so
   the partner API has its own body parser, error format and 404, and the global
   `{ message }` handler never answers a POS call.
2. `PUT /products/links`: load all products named in the request in one query
   (`{ _id: { $in }, business_id, deleted_at: null }`), validate everything, then write
   with one `bulkWrite` (product fields with `$set`, size fields with
   `arrayFilters: [{ 's._id': sizeId }]` and `'sizes.$[s].field'`).
3. `PUT /stock`: (a) if a `PosSyncLog` exists for `(business, sync_id)` return its stored
   response; (b) note `t0 = new Date()`; (c) load the tracked targets; (d) compute `Q` per
   item from not-cancelled orders of this business created at or after
   `orders_seen_until` (or now − 7 days) by aggregating `OrderItem` joined to `Order`;
   (e) `bulkWrite` the `$set`s guarded by `track_stock: true`; (f) **race guard**: find
   orders of this business created at or after `t0` (placed while you were computing) and
   `$inc` their tracked quantities down once more (never below 0); this can undersell
   until the next push but never oversells; (g) save the response in `PosSyncLog`
   (ignore a duplicate-key error) and return it.
4. `GET /orders`: query `Order` with `business_id`, the cursor filter and
   `updatedAt <= now − 5 s`, sort `{ updatedAt: 1, _id: 1 }`, `limit + 1`; then load items,
   users, addresses and products in batches (no per-order queries).
5. `PUT /orders/:id/status`: extend `orderService.updateOrderStatus(orderId, status, opts)`
   with optional `opts = { from, businessId, reason }`. When `from` is given, the update
   filter becomes `{ _id, business_id, status: { $in: from } }`; when nothing matches,
   return `null`, and the POS service then reads the order: missing or another business →
   404 `ORDER_NOT_FOUND`, else 409 with `details.current`. Set `cancel_reason` in the same
   update. Existing callers pass no `opts` and behave exactly as before. Notifications,
   socket events and rider alerts stay in that one function.
6. CORS: not needed (server to server). Do not add `X-Pos-Key` to the browser CORS
   `allowedHeaders`.
7. Log every partner call with pino: business id, method, path, HTTP status, duration in
   ms, `error.code` if any. **Never** log the key, the `X-Pos-Key` header or request
   bodies. `morgan('dev')` only logs the URL, which carries no secret; keep it that way.

### 6.4 Phase 3: stock in the order flow

In `placeOrder` (`order.service.js` line 101):

1. After pricing (around line 186) and Pass 1 (minimum order, lines 190-200), **before
   creating any order**, take stock for every cart line whose target is tracked. The
   target is the chosen size (`priced.get(item).variant.id`) if there is one, else the
   product:
   ```js
   // product without sizes (or ordered without a size)
   Product.updateOne(
     { _id, track_stock: true, stock_quantity: { $gte: qty } },
     { $inc: { stock_quantity: -qty } });
   // size
   Product.updateOne(
     { _id, sizes: { $elemMatch: { _id: sizeId, track_stock: true, stock_quantity: { $gte: qty } } } },
     { $inc: { 'sizes.$.stock_quantity': -qty } });
   ```
   Add up quantities of cart lines with the same target first (same size with different
   extras is one target). Skip untracked targets (they behave exactly as today).
2. If any decrement does not match (`modifiedCount === 0`) for a tracked target, undo the
   decrements already made in this call (`$inc` back) and throw 409 with a clear message
   such as `"Daal Mash (1 kg) is out of stock. Only 1 left."`. Nothing is created and the
   cart is untouched. (CI's `mongo:7` and the production URI are standalone, so do not rely
   on transactions; manual undo works everywhere.)
3. Create orders as today; set `stock_decremented: true` on the OrderItems whose target
   was decremented. If creating an order fails after decrements, undo them before
   rethrowing.
4. **Restock on cancel, exactly once**, inside `updateOrderStatus` when the new status is
   `cancelled` and the previous status was not `delivered`: claim the order with
   `Order.updateOne({ _id, stock_restored: false }, { $set: { stock_restored: true } })`;
   only if that modified a document, `$inc` back the quantity of each
   `stock_decremented: true` line on its target, filtered by `track_stock: true` (an item
   that was unlinked since then is skipped). This covers every cancel path (provider,
   admin, POS). The POS's next push makes the absolute number right anyway.
5. Customer-facing product endpoints return `track_stock`, `stock_quantity` and `in_stock`
   (product and sizes). Lean or aggregated lists (for example
   `product.controller.js randomProductsByBusiness`) do not get virtuals; clients use the
   fallback `!(track_stock) || stock_quantity > 0`.
6. `addToCart` (`cart.controller.js` line 10) and `updateQuantity` (line 78): for a
   tracked target, reject with 409 when the cart's total quantity for that target would
   exceed `stock_quantity`. `viewCart` (line 45) marks lines that are now out of stock.
   Checkout (`placeOrder`) is still the final check.

### 6.5 Phase 4: admin, provider and customer screens

**Admin API** (add to `src/modules/admin/admin.routes.js`, which already applies
`authenticate, requireAdmin`; put the handlers in
`src/modules/pos-integration/pos-admin.controller.js`; normal Shop365
`successResponse` shapes):

| Route | Effect |
|---|---|
| `GET /api/admin/providers/:businessId/pos` | `{ allowed, allowed_by: { id, name }, allowed_at, disallowed_at, connected, key_prefix, key_created_at, disconnected_at, last_seen_at }` (all off / null if no record). Never the key or hash. |
| `PUT /api/admin/providers/:businessId/pos` | body `{ allowed: true \| false }` (anything else 422). On: sets `allowed_by` and `allowed_at` the first time. Off: the POS gets 403 at once; the key is kept, so switching on again lets the same key work. Tracked items keep their stock and still sell down. |

**Provider API** (add to `src/modules/restaurants/restaurant.routes.js`; always the
caller's own `business_id`; same view as above):

| Route | Effect |
|---|---|
| `GET /api/restaurantAdmin/pos-connection` | the view above |
| `POST .../pos-connection/connect` | needs `allowed` (else 403 "Shop365 has not switched on POS for your shop. Ask the Shop365 admin.") and no key (else 409). Makes a key; returns `{ connection, key }`, the key **once**, with `Cache-Control: no-store`. |
| `POST .../pos-connection/new-key` | needs `allowed` (403) and a key (409 "Connect your POS first"). New key and prefix; the old key stops at once. Returns `{ connection, key }` once. |
| `POST .../pos-connection/disconnect` | clears `key_prefix` and `key_hash`, sets `disconnected_at`; the POS gets 401. Works even while switched off. Phase 2: also set `track_stock: false` and `stock_quantity: null` on the business's products and sizes (keep `pos_ref`, `sku`, `barcode`), so items do not sell down to 0 forever without a POS. |

Log each action (who, which business, which action) with pino; never the key.

**Super admin screen** (`Frontend/`, Vue 3 + shadcn-vue in `src/components/ui/`, TanStack
vue-query, toasts with `vue3-toastify`):
- The providers list is `Frontend/src/pages/Admin/Dashboard.vue` (provider cards with
  Edit/Delete buttons around lines 126-140). Add a **POS** button that opens a new
  `Frontend/src/components/PosConnectionDialog.vue`. (`components/ViewAdmins.vue` is the
  vendor admin-user list, not the provider list.)
- Panel: a **POS allowed** switch (confirm with `AlertDialog`), a "POS connected / not
  connected" badge, switched on by/at, key made, last seen. The admin never sees a key.
- API calls in a new `Frontend/src/api/modules/pos-connection.api.js` using
  `src/api/http.js`, endpoints in `src/api/endpoints.js`, keys in
  `src/api/queries/query-keys.js`.

**Provider screens** (`Frontend/src/pages/RestaurantAdmin/`):
- New page `PosConnection.vue`, route `/admin/pos-connection`, sidebar link "POS
  Connection". Switched off: "Ask the Shop365 admin". On without a key: **Connect POS**.
  With a key: status, key made, last seen, **New key** and **Disconnect** (with confirms).
- Connect and New key show the Shop365 address (`API_BASE_URL`) and the key once in a
  dialog with Copy buttons. Clear the key from component state when the dialog closes;
  never put it in a store, localStorage or a query cache.
- "Connected to POS" badge (with last seen) on `RestaurantAdminDashboard.vue` and
  `ProviderSettings.vue`.
- On products (`RestaurantAdminDashboard.vue`): for tracked items show "Stock (from POS):
  N" per product or size, read only, with the note "Stock comes from your POS". There is
  no stock input today (the existing "In stock" switch is `product.status` and keeps
  working); just make sure no new stock input appears and the backend ignores POS fields
  (6.2).

**Customer apps:**
- Web: `Frontend/src/pages/ShopPage.vue`, `ProductDetailPage.vue`, `Cart.vue`,
  `SearchProduct.vue`, `Categories.vue`: show "Out of stock" and disable add-to-cart when
  the product or the chosen size is not `in_stock`; show the 409 message at checkout.
- Mobile (`mobile/`, Expo; **read `mobile/AGENTS.md` first**, it requires the Expo v57
  docs): `components/reusable/ProductCard.tsx`, `components/reusable/QuickAddSheet.tsx`,
  `pages/ProductDetailPage.tsx`, `pages/BackendProductDetailPage.tsx`,
  `pages/CartPage.tsx`, `pages/CheckoutPage.tsx`, API in `api/products`, `api/cart`.
- `rider-app/`: no change.

### 6.6 Phase 5: tests and rollout

- Tests: section 8. Add `"test": "jest --runInBand"` to `Backend-Node/package.json` and a
  `npm test` step to `.github/workflows/backend-node-ci.yml` (the `mongo:7` service is
  already there).
- Staging first with one test business; then one real shop for 1-2 weeks.
- Rollback: switch POS off for the business. Untracked products keep working as before;
  the provider's Disconnect also stops stock tracking (6.5).

## 7. Coding conventions in Shop365

- CommonJS (`require` / `module.exports`), Node 22, Express 5 (async errors reach the error
  handler, but the codebase still uses `try { … } catch (error) { next(error); }`; follow
  that).
- Prettier (`Backend-Node/.prettierrc`): single quotes, semicolons, 2 spaces, width 100,
  trailing commas `es5`. (`order.service.js` uses double quotes; leave existing files as
  they are, format new files with the project config.)
- Modules: `src/modules/<name>/` with `<name>.model.js`, `<name>.routes.js`
  (`const router = Router()`), `<name>.controller.js` (plain `async function`s exported in
  one object), optional `<name>.service.js` (a class instance like `OrderService`, or
  plain functions). Routers are mounted in `src/app.js`.
- Models: snake_case fields, `{ timestamps: true }` (`createdAt` / `updatedAt` in the DB),
  ObjectId refs with `ref`, `toJSON` transform deleting `__v`. Soft delete with
  `deleted_at` for products (but `destroy` hard-deletes; treat both).
- Errors in normal routes: `throw Object.assign(new Error('Message'), { statusCode: 400 })`
  or `res.status(4xx).json({ message })`. Success: `successResponse(res, data, 'Message')`.
  The partner API is the exception: contract shapes and its own error format.
- Validation: zod 4 (`z.strictObject`, `z.string()`, `z.coerce` for query numbers).
  Use the shared `validate()` for normal routes (422); the partner API uses its own
  400 `VALIDATION_ERROR`.
- Config only through `src/config/env.js` (`required` / `optional`); logging through
  `src/config/logger.js` (pino); notifications through `src/services/socket.service.js`.
- Mongoose 9: use `returnDocument: 'after'` (as `order.service.js` does), `lean()` for
  read-only lists, batch queries with `$in` instead of loops of queries.
- Frontend: Vue 3 `<script setup>`, shadcn-vue components from `src/components/ui/`,
  lucide icons, axios client `src/api/http.js`, endpoint constants `src/api/endpoints.js`,
  api modules `src/api/modules/*.api.js`, TanStack vue-query with
  `src/api/queries/query-keys.js`, Pinia stores in `src/store/`.
- Comments: short, explain why. Do not rename existing routes, fields or files.

## 8. Tests to write

Jest + `supertest` (`npm install -D supertest`), against a real MongoDB from
`MONGODB_URI` (CI `mongo:7`, a separate test database), clearing the collections the test
uses before each test. Set `NODE_ENV=test`, `JWT_SECRET`, `MONGODB_URI` before requiring
`src/app.js` (it does not connect by itself; connect in the test setup).

**Phase 0**
- Each fixed route: 401 without a token; 401/403 for the wrong role; 403 for another
  business's product/business; success for the owner and the admin.
- `POST /api/update-password` cannot change a password without the verification step.
- Cart rejects quantity 0, -1, 1.5, "abc".

**Key and auth**
- Generated key matches `^s365pos_[0-9A-Za-z]{8}_[0-9A-Za-z]{32,}$`; only the hash is stored;
  `key_hash` never appears in any admin or public response.
- Missing header, garbage header, wrong secret with a valid prefix, disconnected key, old
  key after New key → 401 `POS_KEY_INVALID`; switched off → 403 `POS_CONNECTION_PAUSED`
  (and the same key works after switching on again); inactive
  business → 403 `BUSINESS_INACTIVE`; 121st request in a minute → 429 `RATE_LIMITED`.
- `last_seen_at` changes at most once a minute.
- Every error body has exactly `{ error: { code, message, details } }`.

**Endpoints**
- `GET /me` shape and `server_time`.
- `GET /products`: paisa conversion (for example `price: 12.345` → `1235`), sizes with ids,
  nulls not omitted, paging, other business's products never listed, deleted excluded.
- `PUT /products/links`: link, unlink, `sku` omitted vs `null`, `size_id: null` on a product
  with sizes → 400, duplicate pair → 400, 501 links → 400, another business's product → 404
  and **nothing changed** (all-or-nothing).
- Size `_id`s survive a provider edit of the product (`PUT /api/products/:id` with sizes
  without `_id`), and links survive with them.
- `PUT /stock`: sets (not adds); untracked/unknown/other-business items in `skipped` with
  `ITEM_NOT_TRACKED` while the rest apply; same `sync_id` twice → same response, applied
  once; an order created after `orders_seen_until` is subtracted; a cancelled one is not;
  `null` → 7-day window; result never below 0.
- `GET /orders`: shape field by field; first sync = 7 days; paging with several orders
  that have the **same** `updatedAt` (cursor must not skip or loop); `has_more`;
  empty-page cursor; settle window; other business's orders never listed.
- `PUT /orders/:id/status`: each allowed move; each forbidden move → 409 with
  `details.current`; same status again → 409; `cancelled` without reason → 400; another
  business's order → 404; customer gets the same notification as a provider change (mock
  `socket.service`); `cancel_reason` stored.

**Stock in the order flow**
- Ordering a tracked item lowers its stock; untracked items unchanged.
- Two parallel `placeOrder` calls for the last item: exactly one succeeds, the other gets
  409, stock ends at 0, no orphan order.
- Multi-shop cart where one shop's item is out of stock: no order created for any shop and
  all decrements undone.
- Cancel puts stock back exactly once (cancel twice via provider and admin routes, or two
  parallel cancels) and not after `delivered`.

## 9. Acceptance checklist

- [ ] No secrets tracked in git; every secret from the committed `.env` rotated.
- [ ] `POST /api/update-password` needs proof of ownership.
- [ ] Every write route requires auth and checks role and business ownership.
- [ ] Cart and checkout accept only positive whole quantities.
- [ ] Admin can switch POS on/off; the provider can Connect / New key / Disconnect only
      for its own business; key shown once; only the hash is stored; the hash never
      leaves the server.
- [ ] `GET /api/pos/v1/me` works with the key; 401/403/429 codes exactly as in 5.1.
- [ ] `GET /products`, `PUT /products/links`, `PUT /stock`, `GET /orders`,
      `PUT /orders/:id/status` match section 5 field by field, including error codes.
- [ ] Size ids stay stable when a provider edits a product.
- [ ] Ordering a tracked item lowers its stock; two buyers cannot both get the last one.
- [ ] Cancel puts stock back exactly once.
- [ ] Out-of-stock items cannot be added to the cart (web and mobile); checkout rejects
      them with a clear message.
- [ ] Providers see "Stock (from POS)" read-only and cannot change POS fields.
- [ ] Partner calls are logged without keys.
- [ ] `npm test` passes in CI.
- [ ] The end-to-end check in section 10 passes against a real POS.

## 10. How to test against the POS

The owner's POS connects in **Settings → Online store** (POS super_admin only): enter the
**Shop365 URL** (the server root, for example `http://localhost:8000` locally or
`https://<your-shop365-domain>` in production, without `/api`) and the **key**, then
**Test connection** (`GET /me`). The POS shows "Connected to <shop name>". The POS API
runs on port 5050 by default and Shop365 on `PORT` from its `.env` (8000 in the
committed `.env` and in Docker, 5000 if unset), so both can run on one PC.

### 10.1 curl examples

```bash
BASE=http://localhost:8000/api/pos/v1
KEY='s365pos_XXXXXXXX_YYYYYYYYYYYYYYYYYYYYYYYYYYYYYYYY'   # the key shown once by Connect POS

# Who am I
curl -s "$BASE/me" -H "X-Pos-Key: $KEY"

# Products, page 1
curl -s "$BASE/products?page=1&limit=200" -H "X-Pos-Key: $KEY"

# Link a product without sizes and a size of another product
curl -s -X PUT "$BASE/products/links" -H "X-Pos-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"links":[
        {"product_id":"<productId>","size_id":null,"pos_ref":"posProduct:unit","sku":"DAAL-1KG","barcode":"2000000000039","track_stock":true},
        {"product_id":"<productId2>","size_id":"<sizeId>","pos_ref":"posProduct2:unit2","track_stock":true}]}'

# Unlink
curl -s -X PUT "$BASE/products/links" -H "X-Pos-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"links":[{"product_id":"<productId>","size_id":null,"pos_ref":null,"track_stock":false}]}'

# Set stock (repeat with the same sync_id: same answer, applied once)
curl -s -X PUT "$BASE/stock" -H "X-Pos-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"sync_id":"3f1c2a9e-0000-4000-8000-000000000001","orders_seen_until":null,
       "items":[{"product_id":"<productId2>","size_id":"<sizeId>","stock_quantity":12}]}'

# Orders: first sync, then continue from next_cursor
curl -s "$BASE/orders?limit=100" -H "X-Pos-Key: $KEY"
curl -s "$BASE/orders?updated_since=2026-12-06T10:04:30.123Z&after_id=<orderId>&limit=100" -H "X-Pos-Key: $KEY"

# Accept, Packing, Reject
curl -s -X PUT "$BASE/orders/<orderId>/status" -H "X-Pos-Key: $KEY" -H 'Content-Type: application/json' -d '{"status":"confirmed"}'
curl -s -X PUT "$BASE/orders/<orderId>/status" -H "X-Pos-Key: $KEY" -H 'Content-Type: application/json' -d '{"status":"preparing"}'
curl -s -X PUT "$BASE/orders/<orderId>/status" -H "X-Pos-Key: $KEY" -H 'Content-Type: application/json' -d '{"status":"cancelled","reason":"Out of stock"}'

# Negative checks
curl -s -i "$BASE/me"                                   # 401 POS_KEY_INVALID
curl -s -i "$BASE/me" -H "X-Pos-Key: s365pos_bad"       # 401 POS_KEY_INVALID
```
On Windows PowerShell use `curl.exe` and put the JSON body in a file (`-d "@body.json"`).

### 10.2 End-to-end check (do it in this order)

1. **Switch on and connect.** Shop365 admin → Dashboard → the test provider → **POS** →
   switch POS allowed on. Then sign in as that provider → **POS Connection** → Connect
   POS, copy the address and key. The admin panel now shows "POS connected".
2. **Key works.** `curl $BASE/me` with the key → 200 with the business name.
3. **POS connect.** POS → Settings → Online store → Shop365 URL + key → Test connection →
   "Connected to <shop>". Shop365 panel: "last seen" is set.
4. **Link products.** POS → a product → Online tab → link to the Shop365 product or size
   (auto-match by barcode/SKU/name, or pick by hand). Shop365: `GET /products` shows the
   `pos_ref`, `track_stock: true`.
5. **Stock appears.** Within about 30 s the POS pushes stock. Shop365 provider screen
   shows "Stock (from POS): N"; the customer app shows the item in stock. Sell the item at
   the POS till: within 30 s the Shop365 number drops. Set the POS number to 0: the
   customer app shows "Out of stock" and cannot add it.
6. **Place an order on Shop365** (web or mobile) for a linked item. Shop365 stock drops at
   once. Try to buy more than is left: checkout refuses.
7. **Appears in the POS.** Within about 30 s it shows in POS → Online orders as New (badge
   and sound) and the items are reserved at the till.
8. **Accept.** POS → Accept: Shop365 order becomes `confirmed`, the customer gets "Order
   Confirmed", the provider's orders board updates. Then Packing → `preparing`.
9. **Delivered.** Deliver with a rider in the rider app (or the provider flow):
   `picked_up → out_for_delivery → delivered`. On its next pull the POS turns the order
   into a sale (channel online, cash on delivery) and reports count it.
10. **Reject path.** Place another order, POS → Reject with a reason → Shop365 order is
    `cancelled` with `cancel_reason`, the customer is notified, stock goes back once, and
    the POS releases the reservation.
11. **Controls.** Admin switches POS off → the POS shows the reason on its next request
    (403); on again → the same key works. Provider New key → the old key gets 401 at
    once, the new key works; Disconnect → 401 and the provider's items stop being
    stock-tracked.

## 11. Do not

- Do not call the POS, add webhooks to it, or store a POS address. The POS always calls
  Shop365.
- Do not log, print, return (after the one-time dialog) or store the full key in clear.
  Store only the prefix and the sha256 hash; compare with `crypto.timingSafeEqual`.
- Do not accept the key from a query string, cookie or body.
- Do not change contract paths, field names, types, units (paisa, whole items), status
  names, error codes or limits in section 5. A needed change goes into this file first,
  agreed with the POS side.
- Do not wrap partner API responses in `{ status, message, data }`.
- Do not put connection or key fields on `Business` (they would leak through public
  endpoints).
- Do not let provider or admin product edits write `sku`, `barcode`, `pos_ref`,
  `track_stock` or `stock_quantity`.
- Do not regenerate size `_id`s on product edits.
- Do not add stock to tracked items anywhere except cancel-restock and `PUT /stock`.
- Do not allow POS status moves outside the table in 5.4, or bypass
  `orderService.updateOrderStatus` (notifications must stay identical).
- Do not use MongoDB transactions as the only safety (the database is standalone); use the
  guarded updates described.
- Do not add `X-Pos-Key` to browser CORS headers.
- Do not run backfills or destructive database scripts without the owner's OK.
- Do not copy values from the committed `.env` into code, docs, tests or logs.
- Do not touch the legacy `Backend/` (Laravel). The unrelated `pos-products` module was
  removed on 2026-12-17.
