# Online store (Shop365): the whole flow

Status (2026-12-10): **Phases 1, 2 and 3 built on both sides; Phase 4 (POS only) built.**
POS: this repo. Shop365: branch `feat/pos-integration` of the Shop365 repo, not merged or
deployed yet. Phase 0 (security) is partly done; see section 9 for what the owner must still do.

**Switched off by default.** The whole online store is hidden until both flags are on:

- `ONLINE_STORE_ENABLED=true` in `backend/.env`. While it is off, `/api/online-store`,
  `/api/online-links` and `/api/online-orders` answer 404 and the sync job does not start.
- `VITE_ONLINE_STORE_ENABLED=true` in `frontend/.env`. While it is off, the Online orders page,
  Settings > Online store, Sell online, the online orders staff permission and the Sales channel
  filter are hidden. Rebuild the frontend after changing it.

Online sales already recorded stay visible in Sales and reports either way.

This file explains, in one place, how a shop's Grocery POS works together with
Shop365 (the online app and website), from connecting to the money of a delivered order.
It is written for the shop owner, the POS developers and the Shop365 developers.

| You are | Read |
|---|---|
| Anyone | this file, sections 1-4 |
| Shop365 developer | this file, then **[SHOP365-AGENT-GUIDE.md](SHOP365-AGENT-GUIDE.md)** (the API contract, section 5, and the Shop365 work list, section 6) |
| POS developer | this file, then [SHOP365-INTEGRATION-PLAN.md](SHOP365-INTEGRATION-PLAN.md) section 7 |

The API contract lives only in [SHOP365-AGENT-GUIDE.md](SHOP365-AGENT-GUIDE.md) section 5.
This file never repeats field lists; if it seems to disagree with the guide, the guide wins.

---

## 1. The idea in five lines

1. **Every vendor (shop) has its own POS**: its own install and its own database. One POS
   belongs to exactly one shop (`Business`) on Shop365.
2. The **Shop365 admin switches on POS** for a shop. The shop owner then makes a key on
   their own Shop365 dashboard (POS Connection) and enters it in the POS.
3. The **POS owns the stock**. It tells Shop365 how many of each item may be sold online, so
   the app never sells what the shop does not have.
4. **Online orders come into the POS**: they ring (a slip prints on request) and wait for the shop's
   **online manager** to accept, pack or reject them.
5. When an order is delivered it becomes a **POS sale on the "Online" channel**, and its
   money goes to the shop's **online money account**, kept apart from the till, the same way
   the warehouse is kept apart from the shop.

## 2. Who does what

| Person | Where | What they do |
|---|---|---|
| Shop365 admin | Shop365 admin panel | Has only a **POS allowed** on/off switch per shop. Off stops that shop's POS at once; on again lets the same key work. Never sees the key |
| Shop staff on Shop365 (`restaurant_admin`) | Shop365 panel | On the **POS Connection** page: Connect POS (shows the address and key once), New key, Disconnect. Adds product photos, descriptions and categories, sets online prices. Sees "Connected to POS". Cannot change the stock of linked products (the POS sends it) |
| POS owner (`super_admin`) | POS | Connects the POS (Settings → Online store), chooses the online money accounts, makes a staff member the online manager. Can do everything the online manager does |
| POS online manager (a `manager` with the **Online orders** switch on) | POS | Links products, sets online stock rules, handles online orders |
| POS cashier | POS | Nothing online. The till only shows that some stock is held for online orders |

## 3. How the two systems talk

The POS usually sits on a shop PC without a public address. So **Shop365 never calls the
POS; the POS starts every request**, every 20-30 seconds or right after a change. If the
shop's internet drops, the POS catches up when it comes back, and nothing is lost.

```
Shop POS (one per vendor)                      Shop365 (cloud)
─────────────────────────                      ───────────────
GET  /api/pos/v1/me               ──────────▶  which shop is this key? still allowed?
GET  /api/pos/v1/products         ──────────▶  the shop's online products, for linking
PUT  /api/pos/v1/products/links   ──────────▶  link POS items to Shop365 items
PUT  /api/pos/v1/stock            ──────────▶  "you may sell this many"
GET  /api/pos/v1/orders           ──────────▶  new and changed online orders
PUT  /api/pos/v1/orders/:id/status ─────────▶  Accept / Packing / Reject
```

Every call carries the shop's key in the `X-Pos-Key` header. Details: guide section 5.

## 4. The flow, step by step

### 4.1 Connect, one time (Phase 1, built in the POS)

