# Grocery POS ↔ Shop365 integration: flow, plan and Shop365 work list

Status: **in progress** (restarted 2026-12-09). POS Phase 1 (Settings → Online store,
connect with `GET /me`) is built. The whole flow in plain words, the POS-only decisions
D8-D11 (Online channel and money accounts, online manager, ring for new orders, one POS per vendor)
and the phase status: **[ONLINE-STORE-FLOW.md](ONLINE-STORE-FLOW.md)**. **Shop365 side:
see [SHOP365-AGENT-GUIDE.md](SHOP365-AGENT-GUIDE.md)** (not started; handed to the
Shop365 developer or agent).

This file has two audiences:

- **Part A (sections 1-5):** the whole picture. Read it first, whichever side you build.
- **Part B (section 6):** the Shop365 work list. It now lives only in
  [SHOP365-AGENT-GUIDE.md](SHOP365-AGENT-GUIDE.md), section 6, which was checked against
  the Shop365 code.
- **Part C (section 7):** what the POS side builds (in this repo).

The API contract is in **[SHOP365-AGENT-GUIDE.md](SHOP365-AGENT-GUIDE.md), section 5**.
That is the single source of truth for both sides. If a detail must change, change it
there first.

---

## Part A: the whole picture

## 1. Goal

1. The **Shop365 super admin** decides which provider (a `Business` on Shop365) may
   connect a POS, and can pause or revoke that at any time.
2. Once connected, the shop's **online orders** from Shop365 appear in the POS. The POS
   owner (super_admin) sees online sales next to till sales; the POS manager handles the
   orders.
3. The **POS is the owner of stock**. The POS manager controls the shop's online stock
   from the POS, so Shop365 never sells what the shop does not have.

## 2. Systems today (facts)

| | Grocery POS | Shop365 |
|---|---|---|
| Where it runs | A PC inside the shop (local network, usually no public address) | Cloud server (`Backend-Node`, pm2 + nginx, `deploy.sh`) |
| Stack | Node, Express 5, MongoDB (replica set), Mongoose, React | Node 22, Express 5, MongoDB, Mongoose 9, Vue 3 admin |
| Money | integer **paisa** | `Number` in **rupees** |
| Quantity | integer base units (g, ml, pcs) | none (no stock at all) |
| Product | units (250 g, 1 kg, Box of 8) with barcodes, shop and warehouse stock | `title, price, sizes[{name, price}], extras, discount, is_active`; no SKU, barcode or stock |
| Order | sales at the till | `Order` + `OrderItem`; statuses `pending → confirmed → preparing → picked_up → out_for_delivery → delivered`, or `cancelled`; cash on delivery; **no `business_id`** on Order |
| Auth | JWT + refresh cookie, roles and permissions | JWT (`9999d` expiry), roles `end_user`, `admin`, `restaurant_admin`; no API keys |

Because the POS has no public address, **Shop365 never calls the POS. The POS always
starts every request** (pull orders, push stock, push status). This also means a shop
with bad internet simply catches up when the line comes back.

## 3. End-to-end flow

### 3.1 Connecting (one time)

```
Shop365 super admin          Shop owner on Shop365            POS super_admin (shop owner)
───────────────────          ─────────────────────            ────────────────────────────
1. Providers → <shop> →
   POS → switch on
                             2. POS Connection → Connect POS
                                Shop365 shows address + key
                                ONCE (stores only its hash) ─▶ 3. POS: Settings → Online store
                                                                  address + key → Save and connect
                                                               4. POS calls GET /api/pos/v1/me
                                                                  → "Connected, Shop on Shop365: <name>"
5. Admin can switch POS off (POS stops, key kept) or on again.
   The shop owner can make a New key or Disconnect on Shop365.
```

The full flow, with every message the POS shows: [ONLINE-STORE-FLOW.md](ONLINE-STORE-FLOW.md) 4.1.

### 3.2 Linking products (one time per product, then as needed)

