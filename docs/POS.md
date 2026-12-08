# Grocery POS

How the shop works in this app: products, stock, purchasing, selling and
reports. For code layers see [ARCHITECTURE.md](ARCHITECTURE.md); for staff
accounts see [AUTH.md](AUTH.md).

## Roles

The manager runs the shop. The super_admin (owner) can do everything the manager
can, and also manages staff accounts and shop settings, which the manager cannot.

| Action | super_admin | manager | cashier |
|---|---|---|---|
| Staff accounts, shop settings | yes | no | no |
| Products, categories, stock, transfers, expiry | yes | yes | no |
| Suppliers, purchase orders, receiving, supplier payments and their voids | yes | yes | no |
| Reports (total sales, profit, stock value, supplier dues) and cost prices | yes | with `reports` | own sales today, on the Dashboard, no cost |
| Sell at the till (`/pos`) | yes | yes | yes |
| Sales list and receipt reprint | all sales | all sales | own sales |
| Void a sale, record a return | yes | yes | no |

On **Staff**, the super_admin can switch off, per manager, any of these actions
(products and categories, stock, transfers, suppliers, supplier payments,
purchase orders, receiving, voids and returns, selling, reports and profit). New
managers start with everything on. See [AUTH.md](AUTH.md#manager-permissions).

**Cost visibility.** The shop's own costs (average and last cost, margins, profit,
stock value, movement unit cost, count variance values, conversion values, sale
line cost) follow the `reports` permission: the super_admin always sees them, a
manager only with `reports` on, a cashier never. Without it the API omits those
fields and the UI hides their columns. Supplier bill prices (purchase orders,
receiving, supplier statements and payments, supplier returns) stay visible to
managers with the purchase permissions. See [AUTH.md](AUTH.md#cost-visibility).

The backend checks every role and permission on every request; the UI only hides
what a user cannot use.

## Money and quantities

- Money is stored as whole **paisa** (Rs 12.50 is `1250`). No floating point.
- Quantities are whole **base units**: grams (weight), millilitres (volume) or
  pieces.
- A product's `salePrice` is per kg, per L or per piece. A line costs
  `quantity × salePrice ÷ 1000` (or `÷ 1` for pieces), rounded half up.
- A bill total is rounded to the nearest rupee; the difference is stored as
  `roundOff`.
- `backend/src/lib/pricing.js` and `frontend/src/lib/pricing.js` hold the same
  maths and share one test table.

## Products and sale units

Each product has one sale price and a list of **units**. A unit has a label, the
quantity it contains, an optional barcode and an optional fixed price. All units
of a product share the product's one stock.

| Example | Units |
|---|---|
| Daal Mash, Rs 480/kg | 250 g, 500 g, 1 kg. Prices follow the rate: Rs 120, Rs 240, Rs 480 |
| Atta, Rs 120/kg | 5 kg (Rs 600), "10 kg bag" with a fixed price of Rs 1,150 |
| Excel Surf, Rs 500 | "Regular" (barcode A, Rs 500) and "Promo" (barcode B, fixed Rs 450) |
| Biscuits, Rs 50 a packet | "Packet" and "Box of 8" (Rs 400, takes 8 packets from stock) |

- A unit without a fixed price follows rate changes. "Use auto price" removes a
  fixed price.
- **Generate** creates an unused in-store EAN-13 barcode (prefix `2`). A barcode
  may not start with `INV-` or `OFF-`: those prefixes belong to receipt and
  offline slip numbers, so a scanned code is never both a product and a receipt.
  **Print labels** prints name and barcode on 50 mm labels; the price is optional
  ("Show price on labels", off by default).
- **Shop only** marks fresh items such as meat. They are never kept in the
  warehouse: they cannot be transferred, and purchase orders receive them into
  the shop.
- Low-stock alerts are set per location. The product list can filter by low
  stock.
- `unitType` (weight, volume, piece) cannot change after the product is created.
- **Delete** (row menu, `catalog` permission): `DELETE /api/products/:productId`
  removes the product and its stock rows only when nothing refers to it: no stock
  on hand, no stock movement, sale, purchase order (drafts too) or stock count, and
  no other product's conversion recipe. Otherwise it is 409 `PRODUCT_IN_USE` and the
  dialog offers **Deactivate instead**. A delete is logged as `product.delete`.

### Packs

A unit is also a **pack** when the shop buys and sells it as one, for example
Surf Excel "Regular" and "Offer": two units of one product, each with its own
company barcode, sharing one stock and one cost.

- Purchase order lines can be per pack (see Purchasing), so the shop knows how
  many of each pack came in.
- **Packs** (Products row menu, products with units; management, no permission
  switch) shows per pack what was bought, sold and returned in a date range (this
  month by default). `GET /api/products/:productId/packs?dateFrom&dateTo` (shop
  days, today when left out; 404 `PRODUCT_NOT_FOUND`) gives `{ packs: [{ unitId,
  label, barcode, unitQuantity, bought, sold, returned, left }], shopQuantity,
  warehouseQuantity }`, without cost fields.
  - **Bought**: the stocked quantity (received less kaat) of that pack's lines on
    orders received in the range, divided by the pack size, so 18 pieces on a
    "Carton of 12" line count 1.5.
  - **Sold**: the packs (`count`) on completed sales made in the range. Voided
    sales and return bills do not count.
  - **Returned**: the packs put back in stock in the range, by return date:
    restocked returns on sales (whenever sold) and return bills (`RFD-`).
    Returns not put back in stock do not count.
  - **Left (estimate)** = bought - sold + returned. Counts, damage and other
    adjustments change only the total stock, which the dialog shows below
    (shop + warehouse now).
  - The last row, **No pack**, holds loose lines and lines of a pack the product
    no longer has, in base units (`unitId` null, shown in kg, L or pieces).

## Stock

There are exactly two locations: **warehouse** and **shop**. Every change writes
a row in the stock ledger (**Inventory → Stock movements**) with the balance
after it. Stock goes below zero only through a sale the cashier allowed past the
stock (see Selling); any other change that would do so is rejected as a whole.
The next stock in (receive, transfer, adjustment) fills a minus first: a new
expiry batch gets only what is left above zero, and the average cost ignores the
minus (it was already sold at the old cost). Reorder counts the minus, and the
Products list marks that location **Minus stock**.

- **Adjust stock** (product menu): opening stock or stock in (with optional cost
  and expiry date), wastage, damage, expired, count correction (enter the counted
  quantity) or other.
- **Transfers** move stock between the warehouse and the shop in one step.
  Scanning a unit barcode adds that unit's quantity.
- **Expiry**: stock that arrives with an expiry date is kept as a batch. Sales,
  transfers and removals use the batch that expires first. **Inventory → Expiry**
  lists expired and soon-expiring batches; **Remove** takes a batch out as expired.
  The till warns when a product has expired stock in the shop.
- **Stock counts** (**Inventory → Stock counts**, permission `stock`): a count
  (`CNT-000001`) lists every active product of one location (or one category)
  with its stock when the count starts. Scanning a unit barcode adds that unit's
  quantity to the line; typing sets it. Saving a line snapshots the stock at that
  moment as its `systemQuantity`, so sales made after the shelf was counted are
  not treated as variance. Work is saved and can be continued later.
  **Complete** runs in one transaction: each counted line whose count differs
  from its snapshot gets a `count_correction` adjustment of that difference (a
  shortage leaves the earliest-expiring batches first). Lines left empty do not
  change. The count keeps each line's variance (counted − snapshot) and its
  value at the average cost, and shows shortage, excess and net totals (values
  only for users who may see cost, see below).
  **Cancel** closes an open count without touching stock.
  API: `GET/POST /api/inventory/counts`, `GET /api/inventory/counts/:id`,
  `PATCH /api/inventory/counts/:id/lines` (`{ items: [{ productId,
  countedQuantity }] }`, null clears a line), `POST .../complete`, `POST
  .../cancel`. Completing an already completed count returns it unchanged.
- **Conversions** (**Convert stock** in the product menu, permission `stock`)
  turn stock of one product into another at one location in one transaction,
  for example one "Atta 50 kg bag" into 50 kg of "Atta (loose)". The source
  leaves as `convert_out` (earliest-expiring batches first) and the target
  arrives as `convert_in`; the share that came from batches gets a batch with the
  earliest expiry taken, the rest is untracked. The value taken out (source
  avgCost × quantity) becomes the target's cost per kg, L or piece and is
  weighted into its avgCost; a source with avgCost 0 carries no value and leaves
  the target's avgCost unchanged. Both products must be
  active and different; shop-only products cannot be converted in the warehouse.
  A product can save a recipe (`conversion: { toProductId, quantity }`, base
  units of the target per price unit of the source) that pre-fills the dialog.
  The cost preview, value and new cost are shown only to users who may see cost.
  Each conversion is numbered `CNV-000001`, written to the audit log and listed
  in **Inventory → Conversions**. API: `GET/POST /api/inventory/conversions`
  (`{ location, from: { productId, quantity }, to: { productId, quantity },
  note?, clientRequestId }`).
- Every stock change accepts a `clientRequestId`, so a retried request is applied
  only once.

## Purchasing

- **Suppliers** have a balance: what the shop owes them. It starts at the opening
  balance, grows with each received order (including its taxes) and shrinks with
  each payment.
- **Purchase orders**: `draft → ordered → received`, or `cancelled` from draft or
  ordered. Only drafts can be edited.
- In the order form (new, draft edit and direct stock-in), scanning a unit barcode
  makes a pack line for that unit with the unit's quantity; scanning it again adds
  to that line (scanning a "Box of 8" twice gives "Biscuits · Box of 8" with 16
  packets). A product picked from the search gets a line without a pack. For a
  product with units, each line has a pack list under its name (**No pack** or
  one of its units; its accessible name is "Pack of" plus the line's name).
  Quantity stays in base units and cost per kg, per L or per piece. An order
  item takes an optional `unitId`; the line keeps it with a `unitLabel` snapshot. Each product and pack may appear once per order (400
  `VALIDATION_ERROR` "Each product or pack can appear only once"; the form says
  "... is already on the list."), and a unit the product does not have is 400
  `UNIT_NOT_FOUND`. Every pack goes into the product's one stock.
- **Purchase history**: the order form and the Receive dialog have a **Last cost** column
  with the product's newest purchase (cost and date, or "Not bought before") and a
  **History** button that lists every delivered purchase, newest first:
  date, supplier, PO number, the pack (`unitLabel`, for a pack line), quantity
  bought (and kaat), cost per price unit and line total (and its tax share). These
  are the supplier's bill prices, so they follow the purchase order rules
  (managers and the owner), not the reports switch.
  `GET /api/purchase-orders/last-purchases?productIds=a,b` (at most 200) returns
  `{ lastPurchases: { [productId]: purchase } }` without never-bought products;
  `GET /api/purchase-orders/purchase-history?productId&page&limit` pages through one
  product. Only received orders with a received quantity above 0 count.
- **Receive** is one click in one transaction: each line can change its quantity
  (0 = not delivered), cost and expiry date. Stock goes in (shop-only products to
  the shop, the rest to the warehouse), the average cost updates, the supplier
  balance grows and an optional payment made now is recorded. A second Receive
  of the same order is rejected.
- **Kaat** is stock lost before it reaches the shelf (sacking, dust, moisture or
  torn packets, for example 2 kg short on a 50 kg bag). Each received line can
  record a `kaatQuantity` in base units, up to the received quantity. The supplier
  is still billed for the full received quantity, but only the rest goes into
  stock, and the full line cost is spread over that rest for the average and last
  cost. A line that is all kaat is billed but adds no stock and leaves costs as
  they were. The kaat is kept on the purchase order line.
- **Purchase taxes** (GST and the like) are typed in per bill, there is no tax
  list in Settings. Each is `{ name, type, value }`: `percent` in basis points
  (1750 is 17.5%, at most 10000) or `fixed` in paisa (at most Rs 10 lakh); at
  most 10 per order, names trimmed, non-empty and unique ignoring case (400
  `VALIDATION_ERROR` otherwise). Create and draft edit take `taxes` (needs
  `purchaseOrders`); on a draft edit a sent `taxes` list replaces them, left
  out the draft keeps its taxes and only the amounts follow new lines. The order
  stores the snapshot `taxes: [{ name, type, value, amount }]`. Percent taxes
  apply to the goods subtotal (rounded half up), a fixed tax once per bill.
  `orderTotal` and `receivedTotal` include the taxes. Orders saved before
  taxes have none; older snapshots that still carry a `taxId` load fine (it is
  not returned).
- On **Receive** (needs `receivePurchaseOrders`), the body may send `taxes`
  (same rules) to replace the order's taxes with the final bill; left out, the
  order's taxes apply. Percent taxes are recomputed on the received subtotal and
  fixed taxes stay. The receive audit entry has a `taxes` change with the final
  taxes and amounts (only when there are taxes). The supplier balance grows by the full total. The tax total is
  split over the delivered lines in proportion to their cost
  (`splitByWeight`, shares add up exactly) and kept as each line's
  `taxAmount`. A line's landed cost per price unit is (line cost + its tax share)
  over the stocked (net of kaat) quantity; it sets `avgCost`, `lastCost` and the
  movement `unitCost`, so kaat raises the tax-inclusive cost. Several lines of one
  product (for example two packs) are averaged in one after the other, in line
  order, and `lastCost` is the last such line's landed cost. Supplier returns cap
  and default the cost at the tax-inclusive received cost before kaat (the debit
  note credits back the tax paid on those goods). Reorder suggestions and the
  kaat report keep the supplier's pre-tax cost.
- **Direct stock-in** creates the order and opens Receive at once, for goods that
  arrive without an order (for example the daily chicken delivery).
- Supplier detail shows the statement (purchases, payments, running balance),
  payments and the supplier's orders.
- **Reorder** (Purchasing → Reorder, `GET /api/reports/reorder?days=14`, 1 to 90,
  default 14; needs the `reports` permission) suggests what to order for each
  active product: sales over the last 30 days (less returns) × `days` ÷ 30,
  rounded up, minus the stock at both locations. A product at or below its
  total low-stock threshold (warehouse + shop) gets at least threshold × 2 minus
  stock, even without sales. The quantity is rounded up to whole first units (for
  example whole boxes). Each row has the last supplier and cost from the latest
  received order line (no supplier when it is inactive or there is none; the
  cost then falls back to the product's last cost). With the `purchaseOrders`
  permission, ticking rows and **Create draft orders** makes one draft per
  supplier through `POST /api/purchase-orders`; rows without a supplier ask for
  one first.
- **Supplier returns** (debit notes, `RET-000001`) send damaged or wrong goods
  back from the warehouse or the shop (Returns tab, `POST /api/suppliers/:id/returns`,
  `GET .../returns` and `GET .../returns/:returnId`). One transaction takes the
  stock out (`supplier_return` movements, never below zero, else
  `INSUFFICIENT_STOCK`) and lowers the supplier balance by the total. Only products
  received from this supplier can go back (else `PRODUCT_NOT_FROM_SUPPLIER`); a
  line's cost defaults to its latest received cost from this supplier, including
  its taxes, and can be lowered, not raised (`COST_ABOVE_LAST_RECEIVED`). Needs both `purchaseOrders`
  and `supplierPayments`, since it lowers what we owe. The balance may go below zero: the supplier owes us
  ("They owe us"). Returns show on the statement, can be printed as a debit note
  and are in the audit log. Retrying the same `clientRequestId` applies it once.

## Selling (`/pos`)

- Scan a barcode or search by name or SKU. A unit barcode adds that unit at its
  price, so a promo barcode sells at the promo price.
- Picking a product opens its units and a **custom quantity** (for example 1.5 kg
  priced from the rate). Each unit button also shows how many of that unit the
  shop stock makes, "Enough for N" (with 15 kg of atta in the shop, a 5 kg bag
  shows "Enough for 3" and a 10 kg bag "Enough for 1"), or "Not enough in shop"
  below one unit (minus stock counts as none).
- **Offer savings.** A sale line of a unit with its own fixed price
  (`priceOverride`) charged below its automatic price (unit quantity × the
  product rate when the server records the sale, at sync for an offline sale)
  stores that automatic price as `regularPrice`. No other line has one, so a unit
  without a fixed price sold offline before a rate rise is not an offer. The cart
  shows such a unit as "Offer · Rs 470 (Rs 30 off)" (per unit). The receipt
  prints "Offer: Rs 30 off" under the line ((`regularPrice` - `unitPrice`) ×
  count) and "You saved Rs X" after the totals: the offer savings plus the bill
  discount, only when above 0. The sale page shows the same amount as **Customer
  saved** (not on return bills).
- Discount: a cashier can give up to the `maxCashierDiscountPercent` in
  settings; the manager and super_admin can discount up to the subtotal.
- Payment: cash by default, with cash received, quick amounts and change. An
  empty cash field means the exact amount, so a sale can complete as soon as the
  cart has items. **Other** (next to the quick amounts, Alt+O) takes the bill by
  JazzCash, Easypaisa, Bank transfer or Card instead: the cash box, quick amounts
  and change make way for "Paid by JazzCash: Rs X", an optional **Reference** (for
  example the transaction ID, up to 40 characters) and a **Cash** button back.
  One method per bill (no split cash and card); a khata customer can still put
  part on khata and pay the rest by the chosen method. F4 and Alt+X switch back
  to cash. Every new sale starts on cash.
- `POST /api/sales` takes `paymentMethod` (`cash` default, `jazzcash`,
  `easypaisa`, `bank`, `card`) and `paymentReference` (trimmed, at most 40
  characters, non-cash only). Cash needs `cashReceived` (at least the amount due,
  else `CASH_INSUFFICIENT`). A non-cash bill pays exactly the amount due (total
  less khata): `cashReceived` is left out or equal to it (else 400
  `PAYMENT_AMOUNT_MISMATCH` with `amountDue`), and the sale records
  `cashReceived` 0 and `change` 0. Sales saved before payment methods existed
  read as cash. `GET /api/sales` filters by `paymentMethod` and each row has it.
  Shortcuts (one list in `frontend/src/features/shortcuts/shortcuts.js` drives both the keys
  and the help): F2 search, F4 cash, F6 price check, F8 complete and print, F9
  complete sale, Esc clear the cart, Alt+H hold the bill, Alt+R held bills, Alt+C customer, Alt+I discount, Alt+K khata
  amount, Alt+X exact cash, Alt+O other payment, Alt+S Sales, Alt+B back to the dashboard (managers).
  Till keys also work while typing, but not inside a dialog or an open picker. On
  the receipt: Alt+P print, Alt+N new sale.
- Page shortcuts, on every page except the till and never while typing or inside
  a dialog: Alt+1 Dashboard, Alt+2 Point of sale, Alt+3 Sales, Alt+4 Customers,
  Alt+5 Reports, Alt+6 Products, Alt+7 Purchase orders, Alt+8 Transfers. Each
  works only for a user who sees that page in the menu (same roles and
  permissions as `nav-items.js`). Alt+digit was chosen because Chrome
  and Edge on Windows do not reserve it, it is one chord, and the number stays
  the same for every role.
- The keyboard button in the till bar and in the app header (or `?` when not
  typing) lists the shortcuts the signed-in user can use, grouped Till, Receipt,
  Navigation and General.
- **Hold** (Alt+H) parks the bill on the till, with an optional note, so the cashier
  can serve the next customer; **Held bills** (Alt+R) lists them (note or "Bill n",
  items, total at today's prices, time, who held it) to resume or delete. Held bills
  live in the browser's localStorage (`pos-held-bills`), so they stay on that till
  across a reload; at most 20 at a time, and they hold no stock. Resuming while the
  cart has items puts the current bill on hold in its place. A held bill keeps its
  sale request id, so a sale it already made cannot repeat. The checkout fields
  (discount, customer, cash) are not held.
- **Price check** (F6) opens a panel where a scanned or typed product shows its
  rate, unit prices (the scanned unit highlighted) and shop stock, without
  touching the cart.
- Online, prices always come from the server. If they changed since the till
  loaded, the sale is rejected with the new total and the cart shows the new
  prices. Offline the till's saved prices stand (see Offline till).
- A sale with too little shop stock first gets 409 `INSUFFICIENT_STOCK` with, per
  short product, `requested`, `available` (shop), `warehouseAvailable` and
  `shopOnly`. The till asks **Take from the warehouse?** when the warehouse covers
  the rest, or **Not enough stock, even in the warehouse** (each line says which
  stock goes to what minus). Confirming sends the same sale again with
  `allowShortStock: true`: the shop stock goes first, the rest comes from the
  warehouse even below zero, and a shop-only product goes below zero in the shop.
  Each sale line keeps its `warehouseQuantity`, so a void puts the stock back where
  it came from (a return goes to the shop). **Cancel** keeps the cart with the
  short lines marked. A retried sale is never charged twice.
- The receipt prints on 80 mm paper and can be reprinted from **Sales**.
  **Complete & print** completes the sale and opens the print dialog for its
  receipt in one click.
- On **Sales**, clicking a sale's row opens it: the items sold, the time, the
  cashier, the totals, how it was paid (with the reference) and any returns. The
  list has a **Payment** column and a payment filter. The receipt shows "Paid by:
  JazzCash (Ref ...)" instead of Cash and Change for a non-cash bill.
- The receipt ends with a barcode of its invoice number. On **Sales**, scanning
  it (or typing the number, such as `12` or `INV-000012`, or an offline slip
  number such as `OFF-K7Q2-000001`) and pressing Enter opens that sale: what was
  bought, when and by which cashier. A cashier can open only their own sales.

### Scale barcodes

A label scale at the meat or daal counter weighs an item and prints an EAN-13
label: prefix (2 digits) + the product's scale code (5 digits) + the weight in
grams (5 digits) + the EAN-13 check digit. Scanning the label at the till (or in
the price check) adds that product as a custom quantity of that exact weight,
priced from its rate.

- Setup: a super_admin turns on **Scale barcodes** in **Settings** and sets the
  prefix (21 to 29, default `27`; `20` belongs to the in-store barcodes that
  **Generate** creates) and the scale code digits (4, 5 or 6, default 5; the
  weight takes the rest of the 10 digits, so with 6 code digits the weight is
  limited to 9.999 kg). Then each weighed product gets a **Scale code** (1 to
  99999, unique, weight products only) in its form, and the same number is set
  as the product number on the scale. A scale code must fit the code digits
  (`SCALE_CODE_TOO_LONG`, 400), and the code digits cannot be lowered while a
  product has a longer scale code (`SCALE_CODES_TOO_LONG`, 409, with the count).
- Example: Mutton, Rs 2,000/kg, scale code `1234`. The scale prints
  `2701234012354` for 1.235 kg: prefix `27`, code `01234`, weight `01235` g,
  check digit `4`. The till adds Mutton 1.235 kg for Rs 2,470.
- A unit barcode always wins over a scale label. A label whose code no product
  has shows "No product has scale code 01234". A wrong check digit or prefix is
  treated as an ordinary unknown code.

### Offline till

The server is hosted, so the shop's internet can fail while the server is fine.
The till then keeps selling for the whole day, cash only, and syncs later.

- **Opening offline.** A service worker (`vite-plugin-pwa` in
  `frontend/vite.config.js`, registered in `frontend/src/main.jsx` in production
  builds only) caches the app shell. The till catalog and the settings are saved
  in IndexedDB (`frontend/src/lib/idb.js`: database `grocery-pos`, stores
  `keyval` and `queue`) on every load and used when the server gives no response.
  The signed-in user (never a token) is saved too: when the session refresh gets
  no response at start, the app opens for that user if they signed in, or opened
  the app online, on this browser in the last 24 hours, and gets a real session
  as soon as the server answers. Signing out clears the saved user, and signing in
  needs the server. The till counts as offline while the browser is offline or
  the last request got no response (`useOnline`).
- **Selling.** Offline the checkout takes cash from a walk-in customer only (no
  customer, khata or **Other**; it says "Cash sales only while offline. Khata
  and other payment methods need the internet."). The prices are those of the
  last catalog the till downloaded, and they are final for that sale; once
  online, new prices apply. A cash sale whose request gets no response is saved offline
  as well, with the same `clientRequestId`, so a sale that did reach the server
  is not recorded twice. A khata or non-cash sale then says "Could not reach the
  server, and khata and other payment methods need it." and keeps the cart.
- **Temporary slip.** An offline sale is numbered `OFF-XXXX-000000` (for example
  `OFF-K7Q2-000001`): 4 random letters or digits made once per browser, then a
  counter of that till. The receipt shows **Slip** instead of **Invoice**,
  "Temporary slip. Your invoice number is given when the shop is back online."
  and a barcode of the slip number. The till's saved shop stock goes down at once.
- **Refunds offline.** **Return (Alt+T)** refunds items without a receipt in
  cash at the saved prices and saves the refund on the till ("Refund saved on
  this till: give Rs X back in cash. It syncs when the internet is back."). It
  needs the same manager or owner with `voidsAndReturns` as online. A receipt
  return needs the internet ("Returns from a receipt need the internet. Without
  it, scan or search the items to refund them.").
- **Sync queue.** Bills wait in the `queue` store of this browser, per user: the
  server records whoever sends a bill, so a bill syncs only while the user who
  made it is signed in on this till. Sync runs on every signed-in page, at start,
  when the till is back online and every 30 s while that user has bills waiting,
  one bill at a time, oldest first. No response or a 401 stops the run (the bills
  stay waiting); any other refusal marks that bill failed with the server's
  message and the run goes on. Failed bills are not retried by themselves.
  Signing out keeps the queue.
- **At the till.** Offline, the header shows a badge **Offline · prices from
  ...** with the date and time the saved catalog was downloaded. While bills
  wait, a button such as **2 to sync** opens **Offline bills**: every bill on this
  till (its slip number, or "Refund"), its time, user, amount and status
  (**Waiting** or **Failed** with the reason), "Syncs when ... signs in." for
  another user's bill, and **Sync now**. The user who made a failed bill can
  **Retry** it; the manager and owner can remove a failed bill (bin button, then
  **Remove bill**), which loses it for good.
- **API.** `POST /api/sales/offline` (`sell`) `{ clientRequestId, offlineNo,
  soldAt, items, discount?, cashReceived, expectedTotal }`, and `POST
  /api/sales/returns/offline` (management + `voidsAndReturns`) `{
  clientRequestId, returnedAt, items, expectedTotal, reason? }`. Each item is an
  item of `POST /api/sales` plus the `unitPrice` the till charged (of one unit,
  or the rate per kg, L or piece). `offlineNo` must match `OFF-XXXX-000000` in
  capitals; `soldAt` and `returnedAt` are ISO date-times at most 5 minutes ahead
  and at most 30 days old. There are no payment method or customer fields.
- **Sync rules.** The till's prices stand: each line is priced at its
  `unitPrice`, so a total the lines do not add up to is 400 `TOTAL_MISMATCH`
  (with `total`), never `PRICE_CHANGED`. A product deactivated since is accepted;
  a missing product is `PRODUCT_UNAVAILABLE` and a removed unit `UNIT_NOT_FOUND`.
  The cashier discount cap and `CASH_INSUFFICIENT` apply as online. A sale is
  never refused for stock (as with `allowShortStock`). It gets the next `INV-`
  number, keeps `offlineNo`, is dated `soldAt` (`createdAt`) and records
  `syncedAt`; a refund becomes the next `RFD-` return bill dated `returnedAt`.
  A retried request returns the recorded bill (200, stock taken once), and the
  `clientRequestId` of a sale already made online returns that sale. Another
  request with an `offlineNo` already synced is 409 `OFFLINE_NO_TAKEN`.
- **Audit.** A synced sale with lines charged at another price than the server's
  at sync writes one `sale.offline_price` entry ("Offline sale at an older
  price"), one change per such line (product and unit label) from the server's
  price to the till's.
- **Finding it later.** `GET /api/sales?search=` also matches an exact slip
  number (any letter case), so scanning the slip on **Sales** or in **Return**
  opens the synced sale. The Sales list shows the slip number under the invoice
  and the sale page has an **Offline slip** row. Reports count the sale on the
  day it was sold.
- **Deployment.** Service workers run only over HTTPS (or `localhost`), so the
  hosted server (Linode) must serve the app over HTTPS, and the till must have
  been opened online once. Clearing the browser's site data on the till deletes
  the saved catalog, session and every bill not yet synced.
- **Known limits.** The stock movements of a synced bill are dated at sync time
  (the sale or return keeps the time it was made), and a line's cost is the
  average cost at sync. A bill older than 30 days cannot sync.

## Voids and returns

- **Void** cancels a whole sale and puts its stock back in the shop. Only a sale
  without returns can be voided.
- **Return** takes back part of a sale. The refund is worked out from the price
  paid after the bill discount and cash rounding (the sale's total), and returns
  made in steps add up exactly to a full return. A line sold as a unit (for
  example a "Box of 8") is returned in whole units. Untick **Back to stock** for
  items that cannot be sold again (for example spoiled meat).
- **Return at the till** (staff with the voids and returns permission):
  **Return (Alt+T)** on the till opens one window for both cases.
  - Scanning a receipt (`INV-000012`, or the slip `OFF-K7Q2-000001` of a synced
    offline sale, or typing it) finds that sale and opens its **Return items**
    window, as from the sale page. A voided sale, an unknown number or a fully
    returned sale is explained in the window. Offline, see Offline till.
  - Without a receipt, items are scanned or searched like at the till (a unit
    barcode adds that unit, a loose item asks how much) and priced at today's
    prices. `POST /api/sales/returns` `{ clientRequestId, items, expectedTotal,
    reason? }` (items as in a sale) refunds the cash-rounded total in cash, puts
    every item back on the shop stock (`sale_return` movements) and saves a
    return bill `RFD-000001` (status `return`, its one return holding every
    line). A changed price gives 409 `PRICE_CHANGED` with the new `total` and
    refreshes the till prices; a retried request is not refunded twice.
  - Reports sum only `completed` sales and count returns by return date, so a
    return bill lowers revenue by its refund and brings back the cost of the
    restocked items, without adding a sale. **Sales** lists it with the
    **Returns (no receipt)** filter. It cannot be voided or returned again.
  - A receipt scanned into the sale search shows a hint to use **Return** instead.
- A void or return of a khata sale lowers the customer's khata first; only the
  rest is handed back.
- The rest goes back by the sale's own payment method: cash for a cash sale,
  otherwise the sale page says "Rs X by JazzCash" (the shop sends it back that
  way). Void and return entries in the audit log carry the payment method.

There are no shifts: the till sells, voids, returns and takes khata payments
without opening a shift, and there is no Z report. Shift data saved by older
versions (the `shifts` collection, `shiftsRequired` in settings, `shift` on sales
and khata payments) is ignored.

## Customer khata

A khata is a customer's running credit account.

- **Customers** (needs `sell`) lists customers with search, active and "Owes
  money" filters. Each customer has a name, an optional unique phone
  (`CUSTOMER_PHONE_TAKEN`, 409), address, notes, a **credit limit** and a balance.
- **Credit limit:** the most the customer may owe. **0 means no credit at all.**
  Only a user with the `customers` permission can set it; a cashier can add a
  customer from the till, always with limit 0.
- **At the till**, pick a customer in checkout and enter the **On khata**
  amount. The rest is paid now, in cash or by the chosen method. A sale over the limit is rejected with 409
  `CREDIT_LIMIT_EXCEEDED` (details: `creditLimit`, `balance`, `available`);
  limit 0 gives "No credit limit set for this customer". An inactive customer is
  409 `CUSTOMER_INACTIVE`. The receipt shows the customer, the khata part and
  their new balance.
- **Payments:** cash paid against the khata (`KP-` numbers). More than the
  balance is 400 `CUSTOMER_OVERPAYMENT`. Voiding a payment (`customers` permission) puts the amount back on the khata.
- **Statement:** every sale, return, void and payment in a date range with the
  opening and closing balance. It prints as a khata statement.
- Customer create and change, and payment create and void, are in the audit log.

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/customers` | signed in | `page, limit, search, status, hasBalance` |
| POST | `/api/customers` | `sell` (`customers` to set a credit limit) | -> 201 `{ customer }` |
| GET | `/api/customers/:customerId` | signed in | `{ customer }` |
| PATCH | `/api/customers/:customerId` | manager + `customers` | `{ customer }` |
| GET | `/api/customers/:customerId/statement` | signed in | `dateFrom, dateTo` |
| GET | `/api/customers/:customerId/payments` | signed in | Paged payments |
| POST | `/api/customers/:customerId/payments` | `sell` | `{ clientRequestId, amount, note? }` -> 201 |
| POST | `/api/customers/:customerId/payments/:paymentId/void` | manager + `customers` | `{ reason }` |

## Reports

**Reports** shows sales totals for a date range (in the shop's time zone, this month
by default), top products, stock value at average cost, and what is owed to suppliers.

**Sales by day** (`GET /api/reports/sales-by-day?dateFrom&dateTo`, default this month
up to today, at most 366 days, else 400 `RANGE_TOO_LONG`) gives `{ dateFrom, dateTo,
days, hours, totals }`. Each day (zero days included) has `saleCount`, `netSales`,
`refunds` (by return date), `revenue` (net sales less refunds) and `grossProfit`,
with the sales summary's rules, so `totals` equal the summary (and the profit report's
revenue and gross profit) for the same range. `hours` has 24 rows (`hour`, `saleCount`,
`netSales`) by bill time. **Sales by month** (`GET /api/reports/sales-by-month?year`,
default the last 12 months up to today) gives `{ dateFrom, dateTo, months, totals }`
with the same fields per `month` (`YYYY-MM`). Both need the `reports` permission.
**Top products** (`GET /api/reports/top-products`) takes `sort=revenue` (default) or
`sort=quantity` (kg, L and pieces compared alike).

The **Dashboard** of the owner, and of managers with the `reports` permission, shows
this month against last month (same days), daily and monthly sales charts, top
products and sales by category. Cashiers keep their own sales today. Every chart has a
screen reader summary; the Reports page also shows each chart's numbers as a table.
The kaat report (`GET /api/reports/kaat`) totals kaat by product and supplier
for orders received in the date range, valued at each line's received cost.

**Profit** (`GET /api/reports/profit?dateFrom&dateTo`) gives `totals`,
`products` and `categories`, each with `revenue`, `cost`, `grossProfit` and
`margin` (%, one decimal, null without revenue). Revenue is each sold line's
share of its bill total (after the bill discount and round-off; the shares of a
bill add up to its total exactly), less refunds given in the range. Cost is the
lines' `lineCost`, less the cost of returns put back in stock. The totals match
the sales summary's gross profit. Products are grouped by their current category.

**Dead stock** (`GET /api/reports/dead-stock?days=30`, 1 to 365, default 30)
lists active products with stock on hand and no completed sale in the last
`days` × 24 hours, with the stock per location and its value at average cost,
largest value first.

**Stock overview** (**Inventory → Stock overview**, `/inventory/stock`;
management with `reports`) lists each product's stock in the warehouse, the shop
and in total, its average cost, last cost and sale price, the stock value at
average cost, the retail value at the sale price per kg, L or piece (offer and
unit prices are not used), the expected profit (retail value less stock value)
and its margin %, and its sales in the date range (quantity, revenue and profit,
by the profit report's rules). Stock below zero counts as 0 in the values.
Active products are listed, and inactive ones that still hold stock or sold in
the range.
`GET /api/reports/stock-overview?dateFrom&dateTo&search&categoryId&location&sort&page&limit`:
`location` values one location only, `sort` is `value` (default), `revenue` or
`name`, `limit` 1 to 5000 (default 50). `summary` (the cards: warehouse, shop and
total stock value, retail value, expected profit and margin) covers all those
products at both locations, whatever the filters; `totals` (the totals row)
follows the filters. The page opens on this month (the API defaults to today),
and its CSV holds every filtered product.

**Product report** (`/inventory/stock/:productId`, from a product name on the
stock overview or **Product report** in the Products row menu, shown only with
`reports`) shows the product's stock now (**Minus stock** below zero), costs,
sale price and values as above; for the date range what it sold, its revenue,
cost of goods sold, profit and margin, refunds and quantity returned, and what
was bought (received quantity, kaat included, and its amount with tax); a **By
month** chart and table of the last 12 months (sold, revenue, profit, bought);
and the tabs **Stock history**, **Purchases**, **Sales** and **Price changes**.
API: `GET /api/reports/products/:productId?dateFrom&dateTo` (`{ product, period,
months }`, 404 `PRODUCT_NOT_FOUND`), `GET .../sales?page&limit` (the product's
lines on completed, voided and return bills, newest first) and `GET
.../price-changes?page&limit` (product edits of the sale price, a fixed unit
price, the average or the last cost from the audit log, one row per value,
newest first).

Every report table has a **CSV** button: the browser builds the file from the
table's rows and columns (UTF-8 with a BOM, so Excel shows Urdu names and the
rupee text correctly) and downloads it. **Print / Save as PDF** opens the
browser's print dialog with every table of the page; choose "Save as PDF" there.

**Product margins** (`GET /api/reports/margins`, optional `search` and
`categoryId`) lists every active product with its last cost, average cost, sale
price and margin (sale price less average cost, per kg, L or piece) and margin %.
Each unit with its own fixed price gets a row of its own (price, cost of its
quantity at average cost, margin). Flags: **No cost** (average cost 0), **Loss**
(negative margin) and **Low margin** (under 5%). The Reports page can search,
show only flagged products and export the table as CSV.

**Stock in boxes.** Where a product has a unit larger than one piece (or gram or
ml), stock is shown in its largest unit plus the rest, with the total after it:
83 biscuits with a "Box of 8" unit show as `10 × Box of 8 + 3 pcs (83 pcs)`.
Below one unit, the plain quantity is shown. This applies to the Products list,
dead stock, reorder, product margins, the quantity sold in profit by product, the
stock overview and the product report.

The sales summary (`GET /api/reports/sales-summary`) also has `byPaymentMethod`:
one row per method (`cash`, `jazzcash`, `easypaisa`, `bank`, `card`, zeros
included) with `saleCount`, `received` (bill totals less their khata part),
`refunds` (by return date, less the part taken off a khata) and `net` (received
less refunds). Old sales without a method count as cash. Reports shows it as the
**Payments** table (with CSV); the Dashboard shows it as **Payments today**, where
the cash one is "Cash in drawer today".

The **Dashboard** shows today's sales (a cashier sees only their own, without
profit) and, for the manager and super_admin, low stock per location and expired
batches.

## Demo data

```bash
pnpm seed                         # staff accounts
pnpm --filter backend seed:demo   # sample shop
```

`seed:demo` runs only outside production and only once. It adds 11 products
(including the examples above, shop-only chicken and an "Atta 50 kg bag" with a
conversion recipe to loose atta), two suppliers, a received order with 2 kg kaat
on 50 kg rice, a direct stock-in, an order waiting to be received, a transfer, an
expired and a soon-expiring batch, one opened atta bag, a supplier return of 2
damaged biscuit packets, and two khata customers (Bilal owes Rs 550). It turns on
scale barcodes (prefix 27; Chicken is scale code 101, Daal Mash 102) and prints an
example label. The cashier has three sales (one on khata) and took a khata
payment. A completed shop count of Daal & Chawal finds 200 g of daal
short. Cheeni sells on a low margin (flagged in the margins report), and products
such as Ketchup never sell (dead stock report).
