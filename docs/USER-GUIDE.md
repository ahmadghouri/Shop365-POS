# Grocery POS user guide

This guide is for the people who work in the shop: the cashier, the manager and
the owner. It explains which button to press and what happens next.

Button and page names are written in **bold**, exactly as they appear on the
screen. Amounts are shown in Rs, but your shop may use a different currency
label (see [Settings](#settings)).

A printable PDF manual with pictures is in [manual/Grocery-POS-User-Manual.pdf](manual/Grocery-POS-User-Manual.pdf).

Contents:

1. [Getting started](#1-getting-started)
2. [Cashier](#2-cashier)
3. [Manager](#3-manager)
4. [Owner](#4-owner)
5. [Daily, weekly and monthly routines](#5-daily-weekly-and-monthly-routines)
6. [Troubleshooting](#6-troubleshooting)

## Who can do what

There are three roles.

| Role | What they do |
|---|---|
| **Cashier** | Sells at the till, sees their own sales, adds khata customers and takes khata payments. |
| **Manager** | Everything about running the shop: products, stock, suppliers, purchase orders, voids and returns, reports. The owner can switch off some of these for each manager. |
| **Super admin** (the owner) | Everything a manager can do, plus staff accounts, roles, manager permissions, shop settings and the audit log. |

If you cannot see a page in the menu, your role does not use it.

---

## 1. Getting started

### Sign in

1. Open the POS in the browser.
2. Type your **Email** and **Password**.
3. Press **Sign in**.

You arrive at the **Dashboard**. Accounts are created by the owner. There is no
"sign up" button.

### The menu

The menu is on the left side of the screen. On a small screen, press the menu
button at the top left to open it.

| Menu item | Who sees it |
|---|---|
| **Dashboard** | Everyone |
| **Point of sale** (the till) | Everyone who is allowed to sell |
| **Sales** | Everyone (a cashier sees only their own sales) |
| **Customers** | Everyone who is allowed to sell |
| **Reports** | Manager and owner (if reports are switched on) |
| **Catalog:** **Products**, **Categories** | Manager and owner |
| **Inventory:** **Transfers**, **Stock movements**, **Expiry**, **Stock counts**, **Conversions** | Manager and owner |
| **Purchasing:** **Purchase orders**, **Suppliers**, **Reorder** | Manager and owner (**Reorder** needs reports switched on) |
| **Admin:** **Staff**, **Settings**, **Audit log** | Owner only |
| **My profile** | Everyone |

### The Dashboard

- The top shows today's sales. A cashier sees only their own sales.
- **Payments today** shows what came in by each payment method, less refunds
  given back that way. **Cash in drawer today** is the cash that should be in
  the drawer from today's sales. Khata is not included.
- **Open the till** takes you to the **Point of sale** page.
- Managers and the owner also see **Needs attention**: **Low in the shop**,
  **Low in the warehouse** and **Expired batches**. Click a line to open the list.
- The owner, and managers with reports switched on, also see **This month at a
  glance**: this month's sales, last month's sales, the change against the same
  days of last month, this month's profit, a **Daily sales** chart, a
  **Monthly sales** chart (last 12 months), **Top products** and
  **Sales by category**. **All reports** opens the Reports page.
- **Active sessions** lists the devices where you are signed in.
  **Sign out everywhere** signs you out on all of them, including this one.

### Dark or light mode

- Press the sun or moon button at the top of the screen to switch between dark
  and light.
- Or open **My profile**, go to **Appearance** and choose **Light**, **Dark** or
  **System** (follows the computer).

The choice is saved in this browser only.

### My profile

On **My profile** you can:

- add a **Profile picture**,
- change your name (**Save name**),
- change your email (**Change email**, needs your current password),
- change your password (**Change password**). This signs you out on your other
  devices.

### Sign out

1. Press **Sign out** at the top right.
2. Press **Sign out** again to confirm.

Always sign out when you leave the till, so nobody sells under your name.

---

## 2. Cashier

### Open the till

Press **Point of sale** in the menu (or **Open the till** on the Dashboard).
You can sell straight away.

The till fills the whole screen. The top bar shows the shop name,
**Cashier:** with your name, **Sales**, the keyboard button, the dark or light
button and **Sign out**. Managers also see **Back to app**, which returns to
the menu.

### Keyboard shortcuts

Press the **keyboard** button in the top bar (or **?** when you are not typing
in a box) to see every shortcut you can use.

| Key | What it does |
|---|---|
| **F2** | Go to the search box |
| **F4** | Pay by cash and go to the **Cash received** box |
| **F6** | Open **Price check** |
| **F8** | **Complete & print** |
| **F9** | **Complete sale** |
| **Esc** | Clear the cart (asks first) |
| **Alt+C** | Choose the customer |
| **Alt+I** | Go to the **Discount** box |
| **Alt+K** | Go to the **On khata** box (after choosing a customer) |
| **Alt+X** | **Exact** cash |
| **Alt+O** | Open **Other** (JazzCash, Easypaisa, Bank transfer, Card) |
| **Alt+S** | Open **Sales** |
| **Alt+B** | **Back to app** (managers) |

These keys work even while the cursor is in the search box, but not while
another window is open on the screen. When the **Sale complete** window is
open, **Alt+P** prints the receipt and **Alt+N** starts a new sale.

On the other pages, **Alt+1** to **Alt+8** open a page from the menu:
**1** Dashboard, **2** Point of sale, **3** Sales, **4** Customers, **5**
Reports, **6** Products, **7** Purchase orders, **8** Transfers. You only get the pages you can see in the menu, and these keys do
nothing while you are typing in a box.

### Add items to the cart

**Scan a barcode**

1. Make sure the cursor is in the search box at the top (press **F2**).
2. Scan the item. It goes straight into the cart.

A pack barcode adds that pack at its own price. For example, a promo pack
barcode adds the promo pack at the promo price.

**Search by name or SKU**

1. Type part of the name (or the SKU) in the search box.
2. The list shows each match with its stock **in shop** and its price.
3. Click the product.

A red warning sign next to a name means that product has expired stock in the
shop.

**Choose a unit or a custom weight**

When the product has sizes (units) or is sold by weight or volume, a window
opens:

- Click a unit button (for example **250 g**, **1 kg**, **Box of 8**). It shows
  its price.
- Or type an amount in **Custom quantity** (for example 1.5 kg). **Price** shows
  what it costs. Press **Add to cart**.

A product sold by the piece without units goes straight into the cart.

**Scale labels (meat, daal and other weighed items)**

If your shop uses a label scale, weigh the item on the scale and scan the label
it prints. The product is added with that exact weight, priced from the rate per
kg. If the screen says "No product has scale code ...", the product number on
the scale does not match any product. Tell the manager.

**Change or remove a line**

- Use **-** and **+**, or type the count, to change how many.
- Press the bin button on the line to remove it.
- **Clear (Esc)** removes everything after you confirm with **Clear cart**.

A sale can have at most 200 lines. If the till says so, complete this sale
first and start a new one.

### Price check

Use it when a customer asks "how much is this?". Nothing is added to the cart.

1. Press **Price check (F6)**.
2. Scan the item or type its name.
3. The window shows the rate, the price of each unit (the scanned pack is
   highlighted) and the stock **in shop**.
4. To price a loose amount, type it in **Custom quantity**. A scale label fills
   in the weight for you.
5. Press Esc or click outside the window to close it.

### Discount

1. Type the amount in **Discount** (an amount in rupees, not a percent).
2. The **Total** updates.

A cashier can give only up to the limit the owner sets. If you go over it, the
screen tells you the most you can give ("Ask a manager for more"). If the limit
is 0, cashiers cannot give a discount. A manager or the owner can give any
discount up to the subtotal.

The total is rounded to the nearest rupee. The difference shows as **Round off**.

### Take cash and complete the sale

1. Press **F4** and type the cash the customer gives in **Cash received**. Or
   press **Exact** or a note button (Rs 500, Rs 1,000, Rs 5,000).
2. Check **Change**. If it says **Short by**, the customer has not given enough.
3. Press **Complete sale (F9)**, or **Complete & print (F8)** to also print the
   receipt.

If you leave **Cash received** empty, the till takes it as the exact amount.

### Take JazzCash, Easypaisa, a bank transfer or a card

Cash is the default. When the customer pays another way:

1. Press **Other** (next to the note buttons), or **Alt+O**.
2. Pick **JazzCash**, **Easypaisa**, **Bank transfer** or **Card**.
3. The till shows "Paid by JazzCash: Rs ..." in place of **Cash received** and
   **Change**. Check that the customer has paid this amount.
4. Optional: type the transaction ID in **Reference**.
5. Press **Complete sale (F9)** or **Complete & print (F8)**.

A bill is paid by one method only. To go back to cash, press **Cash** (or **F4**,
or **Alt+X** for exact cash). The next sale starts on cash again. The receipt
shows "Paid by: JazzCash (Ref ...)" in place of Cash and Change.

The **Sale complete** window shows the receipt. Give the customer their change
and receipt. Press **Print receipt** if you need a paper copy, then
**New sale**.

### When the till refuses the sale

The cart is always kept, so you can fix it and press complete again. A sale is
never charged twice.

| Message | What it means | What to do |
|---|---|---|
| "Not enough stock in the shop for the highlighted items" | The shop shelf (in the system) has less than you are selling. The line shows "Only ... in stock". | Lower the quantity or remove the line. Tell the manager, who may need to move stock from the warehouse. |
| "Prices changed (the new total is ...)" | A manager changed a price after the till loaded. | The cart now shows the new prices. Tell the customer the new total and complete again. |
| "Some items are no longer for sale" | A product was switched off. | Remove the highlighted lines. |
| "Could not reach the server" | The network or the server is down. | Wait a moment and complete again. |
| "The discount cannot be more than the subtotal" or the cashier limit message | The discount is too big. | Lower the discount. |

### If your shop uses khata (customer credit)

A khata customer can pay part or all of a bill later.

**At the till**

1. In **Customer**, click **Walk-in customer** and search by name or phone.
2. Pick the customer. If they are new, press **Add new customer**.
3. Type the amount to put on their account in **On khata**. The hint shows what
   they already owe and their credit limit.
4. **Cash due** shows what they pay now. Take that cash and complete the sale,
   or press **Other** to take the rest by JazzCash, Easypaisa, bank or card.

The receipt shows the amount **On khata** and their new **Khata balance**. The
till refuses an amount over the customer's credit limit, and an inactive
customer cannot buy on khata.

**Taking a khata payment**

1. Open **Customers** and click the customer.
2. Open the **Payments** tab and press **Record payment**.
3. Type the **Amount** (and a note if you like) and press **Record payment**.

The **Statement** tab shows every khata
sale, return and payment with the running balance. **Print statement** prints
it on receipt paper for the customer.

Only a manager can set a credit limit or void a khata payment.

### Reprint a receipt

1. Open **Sales** (in the menu, or the **Sales** button on the till).
2. Pick the day with the **From** and **To** dates. Today is shown by default.
3. Click the sale's row.
4. Press **Print receipt**.

### Open a sale by scanning its receipt

Every receipt ends with a barcode of its invoice number.

1. Open **Sales**.
2. Click in the box "Scan a receipt or type its invoice number".
3. Scan the receipt barcode, or type the number (for example `12` or
   `INV-000012`) and press Enter.

The sale opens with what was bought, when, by which cashier and how it was
paid. This searches all dates. The **Sales** list shows each sale's
**Payment** and can show one payment method only. A cashier can open only their own sales.

---

## 3. Manager

Your owner may have switched off some actions for your account. If a button is
missing or the screen says "The owner has turned this off for your account",
ask the owner.

### Categories

1. Open **Categories** and press **Add category**.
2. Type the **Name** and press **Add category**.

The row menu has **Rename** and **Deactivate**. Products in a deactivated
category stay in the system, but the till hides them until you press
**Activate**.

### Products

Open **Products**. The list shows each product's category, price and stock in
the **Warehouse** and the **Shop**. Stock is shown in the largest pack too, for
example "10 × Box of 8 + 3 pcs (83 pcs)". A **Low stock** badge means the stock is at
or below its alert level. Use the filters to see a category, inactive products,
or **Low in warehouse** / **Low in shop**.

**Add a product**

1. Press **Add product**.
2. Fill in:
   - **Name**
   - **SKU (optional)**: your own short code.
   - **Category**
   - **Sold**: **By weight (kg)**, **By volume (L)** or **By piece**. This
     cannot be changed later.
   - **Sale price** per kg, per L or per piece.
   - **Scale code (optional)**: only for weighed items sold from scale labels.
     Use the same number as the product number on the scale.
   - **Low stock alert: warehouse** and **Low stock alert: shop**.
   - **Shop only**: tick it for fresh items such as meat. They are never kept in
     the warehouse.
   - **Active (shown at the till)**.
3. Add units (see below).
4. Press **Add product**.

**Units (sizes and packs)**

A unit is a size or pack you sell, such as **250 g**, **1 kg** or **Box of 8**.
All units share the product's one stock.

- Press a ready-made size button (for example **250 g**, **500 g**, **1 kg**),
  or **Add unit**.
- **Label**: the name shown at the till and on the receipt.
- **Contains**: how much of the product is in this unit.
- **Barcode**: scan the maker's barcode, or press **Generate** to make a new
  shop barcode.
- **Price**: leave it empty to follow the sale price (shown as **Auto**). Type a
  price for a fixed price, such as a promo pack or a bag with a discount.
  **Use auto price** removes a fixed price.
- **Remove unit** deletes the unit.

Example: Daal Mash at Rs 480/kg with units 250 g, 500 g and 1 kg sells at
Rs 120, Rs 240 and Rs 480. If you change the rate, the units follow.

**Product row menu**

Each row has a menu with **Edit**, **Adjust stock**, **Convert stock**,
**Print labels** and **Stock history**.

**Barcodes and labels**

1. Make sure the units have barcodes (scan one or press **Generate**).
2. In the product's menu press **Print labels**.
3. Choose how many labels for each unit.
4. Press **Print ... labels**.

Labels are 50 mm wide and show the name, unit and barcode. Tick **Show price on
labels** to add the price (off by default, because prices change often).

### Stock

The shop has two places: the **warehouse** and the **shop**. The till sells
only from the shop stock. Stock can never go below zero. A change that would
make it negative is refused.

**Adjust stock** (product menu)

1. Choose the **Location**.
2. Choose the **Reason**: **Opening stock**, **Stock in**, **Wastage**,
   **Damage**, **Expired**, **Count correction** or **Other**. For **Other**,
   choose **Add stock** or **Remove stock**.
3. Type the quantity. For **Count correction**, type the **Counted quantity on
   hand**, and the system works out the difference.
4. For stock coming in, you can add the **Cost (optional)** and the
   **Expiry date (optional)**.
5. Press **Save adjustment**.

**Transfers** (warehouse and shop)

1. Open **Transfers** and press **New transfer**.
2. Choose **From** and **To**.
3. Scan or search each product and type the quantity. Scanning a pack barcode
   adds that pack's quantity.
4. Press **Move to shop** (or **Move to warehouse**).

The stock moves at once. Shop only products cannot be transferred.

**Stock movements**

**Stock movements** lists every stock change (sales, purchases, transfers,
returns, adjustments) with the balance after it. **Stock history** in a
product's menu shows the same list for one product.

**Expiry**

Stock that came in with an expiry date is kept as a batch. The oldest batch is
sold first.

1. Open **Expiry**.
2. The **Expired** tab lists expired batches. **Expiring soon** lists batches
   that expire within the days you choose in **Expiring within**.
3. Press **Remove** on a batch, then **Remove stock**, to take it out as
   expired.

The till warns the cashier when a product has expired stock in the shop.

**Stock counts**

1. Open **Stock counts** and press **New count**.
2. Choose the **Location** and, if you like, one **Category**. Press
   **Start count**.
3. Count the shelves. Scan a barcode to add one pack to that line, or type the
   counted quantity.
4. Press **Save** to keep your work. You can come back later.
5. When finished, press **Complete count** and confirm.

Each counted line that differs from the system is corrected to what you
counted. Lines you left empty do not change. The finished count shows
**Shortage**, **Excess** and **Net variance**, valued at the average cost (values only
with the **Reports** permission).
**Cancel count** closes the count without changing stock.

**Conversions** (for example a bag into loose stock)

1. On **Products**, open the bag's menu and press **Convert stock**.
2. Choose the **Location** and type the quantity of the bag.
3. In **Convert into**, search the loose product and type its quantity.
4. With the **Reports** permission, the window shows the value moved and the new
   cost of the loose product.
5. Tick **Remember this conversion for ...** to fill it in next time.
6. Press **Convert**.

**Conversions** in the menu lists every conversion.

### Suppliers

1. Open **Suppliers** and press **New supplier**.
2. Fill in **Name**, **Phone**, **Address**, **Notes** and the
   **Opening balance** (what you already owe them, 0 if nothing).
3. Press **Add supplier**.

Click a supplier to see **We owe** (or **They owe us**) and four tabs:

- **Statement**: purchases, payments and returns with the running balance.
- **Payments**: press **Record payment**, type the **Amount** and press
  **Record payment**. **Void** cancels a payment (a reason is needed).
- **Purchase orders**: this supplier's orders.
- **Returns**: goods sent back (see below).

### Purchase orders

An order goes **Draft**, then **Ordered**, then **Received**. A draft or
ordered order can also be **Cancelled**.

**Create an order**

1. Open **Purchase orders** and press **New purchase order**.
2. Choose the **Supplier** and, if you like, the **Expected date (optional)**.
3. Scan or search products and type the quantity and the cost (per kg, per L or
   per piece).
4. **Taxes (optional)**: if the supplier adds taxes, press **Add tax** for each
   one. Type the **Tax name** (for example GST), choose the **Type** (**Percent
   of the goods**, such as 17.5, or **Fixed amount**, such as Rs 500) and the
   value. The bin button removes a tax. The order shows the **Subtotal**, each
   tax with its amount, the **Total**, and each product's cost **with tax**.
5. Press **Save draft**.
6. When you send the order to the supplier, press **Mark as ordered**. After
   that it cannot be edited (taxes included).

**Receive an order (with kaat)**

1. Open the order and press **Receive**.
2. For each line, check **Received** (0 means it did not arrive), **Cost** and
   **Expiry (optional)**.
3. **Kaat (optional)**: the amount lost before it reaches the shelf (sacking,
   dust, moisture, torn packets). For example, 2 kg short on a 50 kg bag.
4. **Taxes**: the order's taxes are already filled in. Change, add (**Add tax**)
   or remove them so they match the supplier's final bill.
5. Type the **Supplier invoice number (optional)**.
6. Type **Paid now** (0 if you paid nothing). The rest is added to what you owe.
7. Press **Receive Rs ...**.

Stock goes into the warehouse (shop only items go to the shop). With kaat, the
supplier is still owed for the full quantity, but only the rest goes into
stock, so the cost per kg goes up a little.

**Taxes on a delivery.** A percent tax is worked out on what actually arrived;
a fixed tax stays as ordered. The supplier is owed the full total with taxes.
Each line shows **With tax**: its cost per kg, L or piece including its share
of the taxes. That is the real cost, so product costs and margins include the
tax. Example: 50 kg for Rs 20,000 with 20% GST is Rs 24,000, so rice costs
Rs 480 per kg. Set the sale price from that. The order page shows the tax lines
and a **Cost incl. tax** column (it also includes kaat).

**Direct stock-in**

For goods that arrive without an order (for example the daily chicken):

1. On **Purchase orders**, press **Direct stock-in**.
2. Choose the supplier and list what arrived.
3. Add the bill's taxes if any, press **Continue to receive** and finish as
   above (the taxes can still be changed there).

**Reorder**

**Reorder** lists products that will run short. Type the **Days to cover**, tick
the products, choose the supplier for each, and press **Create draft orders**.
Check each draft before you mark it as ordered.

### Supplier returns (debit notes)

1. Open the supplier and the **Returns** tab.
2. Press **Return items**.
3. Choose **Return from** (warehouse or shop) and add the items and quantities.
   An empty cost uses the last cost from this supplier.
4. Add a **Reason (optional)** and press **Record return**.

The stock goes out and the total comes off what you owe. Press **Print** on the
return to print the debit note for the supplier.

### Voids and returns

Open **Sales** and click the sale.

**Void a whole sale**

1. Press **Void sale**.
2. Type the **Reason** and press **Void sale**.

Every item goes back to shop stock. This cannot be undone. A sale that already
has a return cannot be voided.

**Return some items**

1. Press **Return items**.
2. Type what the customer brings back. Leave an item empty to keep it sold. A
   pack (such as a Box of 8) is returned in whole packs.
3. Untick **Back to stock** for items that cannot be sold again (for example
   spoiled meat).
4. Type the **Reason** and press **Record return**.

The refund is worked out from the price paid after the bill discount. A khata
sale's refund comes off the customer's khata first. The rest goes back the way
the customer paid: cash for a cash sale, otherwise send it back by JazzCash,
Easypaisa, bank or card (the sale page says "Rs ... by JazzCash").

### Reports

Open **Reports** and choose the days with **From** and **To** (this month by
default). Sales numbers
cover completed sales in those days. Stock and supplier numbers are for right
now.

| Report | What it tells you |
|---|---|
| Top cards | **Net sales**, number of **Sales**, **Average basket** (average bill), **Refunds** and **Gross profit**. |
| **Sales by day** | A chart and a table with every day of the chosen days (up to 366), also days without sales: bills, net sales, refunds, revenue (net sales less refunds) and gross profit. |
| **Sales by month** | The same for each month of the last 12 months, or of a year you choose. |
| **Sales by hour** | The busiest hours of the day in the chosen days. |
| **Sales by cashier** | Bills and net sales for each cashier. |
| **Payments** | For each payment method (Cash, JazzCash, Easypaisa, Bank transfer, Card): bills, amount received, refunds given back that way and the net. Khata parts are left out. |
| **Profit** (**By category**, **By product**) | What you earned: revenue (after discounts and returns) minus cost. **Margin** is profit as a percent of revenue. |
| **Top products** | Best sellers by sales amount, or **By quantity** (kg, litres and pieces counted alike). |
| **Kaat** | Stock lost on delivery but billed by suppliers, by product and by supplier, at cost. |
| **Dead stock** | Products in stock that did not sell at all in the last **Days** you choose, and the money stuck in them. |
| **Product margins** | For each product and fixed-price unit: last cost, average cost, sale price and margin. Flags: **No cost**, **Loss** (sold below cost) and **Low margin** (under 5%). Tick **Show only problems** to see only flagged rows. |
| **Stock value** | Value of the stock in the warehouse and the shop at average cost, and how many items are low. |
| **Supplier payables** | How much you owe suppliers in total, and the largest balances. |

**Export and print**

- Each table has a **CSV** button. It downloads the table to open in Excel.
- **Print / Save as PDF** prints all the tables, or saves them as a PDF.

---

## 4. Owner

The owner (super admin) can do everything in the Manager section, plus the
following.

### Staff accounts

**Add a staff member**

1. Open **Staff** and press **Add staff**.
2. Type the **Name**, **Email**, choose the **Role** and type a **Password**
   (at least 8 characters, with a letter and a number).
3. Press **Create account**.
4. Tell the person their email and password.

**Change a staff account**

Each row has a **Role** list and a menu with:

- **Edit name**
- **Set password**: sets a new password. The person is signed out everywhere.
- **Permissions** (managers only, see below)
- **Sign out everywhere**
- **Deactivate** / **Activate**: a deactivated person cannot sign in. Staff are
  never deleted, so old sales keep their name.

Changing a role or a password, or deactivating an account, signs that person
out. You cannot change your own role or deactivate yourself.

### Manager permissions

1. On **Staff**, open the manager's menu and press **Permissions**.
2. Turn off what this manager should not do.
3. Press **Save**.

| Switch | Allows |
|---|---|
| **Catalog** | Add and edit products and categories. |
| **Stock** | Adjust stock and remove expired batches. Also stock counts and conversions. |
| **Transfers** | Move stock between the warehouse and the shop. |
| **Suppliers** | Add and edit suppliers. |
| **Supplier payments** | Record and void payments to suppliers. |
| **Purchase orders** | Create, edit, order and cancel purchase orders. Also supplier returns. |
| **Receive stock** | Receive purchase orders into stock. |
| **Voids and returns** | Void sales and take returns. |
| **Sell** | Use the till. |
| **Customers and khata** | Edit customers and credit limits, void khata payments. |
| **Reports** | See shop-wide sales, profit, stock value and supplier balances, and the shop's cost prices: average and last cost, margins, the value of counts and conversions. Without it these values are hidden. Supplier bill prices (orders, receiving, returns) stay visible. |

Every switch is on for a new manager. A change works on the manager's next
click, without signing in again. Changing someone's role turns all switches
back on.

### Settings

Open **Settings**, change what you need and press **Save settings**.

- **Shop name**, **Phone**, **Address**: printed on receipts.
- **Currency label**: shown with every amount, for example Rs.
- **Time zone**: for example Asia/Karachi. Decides when each day starts in
  reports.
- **Receipt footer**: printed at the bottom of every receipt.
- **Cashier discount limit (%)**: the biggest bill discount a cashier can give.
  0 means cashiers cannot give a discount.
- **Scale barcodes**: tick **Sell weighed items from scale labels** if you use
  a label scale. Then set:
  - **Scale prefix**: 21 to 29 (27 by default). It must match the scale.
  - **Scale code digits**: 4, 5 or 6 (5 by default). The weight in grams takes
    the rest.

  Then give each weighed product a **Scale code** in its product form, and set
  the same number on the scale.

### Audit log

**Audit log** shows every important change: who made it, what changed and
when. For example price changes, stock adjustments, transfers, counts,
conversions, received orders, supplier payments and returns, voids, sale
returns, staff changes and settings changes.

Filter by staff, item type or action, or search by an item name or number.

### Backups

The shop's data must be backed up every day, with a copy away from the shop PC.
Your developer sets this up. See [BACKUP.md](BACKUP.md) for how backups and
restores work, and [GO-LIVE.md](GO-LIVE.md) for the checklist before the shop
starts using the POS.

---

## 5. Daily, weekly and monthly routines

### Every day

**Opening (cashier)**

1. Sign in and open **Point of sale**.

**During the day (manager)**

1. Check **Needs attention** on the **Dashboard**.
2. Move stock from the warehouse to the shop for anything **Low in the shop**
   (**Transfers**).
3. Receive deliveries (**Purchase orders**, **Receive**, or
   **Direct stock-in**). Record kaat.

**Closing (cashier)**

1. Sign out.

**Closing (manager or owner)**

1. Check that today's backup was made (see [BACKUP.md](BACKUP.md)).

### Every week

1. Count a few categories (**Stock counts**). Rotate them so every category is
   counted each month.
2. Open **Expiry** and remove expired stock. Look at **Expiring soon**.
3. Open **Reorder** and create draft orders.
4. In **Reports**, look at **Product margins** (**Show only problems**) and
   **Dead stock**.
5. Owner: read the **Audit log** for voids, returns, price changes and stock
   adjustments.

### Every month

1. In **Reports**, choose the whole month. Look at the profit, the top
   products and the kaat by supplier. Export the tables with **CSV** if you keep
   your own records.
2. Check **Supplier payables** and pay suppliers (**Record payment**).
3. Check **Customers** with **Owes money** ticked and follow up on khata.
4. Owner: review staff on **Staff**. Deactivate anyone who left. Review each
   manager's **Permissions**.

---

## 6. Troubleshooting

### The scanner adds nothing

1. Press **F2** to put the cursor in the search box, then scan again. If
   another window is open, close it first.
2. If the screen says "No product found for ...", that barcode is not on any
   product unit. A manager can add it in **Products**, **Edit**, under the
   unit's **Barcode**.
3. If the product was just added or changed, wait two minutes or reload the
   page.
4. If the product is inactive, or its category is inactive, the till hides it.
5. Test the scanner in a text editor. It must type the code and then press
   Enter. If it does not press Enter, set the scanner's "Enter suffix" (see the
   scanner's manual).

### The receipt prints wrong

In the browser's print window:

1. Choose the receipt printer.
2. Paper size 80 mm (or the printer's roll size).
3. Margins: None.
4. Scale: 100%.

If the shop name or footer is wrong, the owner changes it in **Settings**.
The same settings apply to barcode labels (50 mm), khata statements
and debit notes.

### The screen says "The owner has turned this off for your account"

The owner has switched off this action for you on **Staff**, **Permissions**.
The button disappears after this message. Ask the owner if you need it.

### "Route not found" after an update

The browser has the new version but the server is still running the old one.
Restart the POS server (or restart the shop PC if the server starts by itself),
then reload the page.

### Forgotten password

Ask the owner. The owner opens **Staff**, opens your row's menu, presses
**Set password** and types a new password. Then sign in with it and change it on
**My profile**.

(The sign-in page also has **Forgot password?**, which emails a reset link. It
works only if the shop's email sending is set up.)

### "Your account has been deactivated" or you cannot sign in

The owner may have deactivated your account, or the password was changed. Ask
the owner.