```
POS                                             Shop365
───                                             ───────
GET /api/pos/v1/products  ─────────────────────▶ the shop's products and sizes
Auto-match: barcode / SKU, then exact name
Manager confirms or links by hand
(POS product + unit ↔ Shop365 product + size)
PUT /api/pos/v1/products/links  ───────────────▶ stores sku/barcode/pos_ref, sets track_stock
Unlinked Shop365 products: untouched (not stock-tracked)
```

### 3.3 Stock (continuous)

```
Any POS stock change (sale, receive, transfer, adjustment, count, conversion)
  → product queued for push
Sync worker every 20-30 s (or right away after a change, debounced)
  → online quantity per linked item =
       floor((shop stock − reserved − buffer) / unit size), or the manager's fixed number,
       or 0 if "sell online" is off
  → PUT /api/pos/v1/stock (bulk)  ─────────────▶ Shop365 sets stock_quantity
Shop365 order placed
  → atomic check-and-decrement of stock_quantity (no overselling)
  → at 0 the item shows "Out of stock"
```

### 3.4 Orders (continuous)

```
Customer orders on Shop365 (status pending, stock already decremented on Shop365)
   │
POS worker: GET /api/pos/v1/orders?updated_since=<cursor>   (every 20-30 s)
   │  new order → POS "Online orders": status New, badge + sound
   │  POS reserves the items in shop stock (till cannot sell them twice)
   ▼
Manager: Accept  ──── PUT /orders/:id/status {confirmed} ────▶ customer notified
Manager: Packing ──── PUT /orders/:id/status {preparing} ────▶
   ▼
Delivery handled by Shop365 as today (rider / restaurant mode):
picked_up → out_for_delivery → delivered (POS sees these on its next pull)
   ▼
POS on "delivered": turns the order into a Sale
  (channel online, payment cash on delivery), stock leaves the shop,
  reservation released, reports count it
   ▼
Cancelled (by customer, admin or the manager's Reject):
  POS releases the reservation, no sale;
  Shop365 puts the stock back (restock) and the POS's next push confirms it
```

### 3.5 Who does what

| Person | Where | Can do |
|---|---|---|
| Shop365 super admin | Shop365 admin | allow, pause, revoke, rotate the POS key per provider; see last sync time |
| Shop365 provider staff (`restaurant_admin`) | Shop365 admin | see "Connected to POS" badge; stock is read-only for linked products while connected |
| POS super_admin | POS Settings | enter/test/pause the connection; everything a manager can do |
| POS manager (switch `onlineOrders`) | POS | link products, set online stock rules, handle online orders |
| POS cashier | POS | nothing online (till only) |

## 4. Decisions (final)

The owner accepted these defaults; they are final for v1.

| # | Question | Default in this plan |
|---|---|---|
| D1 | Online orders take stock from | the **shop** stock (not the warehouse) |
| D2 | Prices | Shop365 keeps its own online prices. Optional POS setting "Send prices to Shop365" (off by default) pushes POS unit prices. Note: contract v1 has no price-write field, so this setting stays off until a later contract version adds one |
| D3 | Walk-in buffer | per product, default **0**; manager can set it |
| D4 | Delivery | unchanged; Shop365 riders or the shop's own, exactly as today |
| D5 | Missing item | v1: manager **rejects (cancels)** the order with a reason. Partial edit of an order is a later phase |
| D6 | One POS ↔ how many Shop365 shops | **one** `Business` per POS |
| D7 | Shop365 security fixes first | **required** before the partner API goes live (guide section 6.1, Phase 0) |

## 5. API contract

Moved to **[SHOP365-AGENT-GUIDE.md](SHOP365-AGENT-GUIDE.md), section 5** (the only
copy): base path `/api/pos/v1`, `X-Pos-Key` auth, every endpoint (`GET /me`,
`GET /products`, `PUT /products/links`, `PUT /stock` with `orders_seen_until`,
`GET /orders`, `PUT /orders/:id/status`), every field, error code, limit, idempotency,
cursor and status-move rule. The POS client (`backend/src/lib/shop365-client.js`) and the
fake Shop365 (`backend/scripts/fake-shop365.js`) must match it.

