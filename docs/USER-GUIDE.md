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
| **Cashier** | Sells at the till, sees their own sales, adds khata customers, takes khata payments and counts their cash before closing. The owner can switch on more for each cashier, for example voids and returns. |
| **Manager** | Everything about running the shop: products, stock, suppliers, purchase orders, voids and returns, reports, approving cash counts (never their own), and the money accounts, supplier payments and expenses (**Finance**). The owner can switch off some of these for each manager. |
| **Super admin** (the owner) | Everything a manager can do, plus staff accounts, roles, staff permissions, shop settings and the audit log. Only the owner can void money in, a move between accounts or an expense. |

If you cannot see a page in the menu, your role does not use it, or the owner
has not switched it on for you.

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

Next to it, **Back** returns to the page you were on before, like the
browser's back button. On a page you opened directly in a new tab (from a link
or a bookmark) it goes to the Dashboard. The Dashboard itself has no **Back**. A detail page, such as one sale or one
supplier, also has a link at the top back to its list, for example
**All sales**.

| Menu item | Who sees it |
|---|---|
| **Dashboard** | Everyone |
| **Point of sale** (the till) | Everyone who is allowed to sell |
| **Sales** | Everyone (a cashier sees only their own sales of today, unless the owner switched on **Voids and returns** or **Reports** for them) |
| **Customers** | Everyone who is allowed to sell |
| **Reports** | Manager and owner (if reports are switched on) |
| **Cash counts** | Manager and owner (a cashier only if the owner switched on **Reports**) |
| **Void items** | Manager and owner (a cashier only if the owner switched on **Reports**) |
| **Catalog:** **Products**, **Price change**, **Categories** | Manager and owner (**Price change** needs the Catalog switch) |
| **Inventory:** **Stock overview**, **Transfers**, **Stock movements**, **Expiry**, **Stock counts**, **Conversions**, **Processing** | Manager and owner (**Stock overview** needs reports switched on) |
| **Inventory:** **Write-offs** | Everyone (a cashier sees only their own; a manager or the owner approves) |
| **Purchasing:** **Purchase orders**, **Auto orders**, **Suppliers**, **Reorder** | Manager and owner (**Reorder** needs reports switched on) |
| **Finance:** **Overview**, **Accounts**, **Supplier payments**, **Expenses** | Manager and owner |
| **Admin:** **Staff**, **Settings**, **Audit log** | Owner only |
| **My profile** | Everyone |