```
Shop365 admin              Shop owner on Shop365            POS owner (super_admin)
─────────────              ─────────────────────            ───────────────────────
1. Providers → <shop>
   → POS → switch
   "POS allowed" on
                           2. Dashboard → POS Connection
                              → Connect POS
                           3. Shop365 shows the address
                              and key ONCE (s365pos_…),
                              stores only its hash  ───────▶ 4. POS: Settings → Online store
                                                                address + key → Save and connect
                                                             5. POS calls GET /me and shows
                                                                "Connected, Shop on Shop365: <name>"
Later:
6a. Switch off ──────────────────────────────────────────▶  POS_CONNECTION_PAUSED
6b. Switch on again ─────────────────────────────────────▶  the same key works again
                           6c. New key: old key stops ──▶  POS_KEY_INVALID until the new key
                           6d. Disconnect: key stops ───▶  POS_KEY_INVALID
                                                             7. The POS shows the reason on its
                                                                next call (or "Check again")
```

The shop owner cannot press Connect POS or New key while the switch is off (Shop365 answers
"Shop365 has not switched on POS for your shop. Ask the Shop365 admin."). Disconnect always
works.

What the owner sees in the POS (Settings → Online store):

| Badge | When | Message shown |
|---|---|---|
| Not connected | no key saved | none |
| Connected | the newer of the last check and the last order pull worked | "Shop on Shop365: <name>" and the time of the check |
| Not working | the newer of the two failed | one of the messages below; for a failed pull, "New orders are not coming from Shop365." first |

The order pull runs every sync cycle, so a key Shop365 stopped accepting shows as Not working
without pressing Check again; the next pull or check that works shows Connected again.

| Code | Message (POS) | What to do |
|---|---|---|
| `POS_KEY_INVALID` | Shop365 did not accept this key. Make a new key on your Shop365 dashboard, under POS Connection. | Key wrong, replaced or disconnected: make a new key |
| `POS_CONNECTION_PAUSED` | The Shop365 admin has switched off POS for this shop. | Ask the admin to switch it on, then Check again |
| `BUSINESS_INACTIVE` | This shop is switched off on Shop365. | Ask the Shop365 admin |
| `SHOP365_NOT_FOUND` | This address has no Shop365 POS connection… | Wrong address, or Shop365 has not deployed the POS API yet |
| `SHOP365_UNREACHABLE` | Shop365 could not be reached… | Internet or address |
| `SHOP365_TIMEOUT` | Shop365 took too long to answer. | Try again |
| `SHOP365_BAD_RESPONSE` | This address did not answer like Shop365… | Wrong address (for example the website, not the API) |
| `RATE_LIMITED` | Shop365 is busy. Try again in a minute. | Wait |
| `KEY_UNREADABLE` | The saved key can no longer be read… | The POS encryption secret changed: enter the key again |
| `SHOP365_ERROR` | Shop365 had a problem. Try again later. | Shop365 side error |

Rules:

- The key is stored **encrypted** in the POS database and is never sent to the browser,
  written to the log or put in the audit log. Only its first part (`s365pos_XXXXXXXX`) is
  shown, so the owner can see which key is saved.
- Saving a new key starts a new connection (the old shop name and check are cleared).
  Saving with an empty key field keeps the saved key and only changes the address.
- **Disconnect** in the POS makes the POS forget the key. It does not stop the key on
  Shop365; the shop owner does that with Disconnect on the Shop365 POS Connection page.
- In production the address must be `https://` (plain `http://` is allowed only for
  `localhost`). The POS never follows a redirect, so the key is never sent to another
  address.

### 4.2 Link products, one time per product (Phase 2)

1. The online manager opens Products → a product's actions → **Sell online**.
2. The POS loads the shop's Shop365 products (`GET /products`) and suggests matches by
   barcode, SKU (only for one piece), then the same product name and size name. Items that
   are already linked are not suggested. The manager confirms or picks by hand.
3. One POS **unit** links to one Shop365 product or **size**: for example POS "Daal Mash,
   1 kg unit" ↔ Shop365 "Daal Mash, size 1 kg"; POS "Biscuits, piece" ↔ Shop365
   "Biscuits".
4. `PUT /products/links` saves the link on Shop365 first; the POS keeps the link only if
   Shop365 accepted it. From then on Shop365 tracks the stock of that item. Unlinked
   Shop365 products work as today (no stock tracking).
5. Rules per linked size: **Sell online** on/off, **Kept for the shop** (the buffer, in
   pieces, grams or ml) and an optional **Fixed online quantity**.
6. One Shop365 item can be linked to one POS size only. Moving a link to another Shop365
   item unlinks the old one in the same call. **Unlink** tells Shop365 to stop tracking.
   Neither is allowed while an online order with that size is open (not cancelled and not
   yet a sale), or its sale would take no stock and no cost (`LINK_IN_OPEN_ORDER`).
7. A weight or volume product sells online by size (for example "1 kg"); a piece product
   can also sell "1 piece".