## 6. Part B: Shop365 work list

Moved to **[SHOP365-AGENT-GUIDE.md](SHOP365-AGENT-GUIDE.md), section 6** (the only
copy), checked against the Shop365 code: Phase 0 security fixes, Phase 1 models,
Phase 2 partner API module, Phase 3 stock in the order flow, Phase 4 admin, provider and
customer screens, Phase 5 tests and rollout. The guide also holds the Shop365 tests
(section 8), acceptance checklist (section 9), the end-to-end check against the POS
(section 10) and the "do not" list (section 11).

## 7. Part C: POS work list (built in the POS repo)

| Area | What |
|---|---|
| Settings → **Online store** (super_admin) | Shop365 URL, key (stored encrypted with `ONLINE_KEY_ENCRYPTION_SECRET` from `.env`), Test connection (`GET /me`), Pause sync, last sync time and last error, "Send prices to Shop365" switch (D2) |
| Model `OnlineConnection` (singleton) | url, encrypted key, status, order cursor, last push/pull times, last error |
| Product → **Online** tab | link POS unit ↔ Shop365 product/size (auto-match by barcode/SKU/name, manual picker), Sell online on/off, buffer (D3), fixed online quantity |
| Sync worker (inside the API process) | every 20-30 s: pull orders with the cursor; push queued stock changes in bulk with a `sync_id`; push status changes; exponential backoff on errors; never runs two cycles at once |
| Stock queue | every stock change of a linked product (sale, receive, transfer, adjustment, count, conversion, void/return) queues it |
| Model `OnlineOrder` | Shop365 order id (unique), number, customer, items mapped to POS products, totals, status, reserved quantities, linked sale id |
| Reservations | items of open online orders are reserved in shop stock; the till sees `available = shop − reserved` |
| **Online orders** page | list (New / Accepted / Packing / Out / Delivered / Cancelled), detail, Accept, Packing, Reject with reason; badge and sound for new orders |
| Sale | `channel: 'till' \| 'online'`, `onlineOrderId`; created when Shop365 reports `delivered`; payment cash on delivery (later online methods) |
| Dashboard and reports | till vs online split (today, month, charts, top online products) |
| Permissions | new manager switch `onlineOrders`; connection settings super_admin only |
| Audit log | connect, pause, link/unlink, online stock rules, accept/reject |
| Status handling | handle every Shop365 status in any order the guide's section 5.5 allows (`pending → picked_up` without Accept, `picked_up → preparing` after a rider drop, the same order coming again); a stock push `skipped` item with `ITEM_NOT_TRACKED` for an item the POS thinks is linked means the link is gone (size removed, Revoke) and must be shown or re-sent |
| Tests | a fake Shop365 server in tests for the whole contract in [SHOP365-AGENT-GUIDE.md](SHOP365-AGENT-GUIDE.md) section 5 |

## 8. Build order across both repos

"guide" = [SHOP365-AGENT-GUIDE.md](SHOP365-AGENT-GUIDE.md).

| Step | Shop365 | POS | Done when |
|---|---|---|---|
| 1 | Phase 0 security fixes (guide 6.1) | none | Shop365 write routes need auth; secrets rotated |
| 2 | Phase 1 models (guide 6.2), `GET /me` (6.3), admin on/off switch and provider POS Connection page (6.5) | Settings → Online store, Test | POS shows "Connected to <shop>" |
| 3 | `GET /products`, `PUT /products/links`, stable size ids (6.2) | Online tab, linking | linked products listed on both sides |
| 4 | `PUT /stock`, Phase 3 atomic stock (guide 6.4), out-of-stock UI (6.5) | stock queue + push | a till sale lowers Shop365 stock within 30 s |
| 5 | `GET /orders`, `PUT /orders/:id/status` | Online orders page, reservations | an online order appears in the POS; Accept updates Shop365 |
| 6 | none | order → sale, reports split | online sales in POS reports |
| 7 | Phase 5 tests and rollout (guide 6.6, 8, 9) | e2e against a staging Shop365 | owner sign-off after a 1-2 week trial in one shop |
