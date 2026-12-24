# Grocery POS

How the shop works in this app: products, stock, purchasing, selling, finance
and reports. For code layers see [ARCHITECTURE.md](ARCHITECTURE.md); for staff
accounts see [AUTH.md](AUTH.md).

## Roles

The manager runs the shop. The super_admin (owner) can do everything the manager
can, and also manages staff accounts and shop settings, which the manager cannot.

| Action | super_admin | manager | cashier |
|---|---|---|---|
| Staff accounts, shop settings | yes | no | no |
| Products, categories, stock, transfers, expiry | yes | yes | with `catalog`, `stock` or `transfers` |
| Suppliers, purchase orders, receiving and supplier payments | yes | yes | with the matching switch |
| Void a supplier payment | yes | with `voidSupplierPayments` (off until the owner turns it on) | with `voidSupplierPayments` |
| See cost and margin at the till | yes | with `tillCost` (off until the owner turns it on) | with `tillCost` |
| Finance: money accounts, money in, moving money, expenses | yes | yes | with `accounts` |
| All supplier payments (**Finance → Supplier payments**) | yes | yes | with `supplierPayments` or `accounts` |
| Void money in, a move or an expense | yes | no | no |
| Reports (total sales, profit, stock value, supplier dues) and cost prices | yes | with `reports` | with `reports`, otherwise own sales today, on the Dashboard, no cost |
| Sell at the till (`/pos`) | yes | yes | yes |
| Sales list and receipt reprint | all sales | all sales | own sales of today, all sales with `voidsAndReturns` or `reports` |
| Void a sale, record a return | yes | yes | with `voidsAndReturns` |
| Count the cash drawer (closes their own counting period) | yes | yes | yes |
| Cash counts of all staff | yes | yes | with `reports` |
| Approve or reject a cash count (sends the sales money to the accounts) | yes, also their own | yes, not their own | no |
| Ask for a write-off (wastage, damage, expiry) | yes, approved at once | yes | yes (sees only their own) |
| Approve or reject a write-off | yes | with `stock`, not their own | no |
| Reverse an approved write-off (puts the stock back) | yes | no | no |
| Void items (items taken off bills before payment) | yes | yes | with `reports` |
| Print the day report (**Sales**) | yes | with `reports` | no |