Photos and descriptions stay on Shop365: the shop staff manage them there. For products
sent with the catalog sync (4.2a), the POS controls the name, sizes and prices (decision
D2, changed 2026-12-17).

### 4.2a Send products to Shop365 automatically (catalog sync, added 2026-12-17)

Instead of making each product on Shop365 by hand and linking it, the online manager can
let the POS make it:

1. Tick the products: Products, select them, **Sell on Shop365 (N)**; or one product's
   **Sell online** window, switch **Create and update on Shop365 automatically**.
2. Within a minute the sync job sends them (`PUT /products/catalog`): name, the POS
   category as the Shop365 type, every sale unit as a size with its price and barcode (a
   piece product without units sells "1 pc"). A weight or volume product needs a unit.
3. Shop365 makes the product **hidden**, with every size linked. The stock push then sends
   the stock, as for any link (4.3).
4. Shop365 staff open it (badge **From POS**, and **Needs photo** without a photo), add the
   photo and description, and switch it on.
5. From then on a change of name, price, unit or category in the POS is sent again in the
   next cycle (the POS sends a product only when what Shop365 gets would change; every 10
   minutes, and on **Send stock now**, it sends all). Unticking hides the product on
   Shop365; ticking again shows it again.
6. A product already linked by hand is not made twice: the POS names that Shop365 product,
   and Shop365 changes only its name and the prices of the linked sizes.

The window shows the state: off, sending, on Shop365, or why it failed (no sale unit, a
size linked to another Shop365 product, the Shop365 product was deleted).

### 4.3 Stock, all the time (Phase 2)

Online stock always comes from the **shop** stock, never the warehouse (D1).

```
online quantity of a linked size =
    floor( (shop stock − held for open online orders − buffer) / size quantity )
    capped by the fixed number when one is set,
    0 when "Sell online" is off, the product is inactive or the size was removed
```

- **Buffer** (per linked size, default 0): base units kept for walk-in customers (D3).
- "Held for open online orders": the lines of pulled orders that are not cancelled and not
  yet a POS sale. In a stock push the POS holds only the orders **placed before**
  `orders_seen_until`, because Shop365 itself takes off the orders created at or after it.
  So no order is taken off twice (found in the Phase 5 end-to-end check, fixed 2026-12-10).
- A background job in the POS API (every `SHOP365_SYNC_INTERVAL_MS`, default 30 s) works
  out every linked size's number from the shop stock and sends the ones that changed in one
  `PUT /stock` call. So any stock change (sale, receive, transfer, adjustment, count,
  conversion, void, return) reaches Shop365 within about 30 seconds, without hooks in each
  stock path. Every 10 minutes it sends all of them again. Saving a link sends within a
  second. Settings → Online store → **Send stock now** sends everything at once.
- Until the POS pulls orders (Phase 3) it sends `orders_seen_until: null`, so Shop365
  subtracts the last 7 days of orders from each number it gets.
- When Shop365 answers `ITEM_NOT_TRACKED` for a size (the item was unlinked, its size was
  removed, or the key now belongs to another shop), the POS stops sending it and shows
  "Shop365 no longer tracks this item. Link it again." on that size.
- When Shop365 fails (switched off, offline), the job waits longer each time (up to 5
  minutes) and Settings → Online store shows the last error.
- Shop365 lowers its number on every order and shows "Out of stock" at 0, so two customers
  can never buy the last packet twice.

Example: shop stock 17 biscuits, 3 held for an open online order, buffer 2 → online stock
12.

### 4.4 Online orders, all the time (Phase 3)

```
Customer orders in the Shop365 app (status pending)
   │
POS pulls GET /orders every 20-30 s
   │  new order → "Online orders" page: New, badge + sound
   │  "Print slip" prints the order slip when wanted (see 4.5)
   │  its items are HELD in shop stock: the till cannot sell them twice
   ▼
Online manager: Accept   → PUT status confirmed  → customer gets "Order confirmed"
Online manager: Packing  → PUT status preparing  → rider is told the order is being packed
Online manager: Reject   → PUT status cancelled + reason ("Out of stock") → stock released
   ▼
Rider (on a packing order), from the POS or from the Shop365 panel, same rules:
Online manager: Assign rider            → PUT rider (the shop's own rider, online and free)
Online manager: Send to Shop365 riders  → PUT send-to-platform (Shop365 finds a rider)
   ▼
picked_up → out_for_delivery → delivered   (the POS sees these on its next pull)
   ▼
delivered → the POS turns the order into a SALE on the Online channel (4.6)
cancelled → the POS releases the held stock; no sale
```

- A rider may pick up an order that was never accepted, and a dropped delivery goes back
  to `preparing`. The POS accepts every move that Shop365 allows (guide 5.5).
