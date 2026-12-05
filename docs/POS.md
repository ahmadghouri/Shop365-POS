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
| Reports (total sales, profit, stock value, supplier dues) | yes | yes | own sales today |
| Sell at the till (`/pos`) | yes | yes | yes |
| Sales list and receipt reprint | all sales | all sales | own sales |
| Void a sale, record a return | yes | yes | no |

The backend checks every role on every request; the UI only hides what a role
cannot use.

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
- **Generate** creates an unused in-store EAN-13 barcode (prefix `2`).
  **Print labels** prints name, price and barcode on 50 mm labels.
- **Shop only** marks fresh items such as meat. They are never kept in the
  warehouse: they cannot be transferred, and purchase orders receive them into
  the shop.
- Low-stock alerts are set per location. The product list can filter by low
  stock.
- `unitType` (weight, volume, piece) cannot change after the product is created.

## Stock

There are exactly two locations: **warehouse** and **shop**. Every change writes
a row in the stock ledger (**Inventory → Stock movements**) with the balance
after it. Stock never goes below zero: a change that would do so is rejected as
a whole.

- **Adjust stock** (product menu): opening stock or stock in (with optional cost
  and expiry date), wastage, damage, expired, count correction (enter the counted
  quantity) or other.
- **Transfers** move stock between the warehouse and the shop in one step.
  Scanning a unit barcode adds that unit's quantity.
- **Expiry**: stock that arrives with an expiry date is kept as a batch. Sales,
  transfers and removals use the batch that expires first. **Inventory → Expiry**
  lists expired and soon-expiring batches; **Remove** takes a batch out as expired.
  The till warns when a product has expired stock in the shop.
- Every stock change accepts a `clientRequestId`, so a retried request is applied
  only once.

## Purchasing

- **Suppliers** have a balance: what the shop owes them. It starts at the opening
  balance, grows with each received order and shrinks with each payment.
- **Purchase orders**: `draft → ordered → received`, or `cancelled` from draft or
  ordered. Only drafts can be edited.
- In the order form, scanning a unit barcode adds that unit's quantity (scanning
  a "Box of 8" twice adds 16 packets). Cost is per kg, per L or per piece.
- **Receive** is one click in one transaction: each line can change its quantity
  (0 = not delivered), cost and expiry date. Stock goes in (shop-only products to
  the shop, the rest to the warehouse), the average cost updates, the supplier
  balance grows and an optional payment made now is recorded. A second Receive
  of the same order is rejected.
- **Direct stock-in** creates the order and opens Receive at once, for goods that
  arrive without an order (for example the daily chicken delivery).
- Supplier detail shows the statement (purchases, payments, running balance),
  payments and the supplier's orders.

## Selling (`/pos`)

- Scan a barcode or search by name or SKU. A unit barcode adds that unit at its
  price, so a promo barcode sells at the promo price.
- Picking a product opens its units and a **custom quantity** (for example 1.5 kg
  priced from the rate).
- Discount: a cashier can give up to the `maxCashierDiscountPercent` in
  settings; the manager and super_admin can discount up to the subtotal.
- Cash only: cash received, quick amounts and change. An empty cash field means
  the exact amount, so a sale can complete as soon as the cart has items.
  Shortcuts: F2 search, F4 cash, F8 complete and print, F9 complete sale, Esc
  clear the cart.
- Prices always come from the server. If they changed since the till loaded, the
  sale is rejected with the new total and the cart shows the new prices.
- A sale with too little shop stock is rejected and the short lines are marked.
  The cart is kept for a retry, and a retried sale is never charged twice.
- The receipt prints on 80 mm paper and can be reprinted from **Sales**.
  **Complete & print** completes the sale and opens the print dialog for its
  receipt in one click.
- On **Sales**, clicking a sale's row opens it: the items sold, the time, the
  cashier, the totals and any returns.
- The receipt ends with a barcode of its invoice number. On **Sales**, scanning
  it (or typing the number, such as `12` or `INV-000012`) and pressing Enter
  opens that sale: what was bought, when and by which cashier. A cashier can
  open only their own sales.

## Voids and returns

- **Void** cancels a whole sale and puts its stock back in the shop. Only a sale
  without returns can be voided.
- **Return** takes back part of a sale. The refund is worked out from the price
  paid after the bill discount. A line sold as a unit (for example a "Box of 8")
  is returned in whole units. Untick **Back to stock** for items that cannot be
  sold again (for example spoiled meat).

## Reports

**Reports** shows sales totals for a date range (in the shop's time zone), top
products, stock value at average cost, and what is owed to suppliers.

The **Dashboard** shows today's sales (a cashier sees only their own, without
profit) and, for the manager and super_admin, low stock per location and expired
batches.

## Demo data

```bash
pnpm seed                         # staff accounts
pnpm --filter backend seed:demo   # sample shop
```

`seed:demo` runs only outside production and only once. It adds 10 products
(including the examples above and shop-only chicken), two suppliers, a received
order, a direct stock-in, an order waiting to be received, a transfer, an expired
and a soon-expiring batch, and two sales.