On **Staff**, the super_admin can switch these 13 actions (products and
categories, stock, transfers, suppliers, supplier payments, voiding supplier
payments, purchase orders, receiving, voids and returns, selling, customers and
khata, reports and profit, accounts and expenses) off per manager, or on per
cashier. New managers start with everything on except voiding supplier
payments, which stays off for every manager (also existing ones) until the
super_admin turns it on; new cashiers start with only selling. A cashier's switch also opens the pages it needs. Staff
accounts, settings, the audit log, the drawer's cash count and its approval stay role-based,
and the cashier discount cap applies to every cashier. See
[AUTH.md](AUTH.md#staff-permissions).

**Cost visibility.** The shop's own costs (average and last cost, margins, profit,
stock value, movement unit cost, count variance values, conversion values, sale
line cost) follow the `reports` permission: the super_admin always sees them, a
manager or cashier only with `reports` on. Without it the API omits those
fields and the UI hides their columns. Supplier bill prices (purchase orders,
receiving, supplier statements and payments, supplier returns) stay visible to
staff with the purchase permissions. See [AUTH.md](AUTH.md#cost-visibility).

The backend checks every role and permission on every request; the UI only hides
what a user cannot use.

## Money and quantities

- Money is stored as whole **paisa** (Rs 12.50 is `1250`). No floating point.
- **Unit costs** (`avgCost`, `lastCost` and every `unitCost` per kg, L or piece)
  may also carry 2 decimals of a paisa, so up to 4 decimals of a rupee: Rs 44.443
  is `4444.3`. Sale prices, unit prices, bills, payments and supplier amounts stay
  whole paisa. Cost maths runs on whole hundredths of a paisa (exact, no float
  drift): weighted averages, landed costs (tax, discount, kaat), conversion and
  processing costs keep that precision, and only an amount (a line cost, stock
  value, profit) rounds half up to whole paisa. A cost with more decimals is
  rejected with a message, in the API (400) and in the cost inputs.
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
- A unit can also have up to 10 **extra barcodes** (`extraBarcodes`), for
  example an old and a new pack of the same size. They need a main barcode.
  Scanning or searching an extra barcode finds the same unit at the till, in
  the product list (F8), on price checks, counts and orders. Labels, sale lines
  and Shop365 matching keep the main barcode. Main and extra barcodes are
  unique together across all products (letter case ignored); a taken one is
  marked on its own field.
- **Generate** creates an unused in-store EAN-13 barcode (prefix `2`). A barcode
  may not start with `INV-` or `OFF-`: those prefixes belong to receipt and
  offline slip numbers, so a scanned code is never both a product and a receipt.
  A product created or saved (with its `units` list) without any barcode gets
  one: the unit of one price unit (quantity 1000 for kg and L, 1 for pieces)
  takes a generated barcode, and a "1 kg", "1 L" or "1 pc" unit is added when
  there is none (not when that label is taken or the product has 20 units).
  If any unit has a barcode, nothing is added.
  **Print labels** prints name and barcode on 50 mm labels; the price, the
  manufacturing date ("MFG", today by default) and the expiry date ("EXP",
  must be picked) are optional, each off by default with its own checkbox.
- **Shop only** marks fresh items such as meat. They are never kept in the
  warehouse: they cannot be transferred, and purchase orders receive them into
  the shop.
- Low-stock alerts are set per location. The product list can filter by low
  stock.
- `unitType` (weight, volume, piece) cannot change after the product is created.
- **Delete** (row menu, `catalog` permission): `DELETE /api/products/:productId`
  removes the product and its stock rows only when nothing refers to it: no stock
  on hand, no stock movement, sale, purchase order (drafts too) or stock count, and
  no other product's conversion or processing recipe. Otherwise it is 409 `PRODUCT_IN_USE` and the
  dialog offers **Deactivate instead**. A delete is logged as `product.delete`.

### Price change

**Catalog → Price change** (`/products/price-change`, permission `catalog`)
changes many prices in one step. The manager scans barcodes or searches names to
build a list, types the new prices, and presses **Update N prices**.

- Picking a product from the search adds its own price row plus a row for every
  unit with its own price (for example Atta, Atta 1 kg and Atta 500 g), so many
  items can be added in a row; a scanned barcode still adds one row.
- A row is a product's own sale price (per kg, L or piece) or one unit's price.
  A scanned barcode of one price unit without its own price (a single item's
  barcode, or a "1 kg" unit that follows the rate) stands for the product's sale
  price; any other unit barcode (a promo pack, a box) stands for that unit.
- The row shows the change in rupees and percent. For a sale price it also lists
  the units without their own price that follow it ("Also changes: 500 g Rs 240
  → Rs 250"); a unit given its own new price in the list does not follow it.
- The list is kept in the browser (per user) until it is applied or cleared, so
  a refresh keeps it. At most 200 rows.
- The update is all or nothing. Each row sends the price the page showed
  (`expectedPrice`); if any price was changed meanwhile, nothing is saved, 409
  `PRICES_CHANGED` returns the current prices, and the page marks those rows to
  check again. Rows whose price is already the typed one are skipped; if none is
  left, 400 `NOTHING_TO_CHANGE`.
- Each update is numbered `PCH-000001`, and every product gets one
  `product.update` audit entry, so the product report's **Price changes** tab
  shows it like a product edit.

API: `POST /api/products/price-changes` with `{ clientRequestId, items: [{
productId, unitId?, price, expectedPrice }] }` returns `{ priceChange, products }`.
A replay of the same `clientRequestId` returns the recorded change.

### Packs

A unit is also a **pack** when the shop buys and sells it as one, for example
Surf Excel "Regular" and "Offer": two units of one product, each with its own
company barcode, sharing one stock and one cost.

- Purchase order lines can be per pack (see Purchasing), so the shop knows how
  many of each pack came in.
- **Packs** (Products row menu, products with units; anyone who can open
  Products, no permission switch of its own) shows per pack what was bought, sold and returned in a date range (this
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
after it. A sale from a Shop365 order shows **Sale (Shop365 online)** and its order
number; its location is still where the item left from. Stock goes below zero only through a sale the cashier allowed past the
stock (see Selling); any other change that would do so is rejected as a whole.
The next stock in (receive, transfer, adjustment) fills a minus first: a new
expiry batch gets only what is left above zero, and the average cost ignores the
minus (it was already sold at the old cost). Reorder counts the minus, and the
Products list marks that location **Minus stock**.

**Cost pending.** A sale line sold beyond the stock keeps its provisional cost
(the product's avgCost at the sale, 0 for a new product) in `lineCost`, and the
part sold below zero opens a `PendingCost` row (`costPending` on the line). Per
product, the open pending quantity always equals how far its stock at both
locations is below zero.

- When stock comes in, the pending costs are resolved oldest sale first, by as
  much as the stock fills the minus. A known cost settles them at the real cost
  per kg, L or piece: a purchase receipt's landed cost, a stock in or opening
  stock with a cost, or the cost a conversion or processing carried. Stock that
  comes in without a cost (a transfer, a count, a return) closes them at their
  provisional cost.
- A void, or a return put back in stock, first cancels that sale's own pending
  cost.
- `lineCost` is never changed. The difference goes to the line's
  `costAdjustment` (`$inc`), with an append-only `SaleCostAdjustment` record per
  change. Reports use `lineCost + costAdjustment`, counted on the **sale's**
  date, so a later receipt restates the profit of the day the goods were sold.
- Reports, the Dashboard, the stock overview, the product report and the sale
  page show **Cost pending** (with the quantity still waiting) until it is
  settled, to users who may see cost.
- Sales made into minus before this was added are backfilled once with
  `pnpm --filter backend backfill:pending-costs` (a dry run that prints the
  changes), then the same command with `--apply` (`--product <id>` limits it to
  one product). It replays each product's stock ledger, never changes stock,
  avgCost or `lineCost`, skips products that already have pending costs, and
  should run while no one is selling, after a backup.

- **Adjust stock** (product menu): opening stock or stock in (with optional cost
  and expiry date), wastage, damage, expired, count correction (enter the counted
  quantity) or other. Wastage, damage and expired are sent as a write-off (see
  below); `POST /api/inventory/adjustments` refuses those reasons from anyone but
  the super_admin with 403 `WRITE_OFF_NEEDS_APPROVAL`.
- **Write-offs** (**Inventory → Write-offs**, `/inventory/write-offs`, also
  **Damage / expired** on the till): stock leaving as wastage, damage or expiry
  needs approval. Anyone signed in asks (`WO-000001`, status `pending`); the
  stock does not move yet. A manager with `stock` (never their own) or the
  super_admin approves, which takes the stock out (`adjustment` movements with
  the reason, ref `write_off`) and saves each item's average cost of that moment
  as `unitCost`; or rejects with a reason. The person who asked can cancel while
  it is pending. The super_admin's own request is approved at once. Asking checks
  the stock now; approval checks it again and fails, changing nothing, with 409
  `INSUFFICIENT_STOCK` (or `BATCH_INSUFFICIENT`) if it is no longer there.
  A second request for a product and location that already waits for approval is
  refused with 409 `WRITE_OFF_ALREADY_PENDING` (batch lines are not), so the same
  goods are not taken out twice. The super_admin can reverse an approved write-off
  (status `reversed`): the stock goes back at the saved cost, a batch line with
  its expiry date, and it leaves the loss reports.
  Management sees every write-off, others only their own; costs follow
  `reports`. API: `GET/POST /api/write-offs`, `GET /api/write-offs/:id`,
  `POST /api/write-offs/:id/approve`, `.../reject` `{ note }`, `.../reverse`
  `{ note }` and `.../cancel`; `?toReview=true` lists what the caller may review
  (`clientRequestId` makes a create safe to retry). A write-off is a stock loss,
  not an expense: nothing is posted to Finance. Goods the supplier takes back
  are a supplier return instead; the form says so for damage and expiry.
- **Transfers** move stock between the warehouse and the shop in one step.
  Scanning a unit barcode adds that unit's quantity.
- **Expiry**: stock that arrives with an expiry date is kept as a batch. Sales,
  transfers and removals use the batch that expires first. **Inventory → Expiry**
  lists expired and soon-expiring batches; **Remove** asks for a write-off of that
  batch as expired (the super_admin's is approved at once).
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
  weighted into its avgCost and becomes its `lastCost`; a source with avgCost 0
  carries no value and leaves the target's costs unchanged. Both products must be
  active and different; shop-only products cannot be converted in the warehouse.
  A product can save a recipe (`conversion: { toProductId, quantity }`, base
  units of the target per price unit of the source) that pre-fills the dialog.
  The cost preview, value and new cost are shown only to users who may see cost.
  Each conversion is numbered `CNV-000001`, written to the audit log and listed
  in **Inventory → Conversions**. API: `GET/POST /api/inventory/conversions`
  (`{ location, from: { productId, quantity }, to: { productId, quantity },
  note?, clientRequestId }`).
- **Processing** (**Inventory → Processing**, permission `stock`) sends products
  to a mill to be ground or mixed into another product, for example chana daal
  into besan, or kali mirch, zeera and other spices into garam masala. It has
  two steps, each one transaction:
  - **Send** (`PRC-000001`, status `in_process`): the inputs (up to 50
    products) leave their location (the warehouse by default; shop-only
    products only from the shop) as `processing_out`, never below zero. Each
    input keeps its avgCost at that moment; their sum is the order's
    `inputValue`. The order names the product it will become, and optionally the
    mill.
  - **Recipe**: a product can save what goes into one kg, L or piece of it
    (`processingRecipe: [{ productId, quantity }]`, base units of each input per
    price unit, up to 50 items, each product once and never the product itself,
    else 400 `INVALID_RECIPE`). It is saved with `PATCH /api/products/:productId`
    (permission `catalog`; `[]` clears it) and comes with the product and the
    till catalog. In **New processing**, choosing the product sets **Quantity to
    make** to 1 kg, L or piece and fills the items from the recipe; changing the
    quantity refills them scaled to it (rounded, at least 1 g, ml or piece), and
    every item stays editable. With `catalog`, **Save these items as the
    recipe** (or **Update the recipe**) stores the items sent divided by the
    quantity to make, after the order is created; a failed save only shows an
    error, the order stays.
  - **Receive**: the output comes in at the chosen location as `processing_in`
    (shop-only products only into the shop), with an optional expiry date.
    **Kaat** is what was sent minus what came back, when every input is in the
    output's unit type (a negative kaat shows as extra weight). The dialog has
    a **Kaat** box linked to the received quantity: typing either fills the
    other, and the API takes only `receivedQuantity`. The
    output's cost per kg, L or piece is (`inputValue` + the mill's charge) ÷ the
    quantity received; it is weighted into the output's avgCost, becomes its
    `lastCost` and settles its pending sale costs. A total of 0 is an unknown
    cost: avgCost and `lastCost` stay and pending costs close at their
    provisional cost. The charge can be paid from
    a money account (permission `accounts`; a `processing` ledger entry, which
    may take the balance below zero) or only recorded in the cost. A new sale
    price can be set in the same step (permission `catalog`); it is saved like a
    price change, with a `product.update` audit entry.
  - **Cancel** puts every input back at its location as `processing_return`,
    at the cost it left with.
  - Each order has its own page (`/inventory/processing/:processingId`, from the
    number or the row in the list) with the inputs, output, kaat, charge and
    costs, and the Receive and Cancel buttons while it is at processing.
  Value sent, charge and costs are shown only to users who may see cost. A
  product that a processing order makes cannot be deleted. API: `GET/POST
  /api/inventory/processing` (`{ clientRequestId, fromLocation, inputs: [{
  productId, quantity }], outputProductId, processor?, note? }`), `GET
  .../processing/:id`, `POST .../processing/:id/receive` (`{ clientRequestId,
  receivedQuantity, toLocation, processingCost?, accountId?, expiryDate?,
  salePrice?, note? }`; a replay returns the received order) and `POST
  .../processing/:id/cancel` (`{ reason? }`). Receiving or cancelling an order
  that is not at processing is 409 `PROCESSING_NOT_RECEIVABLE` or
  `PROCESSING_NOT_CANCELLABLE`.
- Every stock change accepts a `clientRequestId`, so a retried request is applied
  only once.

## Purchasing

- **Suppliers** have a balance: what the shop owes them. It starts at the opening
  balance, grows with each received order (including its taxes) and shrinks with
  each payment. When the supplier is added, the **Opening balance** select is
  **We owe them (unpaid)** (the default) or, for a vendor paid before the shop
  started using the system, **We paid them in advance (advance)**, with the
  **Opening amount**. An opening advance is a balance below zero that shows as
  **Advance**, and the next deliveries use it up like any advance. The opening
  balance cannot be edited later. A supplier can keep up to 5 saved bank accounts (bank or
  wallet, account title, account number or IBAN; a title or a number is
  needed), edited in the supplier form and offered when paying them (see
  Finance).
- **Purchase orders**: `draft → ordered → received`, or `cancelled` from draft or
  ordered. Only drafts can be edited.
- In the order form (new, draft edit and direct stock-in), scanning a unit barcode
  makes a pack line for that unit with the unit's quantity; scanning it again adds
  to that line (scanning a "Box of 8" twice gives "Biscuits · Box of 8" with 16
  packets). Typing a unit's barcode and picking the result does the same; a
  product picked by name gets a line without a pack. For a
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
  balance grows by `receivedTotal - paidAmount` (an advance the supplier holds is
  used up first) and an optional payment made now is recorded. Paying more than
  the bill keeps the extra as an advance. A payment made
  now (`paidAmount` above 0) needs `accountId`, the money account it comes from
  (400 `VALIDATION_ERROR` otherwise), and takes the same `paidTo`, `reference`
  and `attachmentIds` as any supplier payment (see Finance). It is linked to the
  order with the note "Paid on receiving PO-...". A second Receive of the same
  order is rejected.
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
- **Purchase discount**: one supplier bill discount per order, `discount: {
  type, value }` on create, draft edit and Receive (nullable; `percent` in basis
  points up to 10000, `fixed` in paisa up to Rs 10 lakh). The order stores `{
  type, value, amount }`. It comes off the goods subtotal before the taxes, so
  percent taxes apply to `subtotal - discount`. A fixed discount above the
  subtotal is 400 `DISCOUNT_TOO_LARGE`; a percent discount is recomputed on the
  received subtotal. On Receive the discount is split over the delivered lines
  by weight (`splitByWeight`) and kept as each line's `discountAmount`; the
  landed cost is (line cost + tax share - discount share) over the stocked
  quantity (never below 0). Auto-reorder drafts, supplier returns, the reports
  and purchase history use the cost after discount. The receive audit entry has
  a `discount` change. The list, the order page (**Cost after discount** and
  **Total after discount** columns) and the purchase history show it.
- The purchase order list search (`search`) matches the PO number or the
  supplier name.
- **Cost above sale price**: the order form and the Receive dialog warn (never
  block) when a line's landed cost per price unit is above the product's sale
  price, with the loss per kg, L or piece.
- **Direct stock-in** creates the order and opens Receive at once, for goods that
  arrive without an order (for example the daily chicken delivery).
- Supplier detail shows the statement (purchases, payments, running balance),
  payments (with the account, paid to, reference, order and photos of each) and
  the supplier's orders.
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
  and `supplierPayments`, since it lowers what we owe. The balance may go below zero: the supplier then
  holds an **Advance** that their next deliveries use up. Returns show on the statement, can be printed as a debit note
  and are in the audit log. Retrying the same `clientRequestId` applies it once.

### Automatic reorder drafts (Auto orders)

When a product runs low, the system drafts its reorder by itself
(`services/auto-reorder.service.js`). The manual **Reorder** page above is
unchanged.

- **When:** every stock change goes through `incrementStock`
  (`services/stock.service.js`). When it takes a stock row from above its
  `lowStockThreshold` to at or below it (a threshold above 0, the rule of "Low in
  the warehouse" on the Dashboard), and that row is where the product is bought
  into (the **warehouse**, or the **shop** for shop-only products), the product
  is checked for a draft. Sales, transfers, adjustments, stock counts,
  conversions and supplier returns all trigger it, and offline sales when they
  sync. Low in the shop for a normal product does not draft: that needs a
  transfer. The check is queued with `afterCommit`
  (`lib/transaction.js`) and runs only after the change has committed, so a
  change that fails drafts nothing. A failed draft is only logged and never fails
  the change.
- **Skipped** when the product is inactive or already on a draft or ordered
  purchase order (manual or automatic).
- **Quantity:** the last 30 days' sales of completed bills less returns, plus 20%
  by default (changeable on the Auto orders page), rounded up (at 20%, 50 sold
  gives 60, 100 sold gives 120), in base units (pcs, g, ml). It is not rounded
  to packs. The percent is `reorderExtraPercent` in the settings (a whole number
  from 0 to 200); the 30 days are fixed. Changing the percent leaves the lines
  already on drafts as they are; only what is drafted after the change uses it.
- **Supplier and cost:** the supplier and `receivedUnitCost` (before tax) of the
  product's latest received order line, as in Reorder. An inactive supplier does
  not count. Without one the product cannot be drafted (`no_supplier`); with no
  sales in the 30 days neither (`no_sales`).
- **One automatic draft per supplier:** the lines (each with its purchase
  location) go on the supplier's open automatic draft, or on a new one with a
  normal `PO-` number, the notes "Drafted automatically when the stock ran low."
  and no `createdBy`. Lines added to a draft keep its taxes (if someone added
  them) and recompute their amounts and `orderTotal` on the new subtotal.
- **`source`:** purchase orders have `source: 'manual' | 'auto'` (`manual` by
  default and for older orders). `GET /api/purchase-orders` (also with
  `status=draft`) leaves out automatic drafts. Once marked as ordered they are
  listed and received like any other order. The order page shows "Created
  (time), automatically when stock ran low" instead of who created it.
- Only a crossing drafts, so a cancelled automatic draft is not drafted again
  until the stock goes above the threshold and falls again, or someone presses
  **Check low stock now**. That button (`POST /api/purchase-orders/auto/check`)
  drafts every active product that is low at its purchase location and on no
  draft or ordered order and can be drafted, also products that were low before
  or whose draft was cancelled, and returns `{ drafted }`, the number of products
  added.
- **Auto orders page** (`/purchase-orders/auto`, **Purchasing → Auto orders**,
  management, and cashiers with `purchaseOrders`): one card per automatic draft with the supplier, PO number, drafted
  time, and per line the stock now (warehouse and shop), sold in 30 days, order
  quantity, unit cost and total, and the order total. **Edit** (the normal draft
  edit page), **Cancel** and **Mark as ordered** need `purchaseOrders`; an
  edited draft stays on this page until it is ordered. A **Low stock on no
  order** card lists the low products on no draft or ordered order with the
  reason, or what Check low stock now would draft. **Extra on top of sales (%)**
  with **Save** (`purchaseOrders`) sets the percent; a number outside 0 to 200
  shows "Enter a whole number from 0 to 200", and saving shows "New drafts will
  order the sales plus N%.". The change is in the audit log as a settings change
  ("Reorder extra percent", from and to). The menu link shows the number
  of drafts as a badge and the Dashboard's **Needs attention** has an **Auto
  orders to check** tile; both refresh every minute.

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/purchase-orders/auto` | management, or a cashier with `purchaseOrders` or `receivePurchaseOrders` | `{ salesDays: 30, extraPercent, purchaseOrders, lowProducts }` (`extraPercent` is the setting, 20 by default). `purchaseOrders`: the automatic drafts, newest first, each item with `stock: { warehouse, shop, total }` and `soldQuantity`. `lowProducts: [{ productId, name, unitType, stock, soldQuantity, quantity, supplier, reason }]`, `reason` null, `no_supplier` or `no_sales` |
| POST | `/api/purchase-orders/auto/check` | `purchaseOrders` | `{ drafted }` |
| PUT | `/api/purchase-orders/auto/extra-percent` | `purchaseOrders` | `{ extraPercent }` (a whole number from 0 to 200) -> `{ settings }`, which include `reorderExtraPercent`. Writes a `settings.update` audit entry |
| GET | `/api/purchase-orders` | management, or a cashier with `purchaseOrders` or `receivePurchaseOrders` | Leaves out automatic drafts (`source: 'auto'`, `status: 'draft'`) |

## Selling (`/pos`)

- Scan a barcode or search by name or SKU. A unit barcode adds that unit at its
  price, so a promo barcode sells at the promo price. Typing a unit's exact
  barcode without Enter and clicking the search result also adds that unit
  (a promo pack or a box) straight to the cart, with no units dialog.
- Picking a product found by name opens its units and a **custom quantity** (for example 1.5 kg
  priced from the rate), except a piece product with one unit: that pack goes
  straight to the cart. Each unit button also shows how many of that unit the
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
  and the help): F2 search, F4 cash, F6 price check, F8 product list, Alt+Enter complete and print, F9
  complete sale, F10 quantity of the last item, Ctrl+P previous bill, Esc clear the cart, Alt+H hold the bill, Alt+R held bills, Alt+C customer, Alt+I discount, Alt+K khata
  amount, Alt+X exact cash, Alt+O other payment, Alt+S Sales, Alt+B back to the dashboard (managers).
  Till keys also work while typing, but not inside a dialog or an open picker.
  A finished sale opens no window: a note shows the invoice number and the
  change, with Print receipt. Alt+P prints the last sale's receipt again.
- Page shortcuts, on every page except the till and never while typing or inside
  a dialog: Alt+1 Dashboard, Alt+2 Point of sale, Alt+3 Sales, Alt+4 Customers,
  Alt+5 Reports, Alt+6 Products, Alt+7 Purchase orders, Alt+8 Transfers. Each
  works only for a user who sees that page in the menu (same roles and
  permissions as `nav-items.js`). Alt+digit was chosen because Chrome
  and Edge on Windows do not reserve it, it is one chord, and the number stays
  the same for every role.
- The keyboard button in the till bar and in the app header (or `?` when not
  typing) lists the shortcuts the signed-in user can use, grouped Till, Receipt,
  Navigation and General, with the user's own keys.
- Each user can move the till and receipt shortcuts (not F7, page keys or `?`)
  to their own keys on **Profile > Keyboard shortcuts**. `PUT /api/profile/shortcuts`
  replaces `{ shortcuts: { shortcutId: keys } }` (only keys changed from the
  defaults; `{}` resets) and returns the user, whose `shortcuts` the frontend
  lays over the defaults (`useShortcutList`), so handlers, button labels and the
  help all follow them. Allowed keys (`SHORTCUT_KEY_PATTERN`, same in
  `models/User.js` and `shortcuts.js`): F1 to F10 except F5, Escape, Alt+letter
  or digit, Alt+Enter, Ctrl+letter except A, C, N, T, V, W, X, Y and Z. Plain
  letters and digits are refused because the barcode scanner types them. Two
  shortcuts may not share keys; the editor also refuses keys of any other till
  shortcut, F7 included.
- **Hold** (Alt+H) parks the bill on the till, with an optional note, so the cashier
  can serve the next customer; **Held bills** (Alt+R) lists them (note or "Bill n",
  items, total at today's prices, time, who held it) to resume or delete. Held bills
  live in the browser's localStorage (`pos-held-bills`), so they stay on that till
  across a reload; at most 20 at a time, and they hold no stock. Resuming while the
  cart has items puts the current bill on hold in its place. A held bill keeps its
  sale request id, so a sale it already made cannot repeat. The checkout fields
  (discount, customer, cash) are not held.
- **Price check** (F6) opens a panel where a scanned or typed product shows its
  rate, unit prices (the scanned unit highlighted, also when its barcode is
  typed and the result clicked) and shop stock, without touching the cart.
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
- The receipt prints on 80 mm paper and can be reprinted from **Sales**. The
  shop's terms (`receiptTerms` in settings, up to 600 characters, one per line)
  print as a numbered list above the barcode. It lists the items by number with
  quantity, price and total, counts the units (a weighed item is one), and says
  **Original** at the till and **Duplicate** when reprinted from **Sales**. The
  Shop365 logo (`frontend/src/assets/shop365-receipt-logo.png`) prints when the
  shop name is "Shop 365"; any other name prints as text.
  **Complete & print** completes the sale and opens the print dialog for its
  receipt in one click.
- On **Sales**, clicking a sale's row opens it: the items sold, the time, the
  cashier, the totals, how it was paid (with the reference) and any returns. The
  list has a **Payment** column and a payment filter. The receipt shows "Paid by:
  JazzCash (Ref ...)" instead of Cash paid in and Balance (the change) for a
  non-cash bill.
- The receipt ends with a barcode of its invoice number. On **Sales**, scanning
  it (or typing the number, such as `12` or `INV-000012`, or an offline slip
  number such as `OFF-K7Q2-000001`) and pressing Enter opens that sale: what was
  bought, when and by which cashier. A cashier without `voidsAndReturns` or
  `reports` can open only their own sales of today (shop time zone): `GET /api/sales` ignores their dates and search days,
  and `GET /api/sales/:id` answers 404 for an older sale.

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

- **Till catalog download.** The till loads its products in two requests and
  merges them: `GET /api/products/catalog/details` (names, prices, units,
  barcodes; `avgCost` with `tillCost`) and `GET /api/products/catalog/stock`
  (`[{ productId, shopQuantity, heldOnline, hasExpiredStock }]`). A sale changes
  only the stock, so the browser keeps its copy of the details (the server answers
  304 to its ETag) and only the small stock list travels again; for about 4,800
  products that is about 22 KB instead of 2.3 MB. `GET /api/products/catalog`
  still returns both together. The API gzips its responses (`compression`), so
  this does not depend on the web server's settings. Completing a sale does not
  wait for the sales, report, stock and customer lists to reload.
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
  counter of that till. The receipt shows **Slip** instead of **ID**,
  "Temporary slip. Your invoice number is given when the shop is back online."
  and a barcode of the slip number. The till's saved shop stock goes down at once.
- **Refunds offline.** **Return (Alt+T)** refunds items without a receipt in
  cash at the saved prices and saves the refund on the till ("Refund saved on
  this till: give Rs X back in cash. It syncs when the internet is back."). It
  needs `voidsAndReturns`, as online. A receipt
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
  /api/sales/returns/offline` (`voidsAndReturns`) `{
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
    barcode, scanned or typed and clicked, adds that unit; a single-pack piece
    product picked by name adds its only unit; multiple units or loose
    weight/volume ask for a quantity) and priced at today's prices.
    `POST /api/sales/returns` `{ clientRequestId, items, expectedTotal,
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

**Void items.** The till records every item taken off a bill before payment
(removed, quantity lowered, bill cleared or a held bill deleted), also offline,
and sends them with `POST /api/void-items` (`sell`, up to 200 at once, a resent
`clientId` is not recorded twice). `GET /api/void-items?dateFrom&dateTo&cashierId&page&limit`
(management, or `reports`) lists them newest first with the receipt the bill
became, and `byCashier` totals (count and amount) for the days.

**X-Report.** Managers and the super_admin with `reports` press **Print
X-Report** on **Sales** for a short 80 mm slip of the chosen days, all cashiers
together. `GET /api/reports/x-report?dateFrom&dateTo` (`reports`) returns
`departments` (`sales` and `refunds`: gross, discount and net each), `summary`
(gross sale, item and bill discounts, round-off, net sale, refunds, returns
without a receipt, net total), `payments` per method less refunds, `collected`,
`creditSales` (put on khata, less khata refunds), `khataReceived`,
`earlierBillsVoided`, `cashInDrawer` and `voidItems`. Cash in drawer = cash
sales less refunds + khata payments - cash given back for bills of earlier days
voided in the range; the opening float is not in it. Shop365 sales never pass
the till, so they are left out of all of these and only counted in `online`
(`{ count, amount }`), printed as a line of its own. A category's
**Department** (default Grocery, at most 40 characters) decides its line, by the
product's current category; letter case does not matter.

**Delivery charges** (needs `reports`, this month by default) lists the delivery
charged on completed sales, with totals per source: at the **shop counter** (a
bill line of a product named "Delivery charges", less what a return refunded),
and on delivered Shop365 orders by whether **your rider** or a **Shop365 rider**
took them. The Shop365 fee is never in the sale or its profit. With
the shop's own rider it is a separate entry in the online money account; with a
Shop365 rider it stays there (`GET /api/reports/delivery-charges`).

There are no shifts: the till sells, voids, returns and takes khata payments
without opening a shift, and there is no Z report. Instead, managers and the
super_admin with `reports` press **Print day report** on **Sales**: an 80 mm
slip, laid out like the X-Report, of the chosen days (today by default) with the sales summary, payments per
method, Shop365 online sales and each cashier's sales (`/api/reports/sales-summary`),
every bill oldest
first with VOID and RETURN marked (`/api/sales`, 100 a page), and every void item
oldest first with the total and per cashier (`/api/void-items`, 100 a page), all
loaded fresh when pressed. Shift data saved by older
versions (the `shifts` collection, `shiftsRequired` in settings, `shift` on sales
and khata payments) is ignored.

## Customer khata

A khata is a customer's running credit account.

- **Customers** (needs `sell`) lists customers with search, active and "Owes
  money" filters. Each customer has a name, an optional unique phone
  (`CUSTOMER_PHONE_TAKEN`, 409), address, notes, a **credit limit** and a balance.
- **Credit limit:** the most the customer may owe. **0 means no credit at all.**
  Only a user with the `customers` permission can set it; anyone else who sells
  can add a customer from the till, always with limit 0.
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

## Finance

The **Finance** menu group (**Overview**, **Accounts**, **Supplier payments**,
**Expenses**) shows where the shop's money is and what was paid out, from which
account, to whom, and with photos of the slips. Management sees it; a cashier
needs the `accounts` permission ("Accounts and expenses"), or `supplierPayments`
for **Supplier payments** only. Changing anything needs the action's own
permission (below), and voiding money in, a move or an expense is super_admin
only.

### Money accounts

- An account is a place the shop keeps money: `cash` (the till, for example
  "Cash in shop"), `bank` or `wallet` (JazzCash, Easypaisa). It has a name
  (unique ignoring case, up to 60 characters, else 409 `ACCOUNT_NAME_TAKEN`),
  optional bank or wallet name, account title and account number (or mobile
  number), an opening balance and a balance. The type and the opening balance
  are fixed at creation; the rest can be edited. Accounts are deactivated, never
  deleted. An inactive account takes no new money (400 `ACCOUNT_INACTIVE`), but
  a void still puts money back in it.
- Every change is an entry in the account's ledger (`AccountEntry`, append
  only) with a signed amount (+ in, - out) and the balance after it. Entry
  types: **Opening balance** (posted when an account opens with more than 0),
  **Money in** (`IN-000001`), **Moved out** and **Moved in** (both sides of a
  move share one `MOV-000001` number), **Supplier payment**, **Expense**,
  **Sales takings** (sales money from an approved cash count, linked to the
  count, see Cash count) and **Reversal**. Balances change with `$inc` inside the same transaction as the
  record that moves the money.
- **Balances may go below zero.** Sales money reaches the accounts only when a
  cash count is approved (see Cash count), so paying out in cash before that
  can take the cash account below zero. Record other money, such as the owner
  putting money in, with **Money in**.
- **Money in** (`accounts`): amount, where it came from (a note, required),
  date and time (empty means now, never in the future) and up to 5 photos.
- **Move money** (`accounts`): from and to (two different accounts), amount,
  date and time and an optional note, for example cash deposited in the bank.
  Both entries are written in one transaction.
- **Void** (super_admin only, with a reason): money in and moves only. The
  entry (both sides of a move) is marked voided and a **Reversal** entry dated
  now puts the money back. Supplier payments and expenses are voided from their
  own records, which post the reversal themselves.
- **Accounts** (`/finance/accounts`) lists the active accounts (or all) with the
  type, bank or wallet details, balance and status, and with `accounts` the
  **Add account**, **Edit**, **Money in** and **Move money** buttons. The account
  page (`/finance/accounts/:accountId`) shows its details and the ledger of the
  chosen days (today by default): **Balance before these dates**, each entry
  with date, type, reference, details, **In**, **Out**, the running **Balance**
  and photos, then **Balance at the end**. A supplier payment's reference links
  to the supplier and an expense's to the expense, for users who may open them.
- `pnpm seed` creates an active cash account "Cash in shop" (opening balance 0)
  when no account has that name, and chooses it for Cash sales in **Settings →
  Sales money** when Cash has no account yet.

### Supplier payments

- **Record payment** (supplier page, **Payments** tab, `supplierPayments`):
  **Amount**, **From account** (required; the first active cash account is
  chosen at first), **Paid to (optional)** (their bank account or the person
  who took the cash, up to 200 characters; each saved bank account of the
  supplier is a button that fills it in), **Reference (optional)** (transaction
  id or cheque number, up to 100), **Date and time** (now by default, never in
  the future), **For purchase order (optional)** (an ordered or received order
  of this supplier; the API takes any of its orders that is not cancelled, else
  400 `PURCHASE_ORDER_INVALID`; only shown to staff who can open purchase
  orders), **Note (optional)** and up to 5 photos.
- The amount leaves the chosen account as a **Supplier payment** entry. The
  payment keeps the account and its type as `method` (`cash`, `bank` or
  `wallet`). Payments made before money accounts have no account and read as
  cash.
- **Advances:** a payment may be more than we owe. The extra stays with the
  supplier as an advance, a balance below zero, and the next delivery uses it
  up first. The **Amount** hint says "Rs ... is more than we owe and is kept as
  an advance.", and the toast adds "Rs ... of it is an advance.". The same
  holds for **Paid now** on Receive. A supplier balance shows as **Unpaid Rs
  ...** (`balance` above 0, we owe them), **Advance Rs ...** (below 0, paid
  ahead or goods sent back) or **Paid up** (0): on the suppliers list (with
  the **Filter by balance** select, `GET /api/suppliers?balance=unpaid|advance|paid_up`),
  the supplier page, the statement's balance lines and the Record payment
  dialog ("Now: Unpaid Rs ...").
- **Void** (`voidSupplierPayments`, with a reason; the button shows only with
  the switch, and without it the API answers 403 `PERMISSION_DENIED`): the
  amount is owed to the supplier again and goes back to its account as a
  **Reversal** entry dated now.
  A payment made before money accounts puts nothing back in an account.
- The supplier's **Payments** tab and the **Supplier payments** page
  (`/finance/payments`) list each payment with its number, date and time,
  amount, **From** account, **Paid to**, **Reference**, **Purchase order**,
  photos and status. The page lists every supplier's payments, newest first,
  this month by default, with supplier, account and date filters. A cashier
  who has `accounts` but no supplier permission sees supplier names as plain
  text and has no supplier filter; without purchase order access the order
  number is plain text too.

### Expenses

- An expense (`EXP-000001`, `accounts`) is money paid out, products given from
  stock, or both, for example the electricity bill, a rickshaw, or tea and
  biscuits taken from the shelf for the office. It has a **Category**, **Paid
  to** (a person or a place such as Office, up to 120 characters; the owner gets
  the staff names as suggestions), an **Amount** with its **From account**
  (needed when the amount is above 0), **Date and time**, **Reference**,
  **Note**, **Items from stock** and up to 5 photos. It needs an amount or at
  least one item.
- The money leaves the account as an **Expense** entry ("Paid to ..."). Items
  are taken from the shop or the warehouse (one place per expense; shop-only
  products cannot come from the warehouse, 400 `SHOP_ONLY_PRODUCT`) as
  `expense` stock movements, never below zero (409 `INSUFFICIENT_STOCK`). Each
  item is valued at the product's average cost (`unitCost`, `cost`, and the
  expense's `itemsCost`). These cost fields follow the `reports` permission.
- Categories come from **Settings → Expense categories**: by default Office,
  Staff, Rent, Electricity and bills, Transport and Other; 1 to 30 names, each up
  to 40 characters and different ignoring case. A category outside the list is
  400 `EXPENSE_CATEGORY_INVALID`. An expense keeps the category text, so a
  rename or removal leaves old expenses as they were.
- **Expenses** (`/finance/expenses`) lists them, newest first, this month by
  default, with category, account, status and date filters and a search by
  number or paid to (a search covers every date). Above the list: **Paid out**
  (completed expenses only) and, for users who see cost, **Items from stock at
  cost**. A row opens the expense with its items and photos.
- **Void** (super_admin only, with a reason): the items go back to the place
  they came from (`expense_void` movements) and the money goes back to the
  account as a **Reversal** entry dated now. The original ledger entry is marked
  voided.

### Overview

**Overview** (`/finance`) has five cards: **In accounts** (the balances of the
active accounts added up, with their count), **Unpaid to suppliers** and
**Advance with suppliers** (now, each with its number of suppliers), and
**Paid to suppliers** and **Expenses** (completed
payments and expenses in the chosen days, this month by default; the expense
card counts money only, not items). Under them: **Accounts** (each active
account and its balance), **Expenses by category** (each links to the filtered
expenses list), **Unpaid to suppliers** and **Advance with suppliers** (10
each, biggest first; the totals cover every supplier).

### Photos (receipts, bank slips)

- Photos are kept on the shop's own server, in the folder `UPLOADS_DIR`
  (default `uploads` inside `backend/`; a relative path is resolved from
  `backend/`). No cloud service is used. The database keeps only the file name,
  type, size, who uploaded it and which record owns it (`Attachment`).
- The browser shrinks each photo to at most 1600 px on its long side and saves
  it as WebP (quality 0.85; JPEG where the browser cannot write WebP), which
  also drops EXIF data such as the location. The server takes at most 2 MB, and
  checks the type from the file's bytes, never from the header: WebP, AVIF, PNG
  or JPEG, anything else is 400 `UNSUPPORTED_IMAGE`.
- A photo is uploaded as soon as it is picked and belongs to nobody until a
  record is saved with it. A record takes at most 5 photos, each uploaded by the
  same user and not used by another record (400 `ATTACHMENT_INVALID`). Uploads
  no record took within 24 hours are deleted (file and document) when the next
  photo is uploaded.
- Photos are not public: `GET /api/attachments/:attachmentId` needs a signed-in
  user with access and answers with `Cache-Control: private, max-age=86400`,
  `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src
  'none'`. A missing photo or file is 404 `ATTACHMENT_NOT_FOUND`.
- Backups copy the folder and restores put it back (see
  [BACKUP.md](BACKUP.md)).

### Finance API

"Area" means management, or a cashier with any of the listed permissions.
Money is in paisa (at most Rs 1 billion per amount), times are ISO date-times
with an offset, and creates take a `clientRequestId`, so a retried request is
recorded once (200 with the same record).

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/finance/summary` | area: `accounts` | `dateFrom, dateTo` (today when left out) -> `{ summary: { accounts: { total, count }, suppliers: { unpaid, unpaidCount, advance, advanceCount, unpaidSuppliers, advanceSuppliers }, supplierPayments: { amount, count }, expenses: { amount, count, byCategory } } }` |
| GET | `/api/money-accounts` | area: `accounts`, `supplierPayments`, `receivePurchaseOrders` | `status` (`active` default, or `all`) -> `{ accounts }` |
| POST | `/api/money-accounts` | `accounts` | `{ name, type, bankName?, accountTitle?, accountNumber?, openingBalance? }` -> 201 `{ account }` |
| PATCH | `/api/money-accounts/:accountId` | `accounts` | `{ name?, bankName?, accountTitle?, accountNumber?, isActive? }` -> `{ account }` |
| GET | `/api/money-accounts/:accountId/entries` | area: `accounts` | `dateFrom, dateTo, page, limit` -> `{ account, openingBalance, entries, closingBalance, pagination }`; each entry has its running `balance` |
| POST | `/api/money-accounts/:accountId/money-in` | `accounts` | `{ clientRequestId, amount, note, occurredAt?, attachmentIds? }` -> 201 `{ entry, account }` |
| POST | `/api/money-accounts/transfers` | `accounts` | `{ clientRequestId, fromAccountId, toAccountId, amount, occurredAt?, note? }` -> 201 `{ entries, accounts }` |
| POST | `/api/money-accounts/entries/:entryId/void` | super_admin | `{ reason }`. Money in and moves only (400 `ENTRY_NOT_VOIDABLE`); 409 `ENTRY_ALREADY_VOIDED` |
| GET | `/api/supplier-payments` | area: `supplierPayments`, `accounts` | `supplierId, accountId, dateFrom, dateTo, page, limit` -> `{ payments, pagination }`, each with `supplier: { id, name }` |
| POST | `/api/suppliers/:supplierId/payments` | `supplierPayments` | `{ clientRequestId, accountId, amount, paidAt?, paidTo?, reference?, purchaseOrderId?, note?, attachmentIds? }` -> 201 `{ payment, supplier }` |
| POST | `/api/suppliers/:supplierId/payments/:paymentId/void` | `voidSupplierPayments` | `{ reason }` -> `{ payment, supplier }` |
| GET | `/api/expenses` | area: `accounts` | `page, limit, dateFrom, dateTo, category, accountId, status, search` -> `{ expenses, totals: { amount, itemsCost? }, pagination }` |
| POST | `/api/expenses` | `accounts` | `{ clientRequestId, category, paidTo, amount?, accountId?, paidAt?, reference?, note?, items?: [{ productId, location, quantity }], attachmentIds? }` -> 201 `{ expense }` |
| GET | `/api/expenses/:expenseId` | area: `accounts` | `{ expense }`; 404 `EXPENSE_NOT_FOUND` |
| POST | `/api/expenses/:expenseId/void` | super_admin | `{ reason }` -> `{ expense }`; 409 `EXPENSE_ALREADY_VOIDED` |
| POST | `/api/attachments` | area: `accounts`, `supplierPayments`, `receivePurchaseOrders` | Raw image body (`Content-Type: image/webp`, `image/avif`, `image/png` or `image/jpeg`), at most 2 MB -> 201 `{ attachment: { id, contentType, size, createdAt } }` |
| GET | `/api/attachments/:attachmentId` | same as upload | The image |

Records with photos return `attachments: [{ id, contentType }]`. Account
creates and edits, money in, moves, entry voids, expenses and their voids are
in the audit log (`money_account.create`, `money_account.update`,
`money_in.create`, `money_transfer.create`, `account_entry.void`,
`expense.create`, `expense.void`), next to `supplier_payment.create` and
`supplier_payment.void`.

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

The **Dashboard** of the owner, and of managers and cashiers with the `reports`
permission, shows this month against last month (same days), daily and monthly
sales charts, top products and sales by category. Other cashiers keep their own
sales today. Every chart has a
screen reader summary; the Reports page also shows each chart's numbers as a table.
The kaat report (`GET /api/reports/kaat`) totals kaat by product and supplier
for orders received in the date range, valued at each line's received cost.

**Profit** (`GET /api/reports/profit?dateFrom&dateTo`) gives `totals`,
`products` and `categories`, each with `revenue`, `cost`, `grossProfit` and
`margin` (%, one decimal, null without revenue). Revenue is each sold line's
share of its bill total (after the bill discount and round-off; the shares of a
bill add up to its total exactly), less refunds given in the range. Cost is the
lines' `lineCost + costAdjustment` (see Cost pending under Stock), less the cost
of returns put back in stock. Lines still waiting for their cost are counted in
`costPendingLines` (and `costPending` per product). The totals match
the sales summary's gross profit. Products are grouped by their current category.

**Stock loss** (`GET /api/reports/stock-loss?dateFrom&dateTo`, `reports`) totals
the write-offs approved in the range (by approval date) at their saved
`unitCost`: `{ total, count, noCostItems, reasons, products, people }` (people
are who asked; `noCostItems` counts lines approved without a cost, which add 0).
Reversed write-offs are left out. Reports shows it as a **Stock loss** section and, in Profit, "Gross
profit - stock loss = profit after losses"; the Dashboard shows **Stock loss
this month**.

**Dead stock** (`GET /api/reports/dead-stock?days=30`, 1 to 365, default 30)
lists active products with stock on hand and no completed sale in the last
`days` × 24 hours, with the stock per location and its value at average cost,
largest value first.

**Stock overview** (**Inventory → Stock overview**, `/inventory/stock`;
anyone with `reports`) lists each product's stock in the warehouse, the shop
and in total, its average cost, last cost and sale price, the stock value at
average cost, the retail value at the sale price per kg, L or piece (offer and
unit prices are not used), the expected profit (retail value less stock value)
and its margin %, and its sales in the date range (quantity, revenue and profit,
by the profit report's rules). Stock below zero counts as 0 in the values.
Quantities (stock and sold) show one total in the product's base measure (for
example "2.75 kg" or "80 pcs"), not split into units; the CSV does the same.
Active products are listed, and inactive ones that still hold stock or sold in
the range.
`GET /api/reports/stock-overview?dateFrom&dateTo&search&categoryId&location&stock&sort&page&limit`:
`location` values one location only. `stock` keeps `in` (some stock), `low` (active, at or
below its low stock level), `out` (zero or below), `minus` (below zero), `unsold` (in stock
but not sold in the range), `noCost` or `belowCost` (sale price under the avg cost); with a
`location` it looks at that location's stock only. `sort` is `value` (default), `retail`,
`expectedProfit`, `marginHigh`, `marginLow` (expected margin; products without one come
last), `revenue`, `earned` (profit earned), `loss` or `name`. `limit` 1 to 5000 (default 50). Each product also has the
discount given on it (`sold.discount`: item discounts plus its share of bill
discounts), `writtenOff` (`{ quantity, value, noCost }` on write-offs approved
in the range, at the chosen `location` only) and `profitAfterLoss` (profit earned less that value). A product without
a cost (`noCost`) has no expected profit or margin and is left out of the
expected profit and margin totals (`summary.noCostProducts` counts those holding
stock). `summary` (the cards: warehouse, shop and total stock value, retail
value, expected profit and margin, discounts given and `stockLoss`) covers all those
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

The **Dashboard** shows today's sales (a cashier without `reports` sees only
their own, without profit) and, for the manager and super_admin, low stock per location, expired
batches and the automatic drafts to check (see Automatic reorder drafts). With `reports`, From and To dates above the cards check other days:
the cards and the payments card (then called **Payments**) use those days. The
sales summary gives a cashier without `reports` only today, whatever dates are
sent.

## Cash count

Whoever sells (a cashier, a manager or the super_admin) counts their own drawer
to close a **counting period**: everything since their last approved count.
Each person has their own period. It is not a shift: a count does not close or
lock the till, and anyone can count many times a day (for example at lunch and
at closing). A manager or the super_admin then approves or rejects the count; a
manager never reviews their own count (403 `CANNOT_REVIEW_OWN_COUNT`, another
manager or the super_admin does), while the super_admin may review their own.
Only an approved count closes the period and sends its money to the money
accounts. Below, "cashier" means whoever counts.

- The money of each drawer is kept as drawer entries (`DrawerEntry`), and each
  entry belongs to exactly one period. A sale (the part not on khata) goes to
  the cashier who made it. A void or a refund comes out of the drawer of the
  cashier who made the bill, by the bill's payment method. A return without a
  receipt comes out of the drawer of whoever made it. A khata payment (cash
  only) goes to whoever took it, and its void comes out of the same drawer.
  Saving a count claims every entry of the cashier not yet in a count, so a
  sale saved a moment later goes to the next period.
- **Expected** cash = **Opening float** (the cash the last approved count kept
  in the drawer, 0 before the first count) + **Cash sales** - **Cash refunds**
  (refunds and voids) + **Khata received**. JazzCash, Easypaisa, bank and card
  are not in the cash; their takings of the period (sales less refunds and
  voids) are kept on the count.
- On the till (`/pos`), the **Cash count** button in the header opens a side
  panel (it is not on the Dashboard). It says "Not counted yet
  today. Your drawer should hold Rs 12,450." (after a count today: "Your drawer
  should now hold Rs 3,200.") and "Your next count covers everything since"
  the date and time of the last approved count ("This is your first count, so
  it covers all your sales so far." before the first one). It also shows the
  latest count of today, or the one waiting, with its status and, once
  approved, what was sent to the accounts.
- **Count cash** opens a dialog with how many notes of Rs 5,000, 1,000, 500,
  100, 50, 20 and 10, the total of the coins, **Keep in drawer (float)** and an
  optional note. The summary below shows Opening float, Cash sales, Cash
  refunds, Khata received, **Expected**, **Counted**, **Difference** (**Short
  by** in red, **Over by** or **Matches**) and **Hand over** (counted less
  kept). The float cannot be more than the counted cash (400
  `VALIDATION_ERROR` on `retained`, "Keep back no more than you counted").
  **Goes to the accounts after approval** lists the cash to hand over and the
  other methods' takings of the period with their accounts ("No account set"
  where none is chosen, with a red line that a manager cannot approve the count
  until one is chosen).
- The server works out the expected cash, the difference, the shortage and the
  excess (kept apart; one of them is 0) and the handed-over cash when the
  count is saved.
- Offline bills still waiting on the till are not in the expected cash yet; the
  dialog warns while the cashier has any.
- A new count is **Waiting for approval**. Nothing goes to any account yet.
  One count per cashier can wait at a time: until it is reviewed, **Count
  cash** is disabled and the panel says "Your last count is waiting for
  approval. Count again after it is reviewed." Sales made meanwhile go into
  the next period.
- **Cash counts** (`/cash-counts`; management always, a cashier only with
  `reports`, to read) lists every cashier's counts of the chosen days (today by
  default) with **Period** (from the last approved count, or "First count", to
  this count), **Cashier**, **Expected** (with its parts), **Counted** (with the
  notes and coins), **Short/Over**, **Kept in drawer**, **Handed over**,
  **Note**, **Status** and **Sent to accounts**. The **Waiting for approval**
  filter shows the waiting counts of any day, so yesterday's close can be
  approved in the morning. A manager's own waiting count shows "Your own count"
  instead of the buttons.
- **Approve** (super_admin or manager) closes the period. The handed-over cash
  goes to the account for Cash in **Settings → Sales money**, and each other
  method's takings of the period to its account, as **Sales takings** entries
  ("Cash handed over", "JazzCash sales" and so on) linked to the count. The
  kept float is never sent and is not sales: it opens the cashier's next
  period. The shortage or excess is not posted on its own; the account gets
  the cash actually handed over. Each approval moves only its own period's
  money and never changes earlier postings.
- Approving is **blocked** while the account for Cash, or for any method with
  takings in the count, is not chosen or is closed. The Approve dialog then
  shows a red "Choose a finance account for Cash and Card" (the methods
  missing), "A count with this money cannot be approved until one is chosen in
  Settings under Sales money.", with an **Open Settings** link for the
  super_admin or "Ask the owner to choose one." for a manager, and its
  **Approve** button is disabled. The Cash counts page shows the same warning
  under its title while Cash has no active account.
- **Reject** (super_admin or manager, with an optional reason): nothing moves,
  the count's entries go back to the open period, and the cashier's next count
  includes everything again.
- When two managers approve the same count at once, only one approval counts;
  the other gets "This cash count is already reviewed".
- The audit log has **Cash count approved** (`cash_count.approve`) and **Cash
  count rejected** (`cash_count.reject`).
- **After updating from an earlier version:** sales, refunds and khata
  payments saved before the update are in no counting period, so each
  cashier's first count after the update covers only new ones. Approve or
  reject the counts still waiting before you update.

**Sales money** (in **Settings**, super_admin only) chooses one account per
payment method (Cash, JazzCash, Easypaisa, Bank transfer, Card), or **No
account**. A count with money of a method that has no account cannot be
approved. Only active accounts can be newly chosen; a chosen account that was
closed later shows "This account is closed, so a cash count with this money
cannot be approved." It is
`salesAccounts: { cash, jazzcash, easypaisa, bank, card }` (an account id or
`null`) in `GET` and `PATCH /api/settings`. `pnpm seed` chooses "Cash in shop"
for Cash; `seed:demo` chooses its "JazzCash" wallet for JazzCash and "Meezan
Bank" for Bank transfer and Card, for methods that have no account yet.

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/cash-counts/today` | any staff (own drawer) | `{ period: { since }, expected: { openingFloat, cashSales, cashRefunds, khataPayments, total }, salesMoney: [{ method, takings, account }], pending, cashCounts }`: the open period (`since` is `null` before the first count), its money per method with the account it goes to (or `null`), the waiting count (or `null`) and the counts of today |
| POST | `/api/cash-counts` | any staff (own drawer) | `{ clientRequestId, notes: { "5000": 2, ... }, coins?, retained?, note? }` (`retained` is the float kept in the drawer) -> 201 `{ cashCount }` (200 on a replay). 400 `VALIDATION_ERROR` when `retained` is more than the counted cash, 409 `CASH_COUNT_PENDING` while a count of the cashier waits |
| GET | `/api/cash-counts` | management, a cashier with `reports` | `page, limit, dateFrom, dateTo, status` (`pending`, `approved` or `rejected`); today by default. `status=pending` without dates returns the waiting counts of every day |
| POST | `/api/cash-counts/:cashCountId/approve` | super_admin, manager (no permission switch; a manager not their own) | `{}` -> `{ cashCount }`; closes the period and sends its money. 404 `CASH_COUNT_NOT_FOUND`, 403 `CANNOT_REVIEW_OWN_COUNT`, 409 `CASH_COUNT_NOT_PENDING` (already approved or rejected), 409 `SALES_ACCOUNT_MISSING` (the methods without an active account in `details`), 409 `CASH_COUNT_OUTDATED` (another count of the cashier closed this period first; reject it) |
| POST | `/api/cash-counts/:cashCountId/reject` | super_admin, manager (a manager not their own) | `{ note? }` (the reason, up to 500 characters) -> `{ cashCount }`; nothing moves and the period stays open. 404 `CASH_COUNT_NOT_FOUND`, 403 `CANNOT_REVIEW_OWN_COUNT`, 409 `CASH_COUNT_NOT_PENDING` |

A count in the API has `period` (`{ since, until }`; `since` is `null` for a
cashier's first count), `expected` (`{ openingFloat, cashSales, cashRefunds,
khataPayments, total }`), `counted`, `difference`, `shortage` and `excess`,
`retained` (the float kept), `handedOver` (counted less retained), `status`
(`pending`, `approved` or `rejected`), `takings` (each method's money of the
period; for cash, the cash sales less refunds plus khata received), `review`
(`{ by: { id, name }, at, note }`, or `null` while waiting) and `postings`
(what approval sent to each account, empty until then). Counts saved before
approvals existed read as approved, and counts saved before periods existed
as keeping nothing back (`retained` 0, `handedOver` the counted cash).

Note counts are whole numbers from 0 to 100,000; only the notes above are
accepted (400 otherwise). Money is in paisa, as everywhere.

## Demo data

```bash
pnpm seed                         # staff accounts and the "Cash in shop" account for cash sales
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
such as Ketchup never sell (dead stock report). Next to "Cash in shop" it adds
a "Meezan Bank" account (opening balance Rs 150,000) and a "JazzCash" wallet
(Rs 8,000) when no account has those names, and sends JazzCash sales to the
wallet and Bank transfer and Card sales to "Meezan Bank" (only for methods
that have no account in **Settings → Sales money**). The demo supplier payments come
from "Cash in shop" (which therefore goes below zero), and one supplier has a
saved HBL account.