- Riders (added 2026-12-16): the order card shows its rider and stage ("on the way to the
  shop", "at the shop"). "Assign rider" lists the shop's own Shop365 riders; offline and
  busy riders cannot be picked. Shop365 still decides; a refusal shows its reason. Riders
  are added and managed on Shop365, not in the POS. Both actions are in the audit log.
- A missing item: v1 rejects the whole order with a reason (D5).
- The same order arriving twice is harmless: the POS keys orders by the Shop365 order id.

### 4.5 Ring and print (Phase 3)

- The **Online orders** page plays a sound and shows a badge for every new order.
- The order slip is laid out like the till receipt: logo, order number and units, date, rider,
  **Deliver to** (name, phone, address), the items table, delivery and voucher, payment method
  and a barcode of the order number. It says **Amount due** for cash on delivery and **Total**
  otherwise. Once the order is delivered, scanning the barcode on **Sales** finds its sale. It
  prints only when someone presses **Print slip** (changed 2026-12-10 at the owner's
  request: no automatic printing).
- For printing without the print dialog, open the POS on the shop PC with a Chrome shortcut
  that adds `--kiosk-printing` (prints straight to the default printer, usually the
  receipt printer). No extra software is needed.
- Keep the Online orders page open on that PC during opening hours.

### 4.6 Money of online orders: the "Online" channel (Phase 4)

Online sales are kept apart from the till, the same way the warehouse is kept apart from
the shop:

| | Till (shop counter) | Online (Shop365) |
|---|---|---|
| Sale channel | `till` | `online` (with the Shop365 order number) |
| Who handles it | cashier | online manager |
| Where the money goes | Settings → Sales money accounts (by payment method) | Settings → Online store → **Online money accounts** (by payment method) |
| Cash count | yes (drawer) | no drawer; the account is settled instead |

Online money accounts (D8):

| Shop365 payment | Default POS account | Why |
|---|---|---|
| Cash on delivery | **"Shop365 online"** (a wallet account the POS creates) | Shop365 or its rider collects the cash and settles with the shop later |
| JazzCash | "Shop365 online" | the customer paid by transfer; the owner checks it arrived |
| Meezan Bank | "Shop365 online" | same |

- The owner can point each payment method to another account (for example the shop's own
  JazzCash account, or the till cash when the shop's own riders bring the cash back).
- When Shop365 pays the shop, the owner records a **money move** from "Shop365 online" to
  Cash or Bank (Finance → Accounts, already in the POS). The account balance then shows
  exactly what Shop365 still owes the shop.
- Sale cost and profit work exactly like a till sale: cost = quantity × average cost at the
  time of the sale. The delivery fee is not in the sale. When the shop's own rider delivered
  (`delivery_mode` `restaurant`) it is the shop's: a second entry, "Delivery of Shop365 order
  ...", puts it in the same account (`online.deliveryIncome`). Otherwise it stays on Shop365.
- What the sale holds: the linked lines at the price Shop365 charged; the shop's voucher as
  the bill discount (Shop365 vouchers belong to the shop's business); sale total = order
  total less the delivery fee. Lines without a POS product are kept on the sale as "items
  not linked": their money is in the total, they take no stock and have no cost.
- An online sale is dated when Shop365 delivered it, has no cashier ("Shop365 online") and
  cannot be voided or returned at the till (`ONLINE_SALE_LOCKED`): Shop365 owns the order.
- If the sale cannot be made (for example the chosen account was deactivated), the order
  stays held, the Online orders page shows why, and the POS tries again every cycle.

### 4.7 The online manager (Phase 3)

- New staff switch **Online orders** (permission `onlineOrders`). Off for cashiers, off by
  default for managers; the owner turns it on in Staff for the person who runs online
  orders (D9).
- With it a manager sees the Online orders page, links products and sets online stock
  rules. Without it the page and the Online tab are hidden.
- Only the owner (`super_admin`) sees Settings → Online store (connection and money
  accounts).
- Every accept, reject, link and stock rule change is in the audit log with the person's
  name.

### 4.8 Reports (Phase 4)

- Dashboard and reports show **Shop** (till) and **Online** side by side (sales, orders,
  profit) once the range has an online sale. Payments by method and the per-cashier rows stay
  till only, so the cash count is unchanged.
- The Sales page can filter by channel; an online sale shows its Shop365 order number, and
  the search box finds a sale by that number.
- `GET /api/reports/sales-summary` and `GET /api/reports/top-products` take
  `channel=till|online`. A channel switch for top products on the screens is not built yet.

### 4.9 POS figures for the shop staff on Shop365 (Phase 6, later, not in contract v1)

The shop's people on Shop365 may later see a read-only summary from the POS (today's
sales, profit, low stock). This needs a new contract endpoint (for example
`PUT /api/pos/v1/summary`) and is **not** part of contract v1. Agree on it in the guide
first.

## 5. Status names on both sides

| Shop365 status | POS shows | Who moves it |
|---|---|---|
| `pending` | New | customer placed it |
| `confirmed` | Accepted | online manager (Accept) |
| `preparing` | Packing | online manager (Packing), or a rider drop |
| `picked_up` | With rider | rider |
| `out_for_delivery` | On the way | rider |
| `delivered` | Delivered (sale made) | rider |
| `cancelled` | Cancelled | online manager (Reject), Shop365 admin |

## 6. Decisions

D1-D7 are final and listed in [SHOP365-AGENT-GUIDE.md](SHOP365-AGENT-GUIDE.md) section 3.
These POS-only decisions were added on 2026-12-09; they change nothing on Shop365:

| # | Decision |
|---|---|
| D8 | Online sales are a separate **Online channel** with their own **online money accounts** per payment method, defaulting to one "Shop365 online" wallet account |
| D9 | A manager handles online orders only with the **Online orders** switch (`onlineOrders`), set by the owner |
| D10 | New online orders **ring** on the PC that has the Online orders page open; the slip prints only with **Print slip** (automatic printing switched off on 2026-12-10) |
| D11 | Every vendor runs its own POS install (the POS stays single-shop) |

One contract addition came with D8: `payment.method` in `GET /orders` now carries the
method Shop365 has today (`cash_on_delivery`, `jazzcash`, `meezan_bank`); see guide 5.4.

## 7. Build phases

| Phase | POS | Shop365 | Status |
|---|---|---|---|
| 0 | none | security fixes (guide 6.1) | **partly done** on `feat/pos-integration` (section 9) |
| 1 | Settings → Online store: address, encrypted key, check with `GET /me`, disconnect, audit; fake Shop365 for tests | `PosConnection`, `GET /me`, admin POS on/off switch (POS button on the admin providers page), provider POS Connection page (connect, new key, disconnect) | **done on both sides**; checked end to end (POS client ↔ real Shop365 code) |
| 2 | Products → Sell online (links, buffer, fixed quantity, "Sell online"), stock push job, "Send stock now", `onlineOrders` permission | `GET /products`, `PUT /products/links`, `PUT /stock`, stable size ids, atomic stock in orders and cart (6.4), restock on cancel, stock tracking off on provider Disconnect, "Stock (from POS)" and "Out of stock" on the web | **done on both sides**; checked end to end (POS client ↔ real Shop365 code). Mobile app screens still to do (section 9) |
| 3 | Online orders page (Accept, Packing, Reject with reason), held stock, ring, Print slip, sidebar badge, "held online" on the till | `GET /orders`, `PUT /orders/:id/status` | **done on both sides**; checked end to end (POS client ↔ real Shop365 code) |
| 4 | delivered order → sale on the Online channel, online money accounts, reports split | none | **done in the POS** (8c) |
| 5 | end-to-end test against a staging Shop365, 1-2 week trial in one shop | tests and rollout (6.6) | **local end-to-end passes** (8d); staging and the shop trial still to do |
| 6 | summary for the shop staff on Shop365 (4.9) | new endpoint, after a contract change | idea |

## 8. Phase 1 in the POS (for developers)

| Part | File |
|---|---|
| API (super_admin only) | `backend/src/routes/online-store.routes.js`: `GET /api/online-store`, `PUT /api/online-store` (`{ url, key? }`), `POST /api/online-store/check`, `DELETE /api/online-store` |
| Logic | `backend/src/services/online-store.service.js` |
| Stored connection (one document) | `backend/src/models/OnlineConnection.js` |
| Shop365 client (contract calls, error codes and messages) | `backend/src/lib/shop365-client.js` |
| Key encryption (AES-256-GCM) | `backend/src/lib/secret-box.js` |
| Validation | `backend/src/validators/online-store.validators.js` |
| Screen | `frontend/src/features/online-store/OnlineStoreSection.jsx` (in Settings) |
| Fake Shop365 | `backend/scripts/fake-shop365.js` |
| Tests | `backend/tests/integration/online-store.test.js`, `backend/tests/unit/secret-box.test.js`, `frontend/src/features/online-store/OnlineStoreSection.test.jsx` |

Settings (`backend/.env`, all optional):

| Variable | Meaning |
|---|---|
| `ONLINE_KEY_ENCRYPTION_SECRET` | encrypts the saved key (32+ characters). Unset: derived from `JWT_ACCESS_SECRET`. If the secret in use changes, the owner enters the key again (`KEY_UNREADABLE`) |
| `SHOP365_TIMEOUT_MS` | how long one call to Shop365 may take (default 10000) |

Try it without Shop365:

```bash
pnpm --filter backend run fake:shop365
# Fake Shop365 on http://localhost:5060
# POS key: s365pos_FakeShop_0123456789abcdefghijABCDEFGHIJ0123
```

Then in the POS: Settings → Online store, address `http://localhost:5060`, that key, Save
and connect. The badge shows "Connected" with "Shop on Shop365: Madina Super Store".
The fake also has two sample products ("Lux Soap", and "Daal Mash" with 500 g and 1 kg) to
link in Phase 2.

## 8a. Phase 2 in the POS (for developers)

| Part | File |
|---|---|
| API (super_admin, and managers with the **Online orders** permission `onlineOrders`) | `backend/src/routes/online-link.routes.js`: `GET /api/online-links/shop365-products`, `GET`/`PUT /api/online-links/products/:productId`, `DELETE /api/online-links/:linkId`, `POST /api/online-links/push` |
| Linking | `backend/src/services/online-link.service.js` |
| Online quantity and the stock push job | `backend/src/services/online-sync.service.js` (started in `backend/src/server.js`, never in tests) |
| Stored link (one per POS size) | `backend/src/models/OnlineLink.js`; `pos_ref` is `<product id>:<unit id or piece>` |
| Last push result | `lastStockPush` in `backend/src/models/OnlineConnection.js` |
| Screens | `frontend/src/features/online-store/OnlineLinksDialog.jsx` (Products → Sell online), "Online stock" block in `OnlineStoreSection.jsx` |
| Tests | `backend/tests/integration/online-links.test.js`, `frontend/src/features/online-store/OnlineLinksDialog.test.jsx` |

New setting: `SHOP365_SYNC_INTERVAL_MS` (default 30000, 0 switches the push off). The new
staff permission **Online orders** (`onlineOrders`) is off for managers until the owner
turns it on (Staff → Permissions). Linking and unlinking are in the audit log.

## 8b. Phase 3 in the POS (for developers)

| Part | File |
|---|---|
| API (same access as 8a) | `backend/src/routes/online-order.routes.js`: `GET /api/online-orders?view=open\|delivered\|cancelled\|all`, `POST /api/online-orders/sync`, `GET /api/online-orders/:orderId`, `POST /api/online-orders/:orderId/status` (`{ status: confirmed\|preparing\|cancelled, reason? }`) |
| Pull, store, held stock, Accept / Packing / Reject | `backend/src/services/online-order.service.js` |
| Stored order (a copy; Shop365 owns it) | `backend/src/models/OnlineOrder.js`; the cursor and last pull are on `OnlineConnection` |
| One sync cycle: pull orders, then push stock | `syncOnce` in `backend/src/services/online-sync.service.js` |
| Screens | `frontend/src/pages/OnlineOrdersPage.jsx`, `frontend/src/features/online-orders/` (slip, ring, hooks), sidebar link with the count of new orders |
| Tests | `backend/tests/integration/online-orders.test.js`, `frontend/src/pages/OnlineOrdersPage.test.jsx` |

How it behaves:

- Every cycle pulls `GET /orders` from the saved cursor (saved after each page), then
  pushes stock with `orders_seen_until` = that cursor. An older copy of an order never
  overwrites a newer one.
- **Held stock:** the lines of every order that is not cancelled and not yet a POS sale
  are held: the online number is lowered by them, and the till shows "N held online" next
  to the shop stock. A delivered order stays held until it becomes a sale (8c), which then
  takes the stock. Lines whose `pos_ref` is not a POS link are shown as "not linked" and
  hold nothing.
- **Accept / Packing / Reject** call Shop365 at once; the POS stores the order Shop365
  answers with. If Shop365 says the order has moved on, the POS pulls again and shows
  "This order is already with the rider" (or similar). It also shows that status at once,
  before Shop365 lists the change (except Delivered, which waits for the full order and
  its sale). A retry that already took effect counts as done. Each action is in the audit log.
- **Ring and print:** the Online orders page asks the POS every 15 s. A new order rings
  (the browser needs one click on the page first). Nothing prints by itself; "Print slip"
  prints the order slip any time.

## 8c. Phase 4 in the POS (for developers)

| Part | File |
|---|---|
| Delivered orders → sales, after every order pull (also retries) | `recordDeliveredSales` in `backend/src/services/online-order.service.js` |
| The sale itself (stock, money, link to the order, audit `online_order.sale`) in one transaction | `recordOnlineSale` in `backend/src/services/sale.service.js` |
| Sale fields: `channel` (`till` / `online`), `online { order, number, paymentMethod, deliveryFee, account, accountName, otherItems }`, payment method `online` | `backend/src/models/Sale.js` |
| Order fields: `sale`, `saleInvoiceNo`, `saleError` | `backend/src/models/OnlineOrder.js` |
| Online money accounts: `PUT /api/online-store/money-accounts` (`{ cash_on_delivery, jazzcash, meezan_bank }`, an account id or null), owner only, audit `online_store.money_accounts`; "Shop365 online" made on first use | `online-store.service.js` (`saveMoneyAccounts`, `onlineMoneyAccount`), `OnlineConnection.moneyAccounts` |
| Channel filter and split | `listSales` (`channel`, search by order number), `report.service.js` (`byChannel`, `channel`) |
| Screens | Settings → Online store → Online money accounts (`OnlineMoneyAccounts.jsx`); Sales page channel filter and order number; sale detail and receipt show the Shop365 order and money account; `ChannelSplit.jsx` on the dashboard and Reports; sale link or reason on the Online orders page |
| Tests | `backend/tests/integration/online-sales.test.js`, `frontend/src/pages/SalesPages.test.jsx`, `OnlineStoreSection.test.jsx`, `OnlineOrdersPage.test.jsx`, `DashboardPage.test.jsx` |

How it behaves:

- One sale per order: `Sale.clientRequestId` is `online:<shop365 id>` and `online.order` is
  unique, and the order is linked to the sale inside the same transaction.
- Online sales are recorded under the first active owner (`super_admin`) for the audit log
  and stock movements; they show "Shop365 online" as the seller.
- Stock leaves the shop first, then the warehouse, even below zero, like an offline sale:
  the goods are already with the customer.
- No drawer entry: online money never enters a cashier's cash count.
- Known limit: if Shop365 cancels an order after it was delivered, the sale stays. Fix it by
  hand (stock adjustment and a money entry) until Shop365 sends such cases.

## 8d. Phase 5: end-to-end check (for developers)

`backend/scripts/e2e-shop365.js` runs the real Shop365 backend and this POS backend together,
each on its own in-memory MongoDB database (no real data is touched):

```
cd backend
node scripts/e2e-shop365.js "<path to Shop365>/Backend-Node"
```

It checks, step by step: connect; link a product size; stock reaches Shop365; a customer
order (real Shop365 checkout) takes Shop365 stock; the POS pulls it and holds it; Accept and
Packing reach Shop365; the rider delivers and the POS makes the online sale (stock, cost,
money in "Shop365 online"); a rejected order with its reason; a till sale lowers the online
stock; the report splits shop and online. It ends with `ALL PASSED` or the number of failures.
Shop365 lists an order only 5 seconds after its last change, so the run takes about 30 s.

First run (2026-12-10) found one bug, now fixed: an order created exactly at
`orders_seen_until` was taken off the Shop365 stock twice (once by the POS, once by
Shop365), and the lower number stayed for up to 10 minutes (see 4.3).

Still to do in Phase 5 (needs the owner):

1. Deploy the Shop365 branch to a **staging** server (a copy, not the live app), back up its
   database first, and connect a POS to it.
2. Run the same steps by hand there with the real web app and a rider, and a real receipt
   printer for "Print slip".
3. Trial in one shop for 1-2 weeks: compare the POS online sales with Shop365 every day, and
   the "Shop365 online" balance with what Shop365 paid.

## 9. Shop365 side: what is built and what the owner must still do

Branch `feat/pos-integration` in the Shop365 repo (`Backend-Node/` and `Frontend/`). Tests:
`cd Backend-Node && npm test` (168 tests, local MongoDB, databases named `shop365_test_*` only).

Phase 1 (POS connection):

| Part | File |
|---|---|
| Model (kept out of `Business`) | `src/modules/pos-integration/pos-connection.model.js` |
| Key make / hash / check | `src/modules/pos-integration/pos-key.js` |
| `X-Pos-Key` check (5.1 order) | `src/modules/pos-integration/pos-key.middleware.js` |
| 120 calls a minute per key | `src/modules/pos-integration/pos-rate-limit.js` |
| Partner router, errors, 404, call log | `pos.routes.js`, `pos.errors.js`, `pos.controller.js`, `pos.service.js` |
| Admin on/off switch | `pos-connection.service.js` (`setAllowed`), `pos-admin.controller.js`, `GET`/`PUT /api/admin/providers/:businessId/pos` in `admin/admin.routes.js` |
| Provider Connect / New key / Disconnect | same service and controller, `GET /api/restaurantAdmin/pos-connection` and `POST .../connect`, `.../new-key`, `.../disconnect` in `restaurants/restaurant.routes.js` |
| Admin screen | `Frontend/src/components/PosConnectionDialog.vue` (switch and status, no key), POS button in `pages/Admin/Dashboard.vue` |
| Provider screen | `Frontend/src/pages/RestaurantAdmin/PosConnection.vue`, route `/admin/pos-connection`, sidebar link "POS Connection" |

Phase 2 (products and stock):

| Part | File |
|---|---|
| Product POS fields, sizes sub-schema, `in_stock`, `pos_ref` hidden from customers | `src/modules/products/product.model.js` |
| Stable size ids on edit; provider and admin writes ignore POS fields | `src/modules/products/product.controller.js`, `Frontend/src/pages/RestaurantAdmin/RestaurantAdminDashboard.vue` |
| `GET /products`, `PUT /products/links`, `PUT /stock` | `pos.service.js`, `pos.controller.js`, `pos.routes.js`, `pos.validators.js`, `pos-sync-log.model.js` (24 h `sync_id` memory) |
| Stock taken at checkout, put back once on cancel | `src/modules/orders/order-stock.js`, `order.service.js`; `Order.business_id`, `voucher_discount`, `cancel_reason`, `stock_restored`; `OrderItem.stock_decremented` |
| Cart refuses more than is left, marks out-of-stock lines | `src/modules/cart/cart.controller.js` |
| Provider Disconnect turns stock tracking off (links kept) | `pos-connection.service.js` |
| "Stock (from POS)" for the provider; "Out of stock" for customers on the web | `RestaurantAdminDashboard.vue`, `Frontend/src/lib/stock.js`, product card, quick add, shop, categories, product detail, search and cart pages |
| Tests | `tests/pos-products-stock.test.js` |

Phase 3 (orders): `GET /orders` and `PUT /orders/:id/status` in `pos.service.js`,
`pos.controller.js`, `pos.routes.js`, `pos.validators.js`; `orderService.updateOrderStatus`
takes optional `{ from, businessId, reason }` for the atomic, guarded POS change (existing
callers unchanged, same notifications). Tests: `tests/pos-orders.test.js`.

Switching POS off (admin) keeps stock tracking: tracked items keep their last number and
still sell down until the POS sends again.

Still open on the Shop365 side for Phase 2:

- **Mobile app** (`mobile/`): show "Out of stock" and block adding for tracked items with
  stock 0 (product card, quick add, product detail pages), show `out_of_stock` cart lines
  and the 409 messages in cart and checkout, and add `track_stock`, `stock_quantity`,
  `in_stock` and `out_of_stock` to its API types. The server already refuses to oversell,
  so this is about clear messages, not safety.
- Web cart: raising a quantity past the stock is refused, but `cartStore.updateItemQuantity`
  hides the error, so the customer sees no message.
- Older orders have no `business_id`; the backfill script (guide 6.2) was not written or
  run. Only orders placed after deploy count for `orders_seen_until`.

Phase 0 done in code:

- Login required, with role and ownership checks, on every write route in guide 6.1 item 3.
  A provider may change products of its own business and of its sub-businesses. One
  exception found by checking every caller: `/upload/image` is open to every signed-in user
  (customers upload payment screenshots). The legacy ERP import (`/pos-products`, the admin
  "POS Products" page and `POS_PRODUCTS_URL`) was removed on 2026-12-17: the owner does not
  use it; shops connect their own POS instead.
- Cart quantities: whole numbers 1-999 when adding, changing and ordering.
- Rate limits: 20 failed sign-ins, 20 sign-ups or password resets per 15 minutes per IP;
  1000 calls a minute per IP on `/api`; `TRUST_PROXY=1` (nginx).
- `helmet` headers (uploaded images still load on other sites); JSON body limit 1 MB
  (50 MB only for the bulk grocery import).
- JWT default expiry `30d` in `config/env.js` and `.env.example`.

**Still to do by the owner or the Shop365 developer (not done, on purpose):**

| # | What | Why it was not done in code |
|---|---|---|
| 1 | Untrack `.env` files from git and rotate every secret in them (MongoDB password, `JWT_SECRET`, Cloudinary keys; restrict the Google Maps key) | Removing a tracked `.env` deletes it on the server at the next `git pull`; rotating needs the real accounts |
| 2 | Password reset (`POST /api/update-password`) sets a password for any phone number without a code | Needs an SMS or OTP service, or a decision to switch it off |
| 3 | CORS import bug in `app.js` (marked TODO) | Fix only after `CORS_ORIGINS` on the server lists every web and app origin, or the website breaks |
| 4 | `JWT_EXPIRES_IN=9999d` in the server `.env` | The code default changed, but the server value wins; change it there. The web and mobile apps do not send the user to login on a 401 yet |
| 5 | `node_modules/` is tracked in git | `npm install` changes tracked files; keep those changes out of commits, or stop tracking `node_modules` |

Deploy order: back up the database, deploy `Backend-Node` (`npm install` adds
`express-rate-limit` and `helmet`), deploy `Frontend`, then in the admin panel: Providers →
POS → switch POS allowed on. The shop owner then connects from their own POS Connection page.