A cashier also sees a manager page when the owner switches on what it needs,
for example **Products** and **Categories** with **Catalog** (see
[Staff permissions](#staff-permissions)). **Admin** stays owner only.

### The Dashboard

- The top shows today's sales. A cashier sees only their own sales, and only
  today's (unless the owner switched on **Reports** for them). The
  **Discounts** card is the total discount given today: bill discounts and
  item discounts together. **Gross sales** is before both.
- The owner, and anyone with reports switched on, can check other days with
  the **From** and **To** dates above the cards. The cards and the payments
  card (then called **Payments**) cover those days.
- **Payments today** shows what came in by each payment method, less refunds
  given back that way. **Cash in drawer today** is the cash that should be in
  the drawer from today's sales. Khata is not included.
- **Open the till** takes you to the **Point of sale** page.
- Managers and the owner also see **Needs attention**: **Low in the shop**,
  **Low in the warehouse**, **Expired batches** and **Auto orders to check**
  (see [Auto orders](#auto-orders)). Click a line to open the list.
- The owner, and anyone with reports switched on, also see **This month at a
  glance**: this month's sales, last month's sales, the change against the same
  days of last month, this month's profit, **Stock loss this month** (approved
  write-offs at cost, and the profit after that loss), a **Daily sales** chart, a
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
| **F7** (hold) | In **Price check**: see the cost while held |
| **F8** | **Product list**: every product with its price and shop stock; pick one to add it |
| **Alt+Enter** | **Complete & print** |
| **F9** | **Complete sale** |
| **F10** | Change the quantity of the last item: type it and press **Enter** |
| **Ctrl+P** | **Previous bill**: see the last bill and print it again |
| **Esc** | Clear the cart (asks first) |
| **Alt+H** | **Hold** this bill |
| **Alt+R** | Open **Held bills** |
| **Alt+T** | Open **Return** (owner, and staff with the returns permission) |
| **Alt+C** | Choose the customer |
| **Alt+I** | Go to the **Discount** box |
| **Alt+K** | Go to the **On khata** box (after choosing a customer) |
| **Alt+X** | **Exact** cash |
| **Alt+O** | Open **Other** (JazzCash, Easypaisa, Bank transfer, Card) |
| **Alt+S** | Open **Sales** |
| **Alt+B** | **Back to app** (managers) |

These keys work even while the cursor is in the search box, but not while
another window is open on the screen. After a sale, **Alt+P** prints its
receipt again.

**Your own keys**

Each person can move the till and receipt shortcuts to other keys. Your keys
are saved on your account, so they work on every computer you sign in on, and
they do not change anyone else's keys.

1. Open **Profile** (or press **Change my keys** in the shortcuts window).
2. Under **Keyboard shortcuts**, press **Change** next to the action.
3. Press the new keys. They are saved at once, and the till buttons show them.

You can use an F key (except **F5**, **F11** and **F12**), **Esc**, **Alt**
with a letter or digit, **Alt+Enter**, or **Ctrl** with a letter (except
**Ctrl+A**, **C**, **N**, **T**, **V**, **W**, **X**, **Y** and **Z**). Plain
letters and digits cannot be used, because the barcode scanner types them. If
another shortcut already has the keys, the POS says which one. **F7** (hold to
see the cost) and the page keys below stay as they are. **Default** puts one
shortcut back; **Use the default keys for all** puts every one back. This guide
always shows the default keys.

On the other pages, **Alt+1** to **Alt+8** open a page from the menu:
**1** Dashboard, **2** Point of sale, **3** Sales, **4** Customers, **5**
Reports, **6** Products, **7** Purchase orders, **8** Transfers. You only get the pages you can see in the menu, and these keys do
nothing while you are typing in a box.

### Add items to the cart

**Scan a barcode**

1. Scan the item. It goes straight into the cart. You do not need to click the
   search box or press **F2** first: a scan goes to the search box unless the
   cursor is in another box (like **Cash received**) or a window is open.

A pack barcode adds that pack at its own price. For example, a promo pack
barcode adds the promo pack at the promo price.

A pack on offer shows its saving in the cart, for example "Offer · Rs 470
(Rs 30 off)". The receipt prints "Offer: Rs 30 off" under it and
"You saved Rs ..." after the totals (the offers plus any discount).

**Search by name or SKU**

1. Type part of the name (or the SKU) in the search box.
2. The list shows each match with its stock **in shop** and its price.
3. Click the product.

If you type a pack's exact barcode (for example a promo pack or a Box of 8)
and click the product instead of pressing Enter, that pack goes straight into
the cart, with no size window. Typing a name and clicking opens the window
below.

A red warning sign next to a name means that product has expired stock in the
shop.

**Choose a unit or a custom weight**

When a piece product has one fixed unit (for example, one bag), it goes straight
into the cart. Change the count there if needed. When the product has multiple
units or is sold by weight or volume, a window opens:

- Click a unit button (for example **250 g**, **1 kg**, **Box of 8**). It shows
  its price and how many of it the shop stock makes: with 15 kg of atta in the
  shop, the 5 kg bag shows **Enough for 3** and the 10 kg bag **Enough for 1**.
  **Not enough in shop** means the shop has less than one.
- Or type an amount in **Custom quantity** (for example 1.5 kg). **Price** shows
  what it costs. Press **Add to cart**.
- With the keyboard: **←** and **→** move between the units and **Enter**
  adds the chosen one. **↓** or **Alt+Q** goes to **Custom quantity**, and
  **↑** goes back to the units.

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

### Hold a bill (serve someone else first)

A customer with a big basket is at the till and the next customer only has one
or two items. Put the big bill on hold, serve the quick customer, then bring the
big bill back.

1. Press **Hold (Alt+H)**.
2. Type a name or note if you like (for example "Uncle in a blue shirt") and press
   **Hold bill**. The cart is now empty.
3. Sell to the next customer as usual.
4. Press **Held bills (Alt+R)**. The number next to it shows how many bills are
   waiting. Each bill shows its note, items, total, the time and who held it.
5. Press **Resume** on the bill. Its items come back in the cart; finish the sale
   as usual.

- If the cart has items when you resume, that bill goes on hold in its place, so
  nothing is lost.
- Held bills stay on this till even if the page reloads. They do not keep stock
  aside, and the total uses today's prices.
- Discount, customer and cash are not kept; enter them again after resuming.
- Up to 20 bills can be on hold. Delete one you no longer need with the bin button
  in **Held bills**.

### Price check

Use it when a customer asks "how much is this?". Nothing is added to the cart.

1. Press **Price check (F6)**.
2. Scan the item or type its name.
3. The window shows the rate, the price of each unit (the scanned pack is
   highlighted, also when you type its barcode and click it) and the stock
   **in shop**.
4. To price a loose amount, type it in **Custom quantity**. A scale label fills
   in the weight for you.
5. *Cost (owner, and staff with **Cost at the till**).* Hold down **F7** to
   see a small **Cost** line (per kg, L or piece). Let go and it hides again,
   so the customer does not see it. **not known yet** means the item has no
   cost yet.
6. Press Esc or click outside the window to close it.

### Discount

1. Type the amount in **Discount** (an amount in rupees, not a percent).
2. The **Total** updates.

A cashier can give only up to the limit the owner sets. If you go over it, the
screen tells you the most you can give ("Ask a manager for more"). If the limit
is 0, cashiers cannot give a discount. A manager or the owner can give any
discount up to the subtotal.

### Discount on one item

1. In the cart, click **Discount** on the item's line. Once given, the button shows the amount, such as **-Rs 20**.
2. Type the rupees to take off this line (not a percent) and click **Apply**.
3. The line shows **Discount Rs ..., was Rs ...** and its new amount. The
   receipt shows **Discount: Rs ... off** under the item.

To take it off, open it again and enter 0. The bill **Discount** below stays
separate and can be given as well.

The same **Cashier discount limit** from **Settings** applies to each item: a
cashier can take at most that percent off each line (for example 5% of a
Rs 600 line is Rs 30). Managers and the owner have no limit, but never below
0. If you lower the count after the discount and the discount becomes too big,
the line turns red and **Complete sale** stays off until you change it.
A return refunds what the customer actually paid for the item, after its
discount.

### No discount below the cost

Nobody (cashier, manager or owner) can give a discount that sells below the
average cost:

- An item discount cannot take the item below its cost. The till says
  "This takes the item below its cost. Give less."
- The bill discount cannot take the whole bill below its cost. The till says
  "This takes the bill below its cost. Give less."

The cost itself is never shown in these messages. Staff who cannot see the
cost get the message when they complete the sale, and the item is
highlighted. An item with no cost yet is not limited, and an item already
priced below its cost can still be sold, just without a discount. Bills made
offline are not stopped when they sync, because they are already paid.

*Cost at the till.* The cart and the checkout never show the cost. To check an
item's cost before giving a discount, open **Price check (F6)** and hold down
**F7** (see Price check above).

The total is rounded to the nearest rupee. The difference shows as **Round off**.

### Take cash and complete the sale

1. Press **F4** and type the cash the customer gives in **Cash received**. Or
   press **Exact** or a note button (Rs 500, Rs 1,000, Rs 5,000).
2. Check **Change**. If it says **Short by**, the customer has not given enough.
3. Press **Complete sale (F9)**, or **Complete & print (Alt+Enter)** to also print the
   receipt.

If you leave **Cash received** empty, the till takes it as the exact amount.

### Take JazzCash, Easypaisa, a bank transfer or a card

Cash is the default. When the customer pays another way:

1. Press **Other** (next to the note buttons), or **Alt+O**.
2. Pick **JazzCash**, **Easypaisa**, **Bank transfer** or **Card**.
3. The till shows "Paid by JazzCash: Rs ..." in place of **Cash received** and
   **Change**. Check that the customer has paid this amount.
4. Optional: type the transaction ID in **Reference**.
5. Press **Complete sale (F9)** or **Complete & print (Alt+Enter)**.

A bill is paid by one method only. To go back to cash, press **Cash** (or **F4**,
or **Alt+X** for exact cash). The next sale starts on cash again. The receipt
shows "Paid by: JazzCash (Ref ...)" in place of Cash and Change.

The sale is done at once, with no window to close. A note at the top shows the
invoice number and the change, for example "Sale INV-000003 complete. Change:
Rs 80." Give the customer their change. Press **Print receipt** on the note
(or **Alt+P**) if you need a paper copy. **Complete & print (Alt+Enter)** prints it
straight away. The till is ready for the next customer.

### When the till refuses the sale

The cart is always kept, so you can fix it and press complete again. A sale is
never charged twice.

When shop stock is short, a sale completes without a confirmation. It uses shop
stock first, then warehouse stock; if both are short, the warehouse stock goes
below zero (shop-only products go below zero in the shop). The next stock that
comes in fills the minus first. Ask the manager to restock or transfer items.

| Message | What it means | What to do |
|---|---|---|
| "Prices changed (the new total is ...)" | A manager changed a price after the till loaded. | The cart now shows the new prices. Tell the customer the new total and complete again. |
| "Some items are no longer for sale" | A product was switched off. | Remove the highlighted lines. |
| "Could not reach the server, and khata and other payment methods need it" | There is no internet, and this is a khata, JazzCash, Easypaisa, bank or card sale. (A cash sale is saved on the till instead, see below.) | Take the bill in cash, or complete again when the internet is back. |
| "The discount cannot be more than the subtotal" or the cashier limit message | The discount is too big. | Lower the discount. |

### When the internet is down

The till keeps selling without the internet, for the whole day, in cash only.

- The top bar shows **Offline · prices from ...** with a date and time. The till
  uses the prices it downloaded then, and they are final for that sale. When the
  internet is back, the new prices apply.
- Only cash, from a walk-in customer. Khata and **Other** (JazzCash, Easypaisa,
  bank, card) need the internet. The checkout says "Cash sales only while
  offline."
- Sell as usual. The customer gets a temporary slip: it shows **Slip** with a
  number like `OFF-K7Q2-000001` and "Temporary slip. Your invoice number is
  given when the shop is back online."
- If the internet drops while you complete a cash sale, the till saves it the
  same way. A sale is never recorded twice.
- A refund without a receipt also works, at the same saved prices (**Return
  (Alt+T)**, owner, and staff with the returns permission). The till says
  "Refund saved on this till: give Rs ... back in cash." A return from a receipt
  needs the internet.

**Sending the offline bills**

A button in the top bar, for example **2 to sync**, shows how many bills wait
on this till. They are sent by themselves when the internet is back, but only
while the person who made them is signed in on this till. Then each sale gets
its invoice number.

Press the button to open **Offline bills**:

- Each bill shows its slip number (or **Refund**), time, who made it, amount and
  **Waiting** or **Failed**. A bill of someone else says "Syncs when ... signs
  in."
- **Sync now** sends the bills at once.
- A **Failed** bill shows why. Tell the manager. The person who made it can press
  **Retry** once the problem is fixed.
- Only the manager or the owner can remove a failed bill (the bin button, then
  **Remove bill**). It is then lost for good: its money and stock are missing
  from the records.

**Important**

- Do not sign out while the internet is down: signing in needs the internet.
  Without the internet, the till opens only for the last person who used it
  online on this computer, and only within 24 hours of that.
- Never clear the browser's data (history, cookies and site data) on the till.
  Bills that have not synced yet are deleted with it.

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

Only the owner, and staff with the **Customers and khata** permission, can set a
credit limit or void a khata payment.

### Reprint a receipt

1. Open **Sales** (in the menu, or the **Sales** button on the till).
2. Pick the day with the **From** and **To** dates. Today is shown by default.
3. Click the sale's row.
4. Press **Print receipt**.

### Open a sale by scanning its receipt

Every receipt ends with a barcode of its invoice number (a temporary slip: of
its slip number).

1. Open **Sales**.
2. Click in the box "Scan a receipt or type its invoice or slip number".
3. Scan the receipt barcode, or type the number (for example `12`,
   `INV-000012` or a slip number such as `OFF-K7Q2-000001`) and press Enter.

The sale opens with what was bought, when, by which cashier and how it was
paid. This searches all dates. A slip opens only after its bill has synced. The
**Sales** list shows each sale's **Payment** and can show one payment method
only, and a sale made offline shows its slip number under the invoice. A cashier
sees and opens only their own sales of today, without date filters, unless the
owner switched on **Voids and returns** or **Reports** for them (then they see
every cashier's sales on any day). A manager reprints older receipts.

On the sale page, **Customer saved** shows what the customer saved on offers
and the discount, and **Offline slip** shows the slip number of a sale made
offline.

### Report damaged or expired stock

When something on the shelf is dead (gone bad), damaged or expired, report it
so it can be taken out of stock. The stock does not change until a manager or
the owner approves it.

1. On the **Point of sale** page, press **Damage / expired** at the top (or
   open **Write-offs** in the menu and press **New write-off**).
2. Choose the **Reason** (**Dead / wastage**, **Damage** or **Expired**) and
   **From** (the shop or the warehouse).
3. Scan or search each product and type the quantity.
4. Add a **Note** if you like, for example "Bag torn", and press **Send for
   approval**.

If the supplier takes damaged or expired goods back (or replaces them), do not
write them off. Ask a manager to record a **supplier return** instead (see
[Supplier returns](#supplier-returns-debit-notes)), so the value comes off what
the shop owes the supplier instead of becoming a loss. The form reminds you of
this when the reason is **Damage** or **Expired**.

Open **Write-offs** to see your requests: **Waiting for approval**,
**Approved** or **Rejected** (with the reason). You can **Cancel request**
while it is still waiting. While a request for a product waits, a second one for
the same product and place is refused, so the stock is not taken out twice.

### Count your cash before closing

Everyone who sells at the till counts their own drawer: cashiers, managers and
the owner. Each count closes your **counting period**: everything since your
last approved count. It is not a shift, and every person has their own period.
You can count more than once a day, for example when you hand cash to the
manager at lunch and again at closing.

1. On the **Point of sale** page, press **Cash count** at the top. A panel
   opens on the right and shows how much cash your drawer should hold, for example "Not counted yet today. Your drawer should
   hold Rs 12,450." or, after a count today, "Your drawer should now hold Rs
   3,200." Under it, "Your next count covers everything since" shows when your
   last approved count was ("This is your first count, so it covers all your
   sales so far." before your first count).
2. Press **Count cash**.
3. Count the notes and type how many of each you have: Rs 5,000, 1,000, 500,
   100, 50, 20 and 10. Leave a box empty if you have none.
4. Type the total of all the coins in **Coins (total)**.
5. In **Keep in drawer (float)**, type the cash you leave in the drawer for
   change, for example Rs 2,000. Your next count starts with it. Leave it empty
   to hand over everything. It cannot be more than you counted.
6. Check the bottom of the dialog:
   - **Opening float** is the cash you kept at your last count.
   - **Cash sales**, **Cash refunds** and **Khata received** are the cash that
     came in and went out since then. A void or a refund of your bill comes
     out of your drawer, even when a manager gives it. Khata cash counts for
     whoever took it.
   - **Expected** is the opening float plus cash sales, less cash refunds,
     plus khata received. JazzCash, Easypaisa, bank and card are not in it.
   - **Counted** is the cash you entered.
   - **Difference** says **Matches**, **Over by** or **Short by** (in red).
   - **Hand over** is the counted cash less what you keep. Give this cash to
     the manager.
7. Under **Goes to the accounts after approval**, the dialog shows the cash you
   hand over and the JazzCash, Easypaisa, bank and card money of the period,
   each with its account. Nothing moves until a manager approves the count. If
   a red line says a manager cannot approve the count until an account is
   chosen, tell the owner.
8. Add a **Note** if something explains the difference, then press **Save count**.

Your count is saved as **Waiting for approval**. While it waits, **Count
cash** is greyed out and the panel says "Your last count is waiting for
approval. Count again after it is reviewed." Keep selling: sales made
meanwhile go into your next period.

A manager or the owner then presses **Approve** or **Reject**. Once it is
approved, the panel shows what was sent to the accounts, and your next period
starts with the float you kept. If it is rejected, nothing moves and your
period stays open, so your next count includes everything again.

If the dialog says offline bills are not synced yet, sync them first (see
[When the internet is down](#when-the-internet-is-down)), because the expected
cash leaves them out until then.

---

## 3. Manager

Your owner may have switched off some actions for your account. If a button is
missing or the screen says "The owner has turned this off for your account",
ask the owner. A cashier whose owner switched on some of these actions uses the
same pages, as described here.

### Categories

1. Open **Categories** and press **Add category**.
2. Type the **Name** and the **Department** (its line on the
   [X-Report](#print-the-x-report-end-of-day), Grocery if you leave it) and
   press **Add category**.

The row menu has **Edit** and **Deactivate**. Products in a deactivated
category stay in the system, but the till hides them until you press
**Activate**.

### Products

Open **Products**. The list shows each product's category, price and stock in
the **Warehouse** and the **Shop**. Stock is shown as a plain total, in kg for
loose items and in pcs for counted ones, for example "180 kg" or "83 pcs". A
**Low stock** badge means the stock is at
or below its alert level. Use the filters to see a category, inactive products,
or **Low in warehouse** / **Low in shop**.

**Delete a product.** Row menu → **Delete**. Only a product that was never
stocked, sold, ordered or counted can be deleted, for example one added by
mistake. For any other product the window says so and offers **Deactivate
instead**: the records keep it, but the till and the product list no longer
show it.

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
   - **Low stock alert: warehouse** and **Low stock alert: shop**. At this
     level the product shows as low, and [Auto orders](#auto-orders) drafts its
     reorder.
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
  shop barcode. A barcode cannot start with `INV-` or `OFF-`, because receipt
  and slip numbers start that way.
- **Extra barcodes**: when another pack of the same size has a different
  barcode (for example an old and a new pack), press **Add extra barcode** and
  scan it. Scanning any of them adds this unit at its price. A unit can have up
  to 10 extra barcodes, and it needs a main **Barcode** first. Labels, receipts
  and Shop365 use the main barcode. The **X** next to an extra barcode removes
  it. Every barcode, main or extra, can belong to only one product.
- **Price**: leave it empty to follow the sale price (shown as **Auto**). Type a
  price for a fixed price, such as a promo pack or a bag with a discount.
  **Use auto price** removes a fixed price.
- **Remove unit** deletes the unit.

Example: Daal Mash at Rs 480/kg with units 250 g, 500 g and 1 kg sells at
Rs 120, Rs 240 and Rs 480. If you change the rate, the units follow.

**Product row menu**

Each row has a menu with **Edit**, **Adjust stock**, **Convert stock**,
**Print labels**, **Stock history**, **Product report** (with reports switched
on, see [Stock overview](#stock-overview-and-product-report)), **Packs** (for a
product with units, see below) and **Delete**.

**Packs (for example Surf Excel Regular and Offer)**

Some products come in more than one pack, each with its own company barcode,
for example Surf Excel **Regular** and **Offer**. Make each pack a unit with its
barcode (and its own price for the offer pack). The packs share one stock and
one cost.

1. On a purchase order, scan each pack's barcode (or choose the pack under the
   product name), so each pack gets its own line.
2. In the product's menu press **Packs** and choose the days (this month by
   default).
3. For each pack the window shows **Bought**, **Sold**, **Returned** (put back
   in stock) and **Left (estimate)**: bought - sold + returned in those days.
   **No pack** counts what was bought, sold or returned without a pack, in kg,
   L or pieces.

Below the table is the total stock now. Damage, stock counts and adjustments
show only in that total, which is why **Left** is an estimate.

**Barcodes and labels**

1. Make sure the units have barcodes (scan one or press **Generate**). If you
   save a product without any barcode, the POS gives it one by itself: on its
   **1 kg**, **1 L** or one piece unit, and adds that unit (**1 kg**, **1 L** or
   **1 pc**) when the product has none. A product that already has a barcode
   on any unit is left as it is.
2. In the product's menu press **Print labels**.
3. Choose how many labels for each unit.
4. Press **Print ... labels**.

Labels are 50 mm wide and show the name, unit and barcode. Each extra line is
off by default and printed only when ticked:

- **Show price on labels** adds the price (off by default, because prices
  change often).
- **Show manufacturing date on labels** adds **MFG** and the date. It starts at
  today; pick another date if needed.
- **Show expiry date on labels** adds **EXP** and the date. Pick the date
  first; until then **Print** stays greyed out.

The dates apply to every label printed in that go, so print one batch at a
time.

**Change many prices at once (Price change)**

1. Open **Price change** (under Catalog).
2. Scan each item's barcode, or search its name and pick it. It joins the list.
   A single item's barcode changes the product's own price; a promo pack or box
   barcode changes that pack's price. Picking a product from the search adds
   it with all its units that have their own price at once (for example
   **Atta**, **Atta 1 kg** and **Atta 500 g**). Keep searching to add more
   products; remove a row you do not need.
3. Type the **New price** of each row. The **Change** column shows the
   difference in rupees and percent. For a loose item, the row also shows the
   sizes that follow the new rate, for example "Also changes: 500 g Rs 240 →
   Rs 250".
   If you may see costs (the Reports switch), a new price below the item's
   average cost shows a red line, for example "Below cost Rs 400, a loss of
   Rs 50". This is only a warning: you can still update the price.
4. Press **Update N prices** and confirm. The confirm window also says how many
   prices are below cost. All prices change at once, and the till uses them
   straight away.

The list stays on the page (even after a refresh) until you update it or press
**Clear list**. When you open the page again, each row shows the price the
product has now, even if it changed since you made the list. A product that was
deleted or made inactive shows "No longer for sale": remove it from the list.
If someone else changed one of the prices meanwhile, nothing is saved: that row
turns red with its new current price. Check it and press **Update** again.

If the connection drops while updating, press **Update** again. The same
prices are never applied twice, and prices you changed after the error are
sent as a new update.

### Stock

The shop has two places: the **warehouse** and the **shop**. The till sells
from the shop stock first. When the shop runs short, the till takes the rest
from the warehouse by itself, and if that is short too, sells anyway into minus.
The cashier is not asked. No
other change can take stock below zero: it is refused. A product in minus shows
**Minus stock** on the Products page. The next stock that comes in (purchase
order, transfer or adjustment) fills the minus first, and **Reorder** adds it to
the suggested quantity.

**Cost pending.** Goods sold before their stock arrived have no real cost yet.
Until the stock comes in, Reports, the Dashboard, the stock overview, the
product report and the sale show **Cost pending**, and the profit leaves out
their cost. When the purchase is received (or stock comes in with a cost), the
real cost is added to those sales on the day they were sold, and the warning
goes away.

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

**Wastage**, **Damage** and **Expired** do not change the stock straight away
for a manager: they become a write-off (see **Write-offs** below), and the
button says **Send for approval**. The owner's is approved at once.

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
3. Press **Remove** on a batch to write it off as expired. For a manager it
   goes for approval (**Send for approval**); the owner presses **Remove
   stock** and it leaves at once.

The till warns the cashier when a product has expired stock in the shop.

**Write-offs** (dead, damaged and expired stock)

Anyone can ask to write off stock: cashiers, managers and the owner. The stock
leaves only when it is approved.

| Who | Asks | Approves or rejects |
|---|---|---|
| Cashier | Yes | No |
| Manager (with **Stock** on) | Yes | Yes, but never their own: another manager or the owner approves it |
| Owner | Yes, approved at once | Yes |

1. Open **Write-offs**. The number next to it in the menu shows how many wait
   for you to approve (a manager's own requests are not counted).
2. Choose **Waiting for approval** in **Filter by status** and open a write-off.
3. Check the items, the reason and the note, then:
   - **Approve**: the items leave the stock now, at the average cost of this
     moment. Only the owner can undo it.
   - **Reject**: type the reason. The stock stays as it is and the person who
     asked sees the reason.

**Approved by mistake?** The owner opens the write-off, presses **Reverse** and
types the reason. The items go back into stock and the loss leaves the reports.

If the stock was sold in the meantime and there is no longer enough, approval
is refused and nothing changes; reject it and ask again with the right
quantity. With the **Reports** permission you also see the **Loss at cost** of
each approved write-off, and **Reports → Stock loss** totals them (see
[Reports](#reports)). **No cost** means the product had no cost when it was
approved, so the real loss is higher. Every request, approval, rejection,
cancellation and reversal is in the **Audit log**.

A write-off is a stock loss, not an expense: the money was already spent when
the stock was bought, so nothing is added under **Finance**. It shows in
**Reports** as **Stock loss** and comes off the gross profit there.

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

**Processing** (grinding or mixing, for example chana daal into besan)

Use it when items go to a mill (chakki) and come back as another product, such
as chana daal into besan, or kali mirch, zeera and other spices into garam
masala. Add the product it becomes (for example **Besan**) on Products first.

*Send the items*

1. Open **Processing** and press **New processing**.
2. At the top choose what you make:
   - **One item**: one product made into another, for example chana daal into
     besan. Only one item can be sent, and you type only what goes; what comes
     back is typed when you receive it.
   - **Mix of items**: two or more products mixed into one, for example garam
     masala.
3. Choose **From** (Warehouse by default) and, if you like, the mill's name.
4. In **Make into**, search the product the items become. A product with a
   saved recipe of several items switches to **Mix of items** and fills its
   items by themselves (see *Recipes* below).
5. For a **Mix of items**, type the **Quantity to make** (for example 2.5 kg of
   masala). It is kept with the order: the order's page shows it as **To
   make**, and **Receive** shows it under the received quantity.
6. In **Items to send**, scan or search each item and type its quantity.
7. Press **Send for processing**. The items leave stock now, and the order shows
   **At processing**.

In a **Mix of items**, the items cannot come to more than the quantity to make.
Under the items the window shows, for example, "Items 1.25 kg of the 2.5 kg to
make". This is for products by weight or volume; a product counted in pieces
has no such limit (3 soaps can make 1 gift pack). If they come to more, it
turns red ("The items come to 2.6 kg, more
than the 2.5 kg to make. Lower them.") and the order cannot be sent until you
lower an item. Only items measured like the product made count: for a masala
by the kg, oil by the litre is not added in.

*Recipes (for example garam masala)*

Save once what goes into 1 kg of a product, and next time the items fill in by
themselves.

1. In **New processing**, choose **Mix of items**, the product in **Make into**
   and the **Quantity to make** (for example 2 kg).
2. Add the items and their quantities as usual (for example 600 g dalchini and
   400 g elaichi).
3. With the **Catalog** permission, tick **Save these items as the recipe for
   ...** and press **Send for processing**. The recipe is kept per 1 kg (here
   300 g dalchini and 200 g elaichi).

Next time you choose that product, **Quantity to make** shows 1 kg and the items
fill in. Type 2 kg or 2.5 kg and every item changes to match (2.5 kg needs 750 g
dalchini and 500 g elaichi). Items you added yourself stay as you typed them.
You can still change any item before sending, as long as the items stay within
the quantity to make. To
keep the change for next time, tick **Update the recipe of ...**.

*Receive what came back*

1. On the order press **Receive**.
2. Type the **Received quantity**, or the **Kaat** (weight lost at the mill):
   each fills the other. For 10 kg sent, a kaat of 500 g fills 9.5 kg received,
   and the window shows "500 g (5%) of the 10 kg sent". The kaat box shows only
   when everything sent is measured like the new product (all in kg, for
   example).
3. Choose **To** (where the new stock goes).
4. Type the **Processing charge** (what the mill charged). With the
   **Accounts** permission, choose **Paid from** to take it out of an account
   (the balance may go below zero), or leave **Not paid from an account**.
5. With the **Reports** permission, the window shows the value sent, the
   charge, the total and the new cost per kg, and the margin.
6. With the **Catalog** permission, type the **New sale price** to change the
   price at the till now, or leave it empty. You can also add an expiry date and a note.
7. Press **Receive**.

The new stock's cost is the value of the items sent plus the mill's charge,
spread over what came back. It is mixed into the **Avg cost** and becomes the
**Last cost**, like a purchase. To undo a sending that did not happen, press
**Cancel** on the order: the items go back to where they came from.

*Open an order.* Click a processing number (for example **PRC-000003**) or its
row in the list to open the order's page. It shows the items sent, the product
it was made into, what came back with the kaat, the charge and the costs (with
**Reports**), and has the **Receive** and **Cancel** buttons while it is at
processing.

*Where "Value sent" comes from.* It is the average cost (**Avg cost**) of each
item sent, at the moment it was sent, times the quantity. Example: 10 kg of
chana daal at an average cost of Rs 250/kg is a value sent of Rs 2,500.

### Suppliers

1. Open **Suppliers** and press **New supplier**.
2. Fill in **Name**, **Phone**, **Address** and **Notes**.
3. **Opening balance**: keep **We owe them (unpaid)** if you already owe them
   money, or choose **We paid them in advance (advance)** if you paid them
   ahead before you started using the POS. Then type the **Opening amount**
   (0 if nothing). An opening advance shows as **Advance**, and their next
   deliveries use it up. The opening balance is set only when you add the
   supplier; it cannot be changed later.
4. Under **Bank accounts**, press **Add bank account** for each account you
   pay them to (up to 5): **Bank or wallet** (for example HBL or JazzCash),
   **Account title** and **Account number or IBAN**.
5. Press **Add supplier**.

The list shows each supplier's balance:

- **Unpaid Rs ...**: goods received and not paid for yet. You owe them.
- **Advance Rs ...**: they hold your money, paid ahead or for goods sent back.
  Their next deliveries use it up.
- **Paid up**: nothing either way.

The balance filter above the list shows **All balances**, **Unpaid**,
**Advance** or **Paid up** only.

Click a supplier to see the **Balance**, their bank accounts and four tabs:

- **Statement**: purchases, payments and returns with the running balance.
- **Payments**: every payment with the account it came from, who was paid,
  the reference, the order and the photos. **Record payment** pays them (see
  [Pay a supplier](#pay-a-supplier)). **Void** cancels a payment (a reason is
  needed). It shows only for the owner and for staff with the **Void supplier
  payments** switch.
- **Purchase orders**: this supplier's orders.
- **Returns**: goods sent back (see below).

### Purchase orders

An order goes **Draft**, then **Ordered**, then **Received**. A draft or
ordered order can also be **Cancelled**.

**Create an order**

1. Open **Purchase orders** and press **New purchase order**.
2. Choose the **Supplier** (type part of the name to search) and, if you like, the
   **Expected date (optional)**.
3. Scan or search products and type the quantity and the cost (per kg, per L or
   per piece). Scanning a pack barcode adds a line for that pack (for example
   **Surf Excel · Offer**), and scanning it again adds one more pack. Typing
   the pack's barcode and clicking the product does the same. Under the
   name of a product with packs, choose its pack, or **No pack**. Each product
   and pack can be on the order once.
4. **Taxes (optional)**: if the supplier adds taxes, press **Add tax** for each
   one. Type the **Tax name** (for example GST), choose the **Type** (**Percent
   of the goods**, such as 17.5, or **Fixed amount**, such as Rs 500) and the
   value. The bin button removes a tax. The order shows the **Subtotal**, each
   tax with its amount, the **Total**, and each product's cost **with tax**.
5. **Discount (optional)**: if the supplier gives a discount on the bill,
   choose the **Discount type** (**Percent of the goods**, such as 10, or
   **Fixed amount**, such as Rs 500) and type the value. Leave it empty for no
   discount. The discount comes off the goods first, and the taxes are worked
   out on what is left. The totals show it as, for example, **Discount (10%)
   -Rs 72**, and each line in the table shows its cost **After discount**. A
   fixed discount cannot be more than the goods.
6. Press **Save draft**.
7. When you send the order to the supplier, press **Mark as ordered**. After
   that it cannot be edited (taxes and discount included).

**Cost above the sale price.** If a line's cost (after discount and tax) is
more than the product's sale price, a red **Cost above sale price** box shows
above the totals, for example "Atta 1 kg: cost Rs 310/kg is above the sale
price Rs 300/kg, a loss of Rs 10/kg." It is only a warning: you can still save
or receive. Raise the sale price on **Price change**, or check the cost you
typed. The same warning shows in the Receive window.

**What did we pay last time?** The **Last cost** column shows the last purchase
of each product, for example **Rs 420/kg** with **20-Nov-2026** under it (or
**Not bought before**). Press **History** under it to see every earlier
purchase, newest first: the date, supplier, PO number, the pack (if any), how
much was bought (and any kaat), the cost per kg, L or piece, and the line total
with its tax. The
Receive window has the same column. The costs are the supplier's
bill prices, before tax.

**Receive an order (with kaat)**

1. Open the order and press **Receive**.
2. For each line, check **Received** (0 means it did not arrive), **Cost** and
   **Expiry (optional)**.
3. **Kaat (optional)**: the amount lost before it reaches the shelf (sacking,
   dust, moisture, torn packets). For example, 2 kg short on a 50 kg bag.
4. **Taxes**: the order's taxes are already filled in. Change, add (**Add tax**)
   or remove them so they match the supplier's final bill.
5. **Discount**: the order's discount is already filled in. Change or clear it
   so it matches the supplier's final bill (a discount can also be added here
   for the first time).
6. Type the **Supplier invoice number (optional)**.
7. Type **Paid now** (0 if you paid nothing). The rest is added to what you owe;
   paying more than the bill keeps the extra as an advance.
   When you pay now, choose the **From account** the money came from, and if
   you like type **Paid to**, the **Reference** and add photos of the slip.
8. Press **Receive Rs ...**.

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

**Discount on a delivery.** A percent discount is worked out on what actually
arrived; a fixed discount stays as typed. Each line gets its share of the
discount (split by line value), so its cost per kg, L or piece goes down, and
product costs and margins use the lower cost. Example: goods of Rs 720 with a
10% discount are Rs 648; a 17% GST is then worked out on Rs 648.

**Where the discount shows**

- **Purchase orders** list (and a supplier's orders): a **Discount** column.
- The order page: a **Discount** line, for example **Rs 72 (10%)** or
  **Rs 500**, a **Cost after discount** column and a **Total after discount**
  column (with taxes too, the columns read **Cost incl. tax** and **Total after
  tax and discount**).
- A product's **Purchases** history: "- Rs X discount" under the line total.

**Find an order.** The search box on **Purchase orders** finds an order by its
PO number or by the supplier's name.

**Direct stock-in**

For goods that arrive without an order (for example the daily chicken):

1. On **Purchase orders**, press **Direct stock-in**.
2. Choose the supplier and list what arrived.
3. Add the bill's taxes and discount if any, press **Continue to receive** and
   finish as above (both can still be changed there).

**Reorder**

**Reorder** lists products that will run short. Type the **Days to cover**, tick
the products, choose the supplier for each, and press **Create draft orders**.
Check each draft before you mark it as ordered. For the drafts the POS makes by
itself, see [Auto orders](#auto-orders).

### Auto orders

When a product's stock runs low, the POS drafts a purchase order for it by
itself. You check the draft and send it.

**When is a draft made?**

- When the stock falls to the product's low stock alert, at the place where it
  is bought into: the **warehouse**, or the **shop** for **Shop only** items
  (such as chicken). Any change counts: a sale, a transfer, an adjustment, a
  stock count, a conversion, a supplier return, and offline bills when they sync.
- Low in the shop for a normal product makes no draft. Move stock from the
  warehouse instead (**Transfers**).
- No draft is made when the product is already on a draft or ordered purchase
  order, or is inactive.
- **How much:** the last 30 days' sales (less returns) plus 20% by default
  (changeable on the Auto orders page, see below), rounded up. At 20%, 50 sold
  gives 60 and 100 sold gives 120 (in pcs, g or ml).
- **From whom:** the supplier and cost of the product's last received purchase
  order. A product never received from a supplier, or with no sales in the last
  30 days, gets no draft.
- One draft per supplier: another low product of the same supplier is added to
  that supplier's draft.

Tip: this works only when the product has a **Low stock alert: warehouse** (or
**Low stock alert: shop** for shop only items) above 0. Set it in **Products** →
**Edit** (see [Products](#products)).

**Check and send the drafts**

1. Open **Auto orders** (under Purchasing). The number next to it in the menu is
   how many drafts wait. The Dashboard shows it too, as **Auto orders to check**.
2. Each draft shows the supplier, the PO number and, for each product, **Stock
   now**, **Sold (30 days)**, **Order**, **Unit cost** and **Total**.
3. To change it, press **Edit**. Change quantities, prices, lines or the
   supplier, and save the draft.
4. When you send the order to the supplier, press **Mark as ordered** and
   confirm. The draft leaves **Auto orders** and shows in **Purchase orders** as
   ordered. Receive it as usual when the goods arrive.
5. If you do not want it, press **Cancel**.

Automatic drafts do not show in the **Purchase orders** list until you mark
them as ordered.

**Change how much extra is ordered** (the owner, or staff with **Purchase
orders**)

1. On **Auto orders**, type a whole number from 0 to 200 in **Extra on top of
   sales (%)**, for example 30.
2. Press **Save**. The screen says "New drafts will order the sales plus 30%."

A number outside 0 to 200 shows "Enter a whole number from 0 to 200". The 30
days of sales stay the same. Drafts already made keep their quantities; only
new drafts use the new percent. The change shows in the **Audit log** as a
settings change (**Reorder extra percent**).

**Low stock on no order** lists low products that are on no draft or ordered
order, with a note:

- "Never received from a supplier: order it once from Purchase orders." Make a
  normal purchase order for it the first time.
- "No sales in the last 30 days."
- "Check low stock now drafts ...": for example a product whose draft you
  cancelled, or that was already low before.

Press **Check low stock now** to draft every product on this list that can be
drafted. A cancelled draft is not made again by itself until the stock goes
above the alert and falls again, or you press **Check low stock now**.

**Edit**, **Cancel**, **Mark as ordered** and **Check low stock now** need the
**Purchase orders** permission.

### Supplier returns (debit notes)

1. Open the supplier and the **Returns** tab.
2. Press **Return items**.
3. Choose **Return from** (warehouse or shop) and add the items and quantities.
   An empty cost uses the last cost from this supplier.
4. Add a **Reason (optional)** and press **Record return**.

The stock goes out and the total comes off what you owe. If that is more than
you owe, the rest shows as an **Advance**. Press **Print** on the
return to print the debit note for the supplier.

### Print the X-Report (end of day)

A short slip of the day's totals for the receipt printer (80 mm). Managers and
the owner with reports switched on can print it:

1. Open **Sales**. It shows today by default; for another day choose it in
   **From** and **To**.
2. Press **Print X-Report**.

The slip shows, for all cashiers together:

- **Sale detail** and **Refund detail** by department (for example Grocery,
  Shop 365 Bakery, Shop 365 Meat) with gross value, discount and net value. A
  category's department is set in **Categories**. The net total here is before
  rounding, so it can differ by a few rupees from the summary.
- **Summary**: gross sale, item and bill discounts, rounding, net sale, refunds
  and returns without a receipt.
- What was paid in cash, by card, bank, JazzCash and Easypaisa (after refunds),
  the credit (khata) sale and the **Net sale**.
- **Received from credit customers**: khata payments.
- **Cash in drawer**: the cash that should have come in: cash sales + khata
  payments, less cash given back. The cash you opened the drawer with is not
  counted.
- The value and number of canceled (void) items, and the number of receipts.

For every bill one by one, print the day report below.

### Print the day report (end of day)

Managers and the owner with reports switched on can print the whole day on the
receipt printer (80 mm):

1. Open **Sales**. It shows today by default; for another day choose it in
   **From** and **To**.
2. Press **Print day report**.

The slip shows:

- **Sales**: bills, gross sales, discounts, net sales, refunds, the total
  **after refunds** and the average bill.
- **Payments**: cash, JazzCash, Easypaisa, bank transfer and card, less
  refunds (khata is left out).
- **Sales by cashier**: each cashier's bills and sales.
- **All bills**: every bill of the day, oldest first, with its time, cashier,
  payment and amount. A voided bill says **VOID** and is not counted in the
  totals; a return without a receipt says **RETURN**.
- **Void items**: every item taken off a bill before payment, oldest first,
  with its value, time, cashier, quantity, how it was taken off and whether the
  bill was still sold (**sold as INV-...**) or not; then the **Total void** and
  each cashier's share.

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

The money of a void or a refund comes out of the cash count of the cashier who
made the bill, whoever gives it back. A return without a receipt (below) comes
out of the count of whoever takes it.

**Return at the till (with or without the receipt)**

The owner, and staff with the returns permission, see **Return (Alt+T)** on
the till.

1. Press **Return (Alt+T)**.
2. With the receipt: scan the barcode at the bottom of the receipt (or type
   `INV-000012`, or the number of a synced slip such as `OFF-K7Q2-000001`, and
   press Enter). That sale's **Return items** window opens. Carry on as in
   **Return some items** above.
3. Without the receipt: scan each item, or type its name and pick it. A single
   fixed pack goes straight into returned items; multiple packs or a loose item
   open the picker. Typing a pack's barcode and clicking it adds that pack. The
   window shows **Refund in cash**.
4. Type a **Reason (optional)** and press **Refund Rs ...**. Give the customer
   that cash.

Without a receipt the refund is today's price (offline: the till's saved
price, see [When the internet is down](#when-the-internet-is-down)), in cash,
and the items go back on the shop stock at once. The return is saved as a
refund bill (for example `RFD-000001`). Find it in **Sales** with the **Returns
(no receipt)** filter. Reports count it as a refund, not a sale. A receipt can
never be mistaken for a product: receipt and slip numbers start with `INV-` or
`OFF-` and no product barcode can. If a receipt is scanned on the sale screen,
the till says it is a receipt.

### Reports

Open **Reports** and choose the days with **From** and **To** (this month by
default). Sales numbers
cover completed sales in those days. Stock and supplier numbers are for right
now.

| Report | What it tells you |
|---|---|
| Top cards | **Net sales**, number of **Sales**, **Average basket** (average bill), **Discounts** (bill discounts given), **Refunds** and **Gross profit**. |
| **Sales by day** | A chart and a table with every day of the chosen days (up to 366), also days without sales: bills, net sales, refunds, revenue (net sales less refunds) and gross profit. |
| **Sales by month** | The same for each month of the last 12 months, or of a year you choose. |
| **Sales by hour** | The busiest hours of the day in the chosen days. |
| **Sales by cashier** | Bills and net sales for each cashier. |
| **Payments** | For each payment method (Cash, JazzCash, Easypaisa, Bank transfer, Card): bills, amount received, refunds given back that way and the net. Khata parts are left out. |
| **Profit** (**By category**, **By product**) | What you earned: revenue (after discounts and returns) minus cost. **Margin** is profit as a percent of revenue. |
| **Top products** | Best sellers by sales amount, or **By quantity** (kg, litres and pieces counted alike). |
| **Kaat** | Stock lost on delivery but billed by suppliers, by product and by supplier, at cost. |
| **Stock loss** | Dead, damaged and expired stock taken out on write-offs approved in the chosen days, at the average cost on approval: by reason, by product and by the person who asked. The **Profit** section shows **Gross profit − stock loss = profit after losses**. |
| **Dead stock** | Products in stock that did not sell at all in the last **Days** you choose, and the money stuck in them. |
| **Product margins** | For each product and fixed-price unit: last cost, average cost, sale price and margin. Flags: **No cost**, **Loss** (sold below cost) and **Low margin** (under 5%). Tick **Show only problems** to see only flagged rows. |
| **Stock value** | Value of the stock in the warehouse and the shop at average cost, and how many items are low. |
| **Supplier payables** | How much you owe suppliers in total, and the largest balances. |

**Export and print**

- Each table has a **CSV** button. It downloads the table to open in Excel.
- **Print / Save as PDF** prints all the tables, or saves them as a PDF.

### Cash counts

Open **Cash counts** (managers and the owner; a cashier only with reports
switched on, to look) to see what each cashier counted in their drawer. Each
count closes that cashier's period: everything since their last approved
count. It shows today's counts by default; pick other days with **From** and
**To**. The columns are:

- **Period**: from the cashier's last approved count (or **First count**) to
  this count.
- **Cashier**.
- **Expected**, with the opening float, cash sales, cash refunds and khata
  received under it.
- **Counted**, with the notes and coins.
- **Short/Over**: **Short by** (in red), **Over by** or **Matches**.
- **Kept in drawer**: the float the cashier kept for change.
- **Handed over**: the counted cash less the float.
- **Note**, **Status** and **Sent to accounts**.

The **Waiting for approval** filter shows the waiting counts of any day, so
you can approve yesterday's close in the morning.

**Approve or reject a count** (managers and the owner)

A manager's own count shows **Your own count** instead of the buttons: another
manager or the owner reviews it. The owner can approve their own count.

1. Check the count: **Expected**, **Counted**, **Short/Over**, **Kept in
   drawer**, **Handed over** and the cashier's note. Ask about any **Short
   by**, and take the handed-over cash from the cashier.
2. Press **Approve**. The window says what approving sends, for example
   "Approving sends Rs 9,000 cash handed over and Rs 300 JazzCash from
   Ayesha's count to the accounts set in Settings." Press **Approve** in the
   window.
3. Or press **Reject** if the count is wrong (you can type a reason) and press
   **Reject count**.

When you approve, the period's money goes to the accounts chosen in
**Settings → Sales money**:

- the **handed-over** cash (not the expected cash) to the account for Cash;
- the cashier's JazzCash, Easypaisa, Bank transfer and Card money of the
  period (sales less refunds) to the accounts for them.

In each account's history this shows as **Sales takings**, linked to the
count. The float the cashier kept is not sent and is not counted as sales: it
starts the cashier's next period. A shortage or an excess stays on the count;
the account gets only the cash actually handed over. Each approval sends only
its own period's money and never changes what earlier approvals sent.

When you reject, nothing moves and the cashier's period stays open. Their next
count includes everything again, also the sales of the rejected count.

If two managers approve the same count at the same moment, only one approval
counts; the other sees "This cash count is already reviewed". Approvals and
rejections show in the audit log as **Cash count approved** and **Cash count
rejected**.

Managers and the owner who sell at the till count their own drawer the same way,
so their sales reach the accounts through their approved counts too.

**A count that cannot be approved**

A count cannot be approved while the account for Cash, or for any other kind
of payment in that count, is not chosen in **Settings → Sales money** or is
closed. The **Approve** window then shows a red warning, for example **Choose
a finance account for Cash and Card**, "A count with this money cannot be
approved until one is chosen in Settings under Sales money.", and its
**Approve** button is greyed out. The owner gets an **Open Settings** link; a
manager sees "Ask the owner to choose one." While Cash has no account, the
same warning shows under the page title. Once the owner chooses the account,
approve the count as usual.

### Void items

The till keeps a record of every item taken off a bill before payment. Open
**Void items** (under **Cash counts** in the menu) to see them. It shows today
first; choose other days or one cashier with the filters.

An item counts as a void when the cashier:

- presses the bin next to it in the cart (**Item removed**),
- lowers its count with **-** or by typing a smaller number (**Quantity
  lowered**, only the part taken off),
- clears the whole cart (**Bill cleared**), or
- deletes a held bill (**Held bill deleted**).

Holding a bill, completing a sale and returns are not voids.

Each row shows the time, the cashier, the item, how much, what it was worth at
the till price, and how it was voided. The **Bill** column says whether that
bill was still sold: **Still sold as INV-000042** (red, with a link to the
sale) or **Not sold**. The boxes above the list show each cashier's total on
the chosen days.

What to look for:

- **Still sold** voids. A cashier who scans an item, takes the money for it,
  then removes it before completing the sale leaves exactly this.
- A cashier with many more voids, or a much bigger value, than the others.
- The same item voided again and again.

A void is not wrong by itself: customers change their mind and items get
scanned twice. Ask about a pattern, not a single void.

A till that is offline keeps its voids and sends them once the internet is
back, so they can show up late.

### Stock overview and product report

Open **Stock overview** (needs reports switched on). It shows what your stock
is worth and how each product sells.

- The cards show the **Warehouse value**, **Shop value** and **Total stock
  value** (at average cost), the **Retail value** (at the sale price per kg, L
  or piece; offer and pack prices are not used) and the **Expected profit** with
  its margin, **Discounts given** and **Stock loss** (approved write-offs, at
  cost) in the chosen days. They cover every product. Minus stock counts as 0 in the values.
- The table lists each product with its stock in the warehouse, the shop and in
  total, **Avg cost**, **Last cost**, **Sale price**, **Stock value**, **Retail
  value**, **Expected profit**, **Expected margin %** (of the stock), and
  **Sold**, **Revenue**, **Discount**, **Profit earned** and **Sold margin %**
  (of what was sold), and **Written off**, **Loss** and **Profit after loss**
  in the chosen days (this month by default).
  **Discount** is the item discounts on the product plus its share of bill
  discounts (a bill discount is split over the items by their amount); revenue
  is already after it. Voided bills are not counted. The last row has
  the totals of the listed products. Stock and **Sold** show one total in the
  product's own measure, for example **2.75 kg** or **80 pcs** (not split into
  bags or packs).
- A product with stock but no cost yet (never received on a purchase) shows
  **No cost** and **-** as its expected profit. It is left out of the expected
  profit and margin, in the cards and the totals, so it does not look like pure
  profit; a note above the table says how many there are. Receive a purchase
  or set the cost to count it.
- **Written off** is the quantity taken out on
  write-offs (dead, damaged or expired; see **Write-offs** under
  [Stock](#stock)) approved in the chosen
  days; waiting, rejected or reversed requests are not counted. With a location
  chosen, only that location is counted. **Loss** is that
  quantity at the average cost on the day of approval, and **Profit after
  loss** = profit earned - loss (red when it is below zero), so you see which
  product sells but still loses money to wastage or expiry.
- Search, or choose a category, a location or a kind of stock: **In stock**,
  **Low stock** (at or below the low stock level), **Out of stock** (zero or
  minus), **Minus stock**, **In stock, not sold** (nothing sold in the chosen
  days), **No cost** or **Price below cost**. With a location chosen, the stock
  filter looks at that location only.
- Sort **By stock value**, **By retail value**, **By expected profit**, **By
  margin** (highest or lowest first), **By revenue**, **By profit earned**, **By
  stock loss** or **By name**, and press **CSV** to download the list.
- Press **How it is calculated** to see how every card and column is worked
  out, with an example.

**How the numbers are worked out** (example: Atta, 100 kg in stock, average
cost Rs 120/kg, sale price Rs 150/kg, 40 kg sold this month):

- **Avg cost**: the weighted average of every purchase (with kaat, tax and
  discount), for example 50 kg at Rs 110 plus 50 kg at Rs 130 is Rs 120/kg.
- **Stock value** = stock × avg cost = 100 × 120 = Rs 12,000.
- **Retail value** = stock × sale price = 100 × 150 = Rs 15,000.
- **Expected profit** = retail value - stock value = Rs 3,000, and its
  **Expected margin %** = 3,000 ÷ 15,000 = 20%. Margin is always profit as a
  percent of the sale price, not of the cost: here the profit on cost (markup)
  would be 3,000 ÷ 12,000 = 25%.
- **Revenue** = what the sales brought in after discounts and refunds, for
  example 40 × 150 = Rs 6,000.
- **Profit earned** = revenue - the cost of what was sold. The cost of each
  sale is fixed at the moment it is sold (the avg cost then), for example
  40 × 120 = Rs 4,800, so the profit is Rs 1,200 (a **Sold margin %** of
  1,200 ÷ 6,000 = 20%).
- **Loss**: if 2 kg went bad and was approved as a write-off when the avg cost
  was Rs 120/kg, the loss is 2 × 120 = Rs 240, and **Profit after loss** is
  1,200 - 240 = Rs 960.

Click a product name (or **Product report** in the Products row menu) to open
its report:

- its stock, costs, sale price and values now,
- **Sales and purchases** in the chosen days: **Sold**, **Revenue**, **Cost of
  goods sold**, **Profit**, **Refunds** and **Bought**,
- **By month**: a chart and a table of the last 12 months,
- the tabs **Stock history**, **Purchases**, **Sales** and **Price changes**.

### Money accounts

**Finance → Accounts** lists every place the shop keeps money: the cash in the
shop, each bank account and each JazzCash or Easypaisa wallet, with the money
in each (**Balance**). Adding and changing accounts needs the **Accounts and
expenses** permission.

**Add an account**

1. Open **Accounts** and press **Add account**.
2. Type a **Name**, for example "Cash in shop" or "Meezan Bank".
3. Choose the **Type**: **Cash**, **Bank** or **Wallet**.
4. For a bank, type the **Bank name**, **Account title** and **Account number
   or IBAN**. For a wallet, type the **Wallet (JazzCash, Easypaisa)**,
   **Account title** and **Mobile number**.
5. Type the **Opening balance**: the money in this account right now (0 if
   none).
6. Press **Add account**.

The type and the opening balance cannot be changed later. **Edit** changes the
name and bank details. Untick **Active** for an account you stop using: it takes
no new money, but its history stays.

**Money in**

All till sales reach the accounts when their cash counts are approved (see
[Cash counts](#cash-counts)). Use **Money in** for other money, such as the
owner's own money.

1. Press **Money in** on the account's row (or on its page).
2. Type the **Amount** and **Where it came from**, for example "Owner's
   money".
3. Leave **Date and time** empty for now, or pick when it happened.
4. Add a photo of the deposit slip if there is one (**Add photo**).
5. Press **Add money**.

**Move money**

When money goes from one account to another, for example cash deposited in the
bank:

1. Press **Move money**.
2. Choose **From** and **To**, type the **Amount** and, if you like, a **Note**
   such as "Deposited at the branch".
3. Press **Move money**.

The money leaves one account and arrives in the other at the same moment.

**See an account's history**

Click an account. Its page shows the details and a list of every change on the
chosen days (today by default; change **From** and **To**):
**Balance before these dates**, then each entry with the **Date**, **Type**
(Opening balance, Money in, Moved in, Moved out, Supplier payment, Expense,
Sales takings, Reversal), **Reference**, **Details**, **In**, **Out**, the **Balance** after
it and any photos, and the **Balance at the end**. Click a payment's reference
to open the supplier, or an expense's to open the expense. Click a photo to see
it large.

A balance can go below zero, for example when you paid suppliers in cash
before the cashiers' counts were approved. Approving the waiting counts puts
it right.

The owner can **Void** a money in or a move from the account's page (a reason
is needed). The money goes back, and the list shows a **Reversal** entry.

### Pay a supplier

1. Open **Suppliers**, click the supplier and open the **Payments** tab.
2. Press **Record payment**.
3. Type the **Amount**.
4. Choose the **From account**: the cash, bank or wallet the money left.
5. **Paid to (optional)**: their bank account, or the person who took the cash
   (for example "Handed to Rashid"). The supplier's saved bank accounts show as
   buttons under it; press one to fill it in.
6. **Reference (optional)**: the transaction ID or cheque number.
7. Check the **Date and time** (now by default).
8. **For purchase order (optional)**: the order this money is for.
9. Type a **Note (optional)**.
10. Under **Photos (receipt, bank slip)**, press **Add photo** and take or
    choose a photo of the slip (up to 5 photos). Wait until it shows. The
    cross on a photo removes it.
11. Press **Record payment**.

The amount leaves the chosen account and comes off what you owe the supplier.
The dialog shows what is unpaid now. You may pay more than that, for example to
pay ahead for the next delivery: the **Amount** box then says how much is kept
as an advance, and the supplier shows **Advance Rs ...**. Their next delivery
uses the advance up first.

**Void** a payment on the **Payments** tab if it was wrong (a reason is
needed). The owner can always do it. A manager or cashier can do it only when
the owner has turned on their **Void supplier payments** switch, which is off
at the start (also for managers who were already there). Without it there is
no **Void** button. The supplier is owed that amount again and the money goes
back into the account it came from.

**Every payment in one list:** **Finance → Supplier payments** shows the
payments to all suppliers, newest first, this month by default. Choose a
supplier, an account or the days to narrow it. Each row shows the date and
time, supplier, amount, **From** account, **Paid to**, **Reference**,
**Purchase order** and photos.

### Expenses

An expense is money paid out for the shop, or products taken from stock for
the shop's own use, or both. For example the electricity bill, a rickshaw, or
tea and biscuits from the shelf for the office. It needs the **Accounts and
expenses** permission.

1. Open **Finance → Expenses** and press **Add expense**.
2. Choose the **Category** (the list is in **Settings**).
3. Type **Paid to**: a person or a place, like Office.
4. Type the **Amount** and choose the **From account**. Leave the amount empty
   if only products went.
5. Leave **Date and time** empty for now, or pick when it was paid.
6. If you like, type a **Reference** (the bill number) and a **Note**.
7. **Items from stock (optional)**: choose **Take items from** (**Shop** or
   **Warehouse**), then scan or search each product and type how much.
8. Add a photo of the bill under **Photos (receipt, bank slip)**.
9. Press **Add expense**.

The money leaves the account and the products leave the stock. Products are
counted at their average cost. **Expenses** lists them with **Paid out** at the
top (and the products' cost, if you see costs). Filter by category, account,
status and days, or search by number or paid to. Click an expense to see it,
with its items and photos.

The owner can open an expense and press **Void expense** (a reason is needed):
the products go back to stock and the money back to the account.

### Finance overview

**Finance → Overview** shows the shop's money at a glance:

- **In accounts**: the money in all active accounts now.
- **Unpaid to suppliers**: goods received and not paid for yet.
  **Advance with suppliers**: money paid ahead, or goods sent back, that their
  next deliveries use up. Both are as of now.
- **Paid to suppliers** and **Expenses**: what was paid on the chosen days
  (this month by default; change **From** and **To**). The expense card counts
  money only, not products from stock.
- Under the cards: each account's balance, expenses by category (click one to
  see those expenses), the suppliers with the most unpaid and the suppliers
  holding an advance.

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
- **Permissions** (managers and cashiers, see below)
- **Sign out everywhere**
- **Deactivate** / **Activate**: a deactivated person cannot sign in. Staff are
  never deleted, so old sales keep their name.

Changing a role or a password, or deactivating an account, signs that person
out. You cannot change your own role or deactivate yourself.

### Staff permissions

1. On **Staff**, open the manager's or cashier's menu and press **Permissions**.
2. For a manager, turn off what they should not do. **Void supplier payments**
   and **Cost at the till** are the exception: they stay off until you turn them on. For a cashier, turn on
   what they may do besides selling.
3. Press **Save**.

| Switch | Allows |
|---|---|
| **Catalog** | Add and edit products and categories. |
| **Stock** | Adjust stock and remove expired batches. Also stock counts, conversions and processing. |
| **Transfers** | Move stock between the warehouse and the shop. |
| **Suppliers** | Add and edit suppliers. |
| **Supplier payments** | Record payments to suppliers. |
| **Void supplier payments** | Cancel a payment made to a supplier. Off until the owner turns it on. |
| **Purchase orders** | Create, edit, order and cancel purchase orders, also on **Auto orders**. Also supplier returns. |
| **Receive stock** | Receive purchase orders into stock. |
| **Voids and returns** | Void sales and take returns. |
| **Sell** | Use the till. |
| **Cost at the till** | See an item's cost in **Price check** while holding **F7**. Off until the owner turns it on, also when **Reports** is on. |
| **Customers and khata** | Edit customers and credit limits, void khata payments. |
| **Reports** | See shop-wide sales, profit, stock value and supplier balances, and the shop's cost prices: average and last cost, margins, the value of counts and conversions. Without it these values are hidden. Supplier bill prices (orders, receiving, returns) stay visible. |
| **Accounts and expenses** | Add and edit money accounts, record money in, move money between accounts and add expenses. Voiding them stays with the owner. |

There are 14 switches. Every switch except **Void supplier payments** and **Cost
at the till** is on for a new manager; those two are off for every manager, also
the ones who were already there, until you turn them on. A new cashier has only **Sell** on. A
change works on the person's next click, without signing in again. Changing
someone's role sets the switches back to that role's start. The owner always
has everything and has no **Permissions** item.

For a cashier, a switch turned on also opens the pages it needs:

| Switch | What the cashier also gets |
|---|---|
| **Catalog** | **Products**, **Price change** and **Categories** (also inactive categories). |
| **Stock** | **Products**, **Stock movements**, **Expiry**, **Stock counts**, **Conversions** and **Processing**. |
| **Transfers** | **Transfers**. |
| **Purchase orders** | **Purchase orders** (new and edit too) and **Auto orders**. |
| **Receive stock** | **Purchase orders**, to receive them. |
| **Suppliers** | **Suppliers**. |
| **Supplier payments** | **Suppliers** and **Finance → Supplier payments**. |
| **Void supplier payments** | The **Void** button on a supplier's **Payments** tab. The cashier also needs **Suppliers** or **Supplier payments** to open the supplier. |
| **Voids and returns** | **Void sale** and **Return items** on a sale, and **Return** at the till. |
| **Customers and khata** | Edit customers and credit limits, void khata payments. |
| **Reports** | **Reports**, **Cash counts** (to look, not to approve), **Stock overview**, **Reorder**, the Dashboard's sales of any days with **This month at a glance**, and cost prices. |
| **Accounts and expenses** | **Finance**: **Overview**, **Accounts**, **Supplier payments** and **Expenses**. Supplier names show as plain text unless **Suppliers** or **Supplier payments** is on too. |

With **Voids and returns** or **Reports** on, the cashier's **Sales** page shows
every cashier's sales on any day, with the dates, so they can find any sale to
refund. Without them it shows only their own sales of today.

Some things do not follow the switches:

- **Staff**, **Settings** and **Audit log** are for the owner only.
- Only the owner voids money in, a move between accounts or an expense.
- Everyone who sells counts their own drawer (**Cash count** on the till).
  Only managers and the owner approve or reject the counts, and a manager
  never their own: another manager or the owner does.
- Only managers and the owner see **Needs attention** on the Dashboard, have
  **Back to app** on the till, and remove failed offline bills.
- The **Cashier discount limit** in **Settings** applies to every cashier,
  whatever their switches.

### Settings

Open **Settings**, change what you need and press **Save settings**.

- **Shop name**, **Phone**, **Address**: printed on receipts.
- **Currency label**: shown with every amount, for example Rs.
- **Time zone**: for example Asia/Karachi. Decides when each day starts in
  reports.
- **Receipt footer**: printed at the bottom of every receipt.
- **Terms and conditions**: printed as a numbered list on every receipt, one
  per line (for example your exchange rules). Leave it empty to print none.
- **Cashier discount limit (%)**: the biggest bill discount a cashier can give.
  0 means cashiers cannot give a discount.
- **Scale barcodes**: tick **Sell weighed items from scale labels** if you use
  a label scale. Then set:
  - **Scale prefix**: 21 to 29 (27 by default). It must match the scale.
  - **Scale code digits**: 4, 5 or 6 (5 by default). The weight in grams takes
    the rest.

  Then give each weighed product a **Scale code** in its product form, and set
  the same number on the scale.
- **Expense categories**: the list offered when adding an expense (Office,
  Staff, Rent, Electricity and bills, Transport and Other at the start). Press
  **Add category** to add one, or the bin button to remove one; keep at least
  one, at most 30, each different. Renaming or removing a category does not
  change expenses already saved.
- **Sales money**: for each payment method (**Cash**, **JazzCash**,
  **Easypaisa**, **Bank transfer**, **Card**), the account its sales go to
  when a manager approves a cash count, or **No account**. A count with money
  of a method that has no account cannot be approved, so choose an account for
  every method your shop takes. Only active accounts can be chosen. If a chosen
  account is closed later, the box says "This account is closed, so a cash
  count with this money cannot be approved." `pnpm seed` chooses "Cash in
  shop" for Cash.

### Audit log

**Audit log** shows every important change: who made it, what changed and
when. For example price changes, stock adjustments, transfers, counts,
conversions, received orders, supplier payments and returns, voids, sale
returns, money accounts, money in, money moved, expenses, staff changes and
settings changes. **Offline sale at an older price**
lists the items of a synced offline sale that were sold at another price than
the price at the time it synced.

Filter by staff, item type or action, or search by an item name or number.

### Backups

The shop's data must be backed up every day, with a copy away from the shop PC.
Your developer sets this up. The photos of slips and bills are kept in a folder
on the shop's server, and each backup copies them too. See [BACKUP.md](BACKUP.md) for how backups and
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
3. Open **Auto orders**, check the drafts and press **Mark as ordered** for the
   ones you send to the supplier (see [Auto orders](#auto-orders)).
4. Receive deliveries (**Purchase orders**, **Receive**, or
   **Direct stock-in**). Record kaat.
5. Record every payment to a supplier with the account it came from and a
   photo of the slip, and every bill or small cash spend as an expense.

**Closing (cashier)**

1. If the top bar shows a **to sync** button (for example **2 to sync**), press
   it and **Sync now** once the internet is back. Tell the manager about a
   **Failed** bill (see [When the internet is down](#when-the-internet-is-down)).
2. Count your cash (see [Count your cash before closing](#count-your-cash-before-closing)).
3. Sign out.

**Closing (manager or owner)**

1. Check every cashier's count on **Cash counts**, and ask about any **Short by**.
   Take the handed-over cash, then **Approve** each right count, or **Reject**
   it and ask the cashier to count again (see [Cash counts](#cash-counts)).
2. Look at today's **Void items**, especially any **Still sold** voids (see
   [Void items](#void-items)).
3. If you sold at the till, count your own cash too (see
   [Count your cash before closing](#count-your-cash-before-closing)); another
   manager or the owner approves a manager's count. Record any cash taken to
   the bank with **Move money** (see [Money accounts](#money-accounts)).
4. Check that today's backup was made (see [BACKUP.md](BACKUP.md)).

### Every week

1. Count a few categories (**Stock counts**). Rotate them so every category is
   counted each month.
2. Open **Expiry** and remove expired stock. Look at **Expiring soon**.
   Approve or reject the requests waiting in **Write-offs**.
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
3. Open **Finance → Overview** for the whole month: what was paid to suppliers,
   the expenses by category and the money in each account. Compare each bank
   and wallet balance with its statement.
4. Check **Customers** with **Owes money** ticked and follow up on khata.
5. Owner: review staff on **Staff**. Deactivate anyone who left. Review each
   manager's and cashier's **Permissions**.

---

## 6. Troubleshooting

### The scanner adds nothing

1. If another window is open, close it first. If the cursor is in another box
   (like **Cash received**), press **F2** to put it in the search box, then
   scan again.
2. If the screen says "No product found for ...", that barcode is not on any
   product unit. A manager can add it in **Products**, **Edit**, under the
   unit's **Barcode**.
3. If the product was just added or changed, wait two minutes or reload the
   page.
4. If the product is inactive, or its category is inactive, the till hides it.
5. Test the scanner in a text editor. It must type the code and then press
   Enter. If it does not press Enter, set the scanner's "Enter suffix" (see the
   scanner's manual). Until then, click the product in the list: a pack's
   barcode still adds that pack.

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

The owner has switched off this action for you on **Staff**, **Permissions**
(for a cashier: has not switched it on). The button disappears after this
message. Ask the owner if you need it.

### An account balance is below zero, or does not match the bank

Sales reach the accounts only when a cash count is approved, so paying
suppliers or expenses in cash can take **Cash in shop** below zero until then.
Open **Cash counts**, choose **Waiting for approval** and approve the waiting
counts. The float a cashier keeps in the drawer is in no account until a
later count hands it over. Then open the account and compare its list with the
bank or wallet statement on the same days. Add what is missing with **Money in** or
**Move money**. A wrong money in or move is voided by the owner, a wrong
supplier payment on the supplier's **Payments** tab (by the owner, or staff
with **Void supplier payments**), a wrong expense by the owner on the expense.

### A cash count cannot be approved, or Count cash is greyed out

- **Approve** is greyed out with a red **Choose a finance account for ...**:
  that kind of payment has no account in **Settings → Sales money**, or its
  account is closed. The owner chooses an active account there, then the count
  can be approved (see [Cash counts](#cash-counts)).
- The window says "Another count of this cashier closed this period first.
  Reject this count.": reject it. The cashier's next count covers the rest.
- A cashier's **Count cash** is greyed out: their last count is still waiting.
  Approve or reject it, then they can count again.

### A photo does not upload

Use a normal photo that the browser can open (JPEG, PNG or WebP are safe) and
check the internet. A record takes up to 5 photos. Wait until the photo shows before you press the save
button. If the screen says "A photo is missing or already used. Please add it
again.", remove the photo and add it again.

### "Route not found" after an update

The browser has the new version but the server is still running the old one.
Restart the POS server (or restart the shop PC if the server starts by itself),
then reload the page.

### You are signed out by yourself after a refresh or a few minutes

This was fixed. The POS now keeps you signed in when the server is busy, slow
or briefly unreachable, and signs you out only when the session is really
over (for example the password was changed, or you were signed out
everywhere). If it still happens, ask whoever runs the server to check that
`RATE_LIMIT_API_MAX` in the server's settings file is 3000 (a low value such as
300 blocks a busy shop), then restart the POS server.

### Forgotten password

Ask the owner. The owner opens **Staff**, opens your row's menu, presses
**Set password** and types a new password. Then sign in with it and change it on
**My profile**.

(The sign-in page also has **Forgot password?**, which emails a reset link. It
works only if the shop's email sending is set up.)

### "Your account has been deactivated" or you cannot sign in

The owner may have deactivated your account, or the password was changed. Ask
the owner.
