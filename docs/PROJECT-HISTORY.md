# Project history and handoff

What was built on top of the MERN starter kit to turn it into a grocery POS, the
decisions behind it, how the main flows work, and where the work stands. Read
this first when continuing on another computer. Feature details live in
[POS.md](POS.md), accounts and permissions in [AUTH.md](AUTH.md), code layers in
[ARCHITECTURE.md](ARCHITECTURE.md).
The guide for shop staff (cashier, manager, owner) is [USER-GUIDE.md](USER-GUIDE.md).
The PDF user manual and how to rebuild it are in [manual/](manual/) (`build-pdf.mjs`, `take-screenshots.mjs`).

## Owner decisions (do not re-ask)

- Roles: `super_admin` (owner), `manager`, `cashier`. No public sign-up, no
  Google sign-in. The super_admin can do everything the manager can, plus staff
  and settings. The manager cannot touch staff or settings.
- Per-person permission switches (Staff → Permissions) for managers (all on by
  default) and cashiers (only Sell on by default).
- One warehouse and one shop. No sales tax.
- Payment: cash by default; **Other** at the till takes JazzCash, Easypaisa,
  Bank transfer or Card. One method per bill (plus customer khata), no split
  cash and card. Refunds go back by the sale's method.
  Purchase taxes (GST and the like, percent or fixed) are typed in per bill on
  the purchase order form and on Receive (by whoever creates or receives it);
  there is no tax list in Settings. They raise the landed cost.
- A sale is blocked when shop stock is short. Stock never goes negative.
- Cashier discount is capped by a setting.
- No shifts (removed 2026-12-06): the till sells, voids, returns and takes khata
  payments without opening or closing a shift. No opening cash, counted cash or
  Z report. Shift data left in an old database is ignored.
- Meat and other fresh items are `shopOnly` (never in the warehouse).
- Products have units (250 g, 1 kg, Box of 8, promo pack), each optionally with
  its own barcode and fixed price. All units share one stock.
- In-store EAN-13 barcodes (prefix 20) and label printing. Scale labels use
  prefix 21-29 (default 27).
- Optional expiry dates, consumed first-expiry-first-out.
- Kaat (receiving shortage): stock gets the net quantity, the supplier is billed
  for the full quantity, the unit cost rises.
- Runs locally on a shop PC for now. Docker, offline till and email/Slack are
  postponed.
- Photos of receipts and bank slips are stored on the shop's own server (an
  uploads folder), never with a cloud service such as Cloudinary, Azure or AWS.
- Sales money goes to the money accounts only when a manager or the owner
  approves a cashier's cash count, never when the sale is made. Sales rung up
  by a manager or the owner are recorded with **Money in**. Account balances
  may go below zero until then.
- Way of working: pnpm only, shadcn/ui only, TanStack Query, minimal code, no
  dead code, one-line comments. Nothing is committed or pushed without the
  owner's explicit permission.

## What was built, in order

1. **Roles and staff** (Phase 0A): roles, staff management, sessions, migration
   script, seed accounts.
2. **Data infrastructure** (0B): MongoDB replica set (transactions) in dev,
   tests and e2e.
3. **Frontend foundation** (0C): TanStack Query, sidebar layout, DataTable,
   FormDialog, PageHeader, StatusBadge, list params in the URL.
4. **Catalog** (1): settings, categories, products with units, barcodes, labels.
5. **Inventory** (2): stock ledger, adjustments, transfers, expiry batches.
6. **Suppliers and purchase orders** (3): POs, one-click Receive, payments,
   statements, direct stock-in.
7. **Till** (4): POS screen, cart, custom weights, promo barcodes, receipt.
8. **Voids, returns, reports** (5), dashboard, demo seed (`seed:demo`).
9. **Later requests:**
   - Complete & print (F8), empty cash = exact amount, F9 complete.
   - Receipt barcode; scanning it on Sales opens the sale. Clicking a sales row
     opens it.
   - Role hierarchy change and per-manager permission switches.
   - shadcn date picker everywhere; two UI audits (about 33 UI fixes); PO list
     row actions (Edit, Mark as ordered, Receive, Cancel).
   - Kaat on receive, with a kaat report.
   - Price check panel at the till (F6), with a custom weight calculator.
   - Scale (weighing machine) barcodes.
   - Mongoose security update.
10. **Advanced wave** (in progress or just finished, see "Status"):
    shifts with Z report (later removed, see 12), customer khata, audit log,
    profit by product and category, dead stock, CSV export, auto reorder, product margins, stock shown
    in boxes or bags, stock count sessions, bag-to-loose conversion, supplier
    returns (debit notes), backup and restore scripts, go-live checklist.
11. **Purchase taxes**: first built as owner-defined taxes in Settings, then
    reworked (owner decision): free-form tax rows (name, percent or fixed,
    value) on the purchase order form and on the Receive dialog (pre-filled
    from the order, editable), recomputed on receive and spread into each
    line's landed cost. The Settings tax list and its endpoints were removed.
12. **Shifts removed** (owner decision, 2026-12-06): shift open and close,
    opening and counted cash, the Z report, the Shifts pages, the
    "Require shifts at the till" setting, the till bar shift buttons and the
    Alt+H shortcut are gone. Page shortcuts were renumbered: Alt+1 Dashboard,
    Alt+2 Point of sale, Alt+3 Sales, Alt+4 Customers, Alt+5 Reports, Alt+6
    Products, Alt+7 Purchase orders, Alt+8 Transfers.
13. **Payment methods** (owner request, 2026-12-06): an **Other** button (Alt+O)
    next to the quick cash buttons takes JazzCash, Easypaisa, Bank transfer or
    Card, with an optional reference. Sales store `paymentMethod` and
    `paymentReference` (old sales read as cash); the receipt, sale page, Sales
    list (column and filter), audit log, Reports (**Payments** table) and
    Dashboard (**Payments today**, "Cash in drawer today") show it.
14. **Cashier permissions** (owner request, 2026-12-09): the Staff →
    Permissions switches now work for cashiers too. A cashier starts with only
    Sell; each switch turned on opens that action and the pages it needs
    (`requireAccess` on the backend routers, `PAGE_ACCESS` and `hasAccess` in
    the web app). Voids and returns or Reports also show every cashier's sales
    on any day. Only changes from the role defaults are stored
    (`deniedPermissions`, new `grantedPermissions`), and a role change resets
    them. A cashier in a management area without a switch now gets 403
    `PERMISSION_DENIED` (was `FORBIDDEN`); a super_admin's
    permissions are fixed (409 `PERMISSIONS_FIXED`, was `NOT_A_MANAGER`).
    Staff, Settings, the audit log and the drawer's cash count stay role-based.
15. **Finance** (owner request, 2026-12-09): record which supplier was paid,
    how much, from which of our accounts, to which of their accounts or which
    person, when, for which purchase order, with photos of the proof; see who
    we owe and who owes us; record other payments (expenses) in money or in
    products from stock. A new **Finance** menu group: **Overview**
    (`/finance`), **Accounts** (cash, bank and wallet accounts with an opening
    balance, **Money in**, **Move money** and a ledger with running balance),
    **Supplier payments** (every payment, with supplier, account and date
    filters) and **Expenses** (categories from Settings, money from an account
    and/or items from stock at average cost). Supplier payments, also the one
    made on Receive, now come from an account and keep paid to, reference,
    purchase order and up to 5 photos; suppliers keep up to 5 saved bank
    accounts. Photos are resized in the browser and stored in `UPLOADS_DIR`;
    backups and restores include the folder. A new permission `accounts`
    ("Accounts and expenses", 12 switches now): on for managers, off for
    cashiers. Voiding money in, a move or an expense is super_admin only.
    Later the same day the owner asked for **advances**: a supplier may be
    paid more than we owe (also with **Paid now** on Receive), the extra stays
    as an advance (balance below zero) and the next delivery uses it up
    first. Supplier balances now read **Unpaid Rs ...**, **Advance Rs ...** or
    **Paid up** on the suppliers list, the supplier page and the Finance
    overview; `GET /api/suppliers` takes `balance=unpaid|advance|paid_up`
    instead of `hasBalance`. `pnpm seed` adds a "Cash in shop" account. Details in
    [POS.md](POS.md#finance).
16. **Sales money to accounts** (owner request, 2026-12-09): a cashier's cash
    count is saved as **Waiting for approval**; a manager or the owner
    approves or rejects it on **Cash counts** (management always sees that
    page now, a cashier only with `reports`). Only approval sends money: the
    counted cash and the day's JazzCash, Easypaisa, Bank transfer and Card
    takings go to the accounts chosen in the new **Settings → Sales money**,
    as **Sales takings** entries linked to the count. `pnpm seed` maps
    Cash to "Cash in shop". The same day, a supplier's opening balance can
    be an advance (**We paid them in advance (advance)**) for vendors paid
    before the shop started using the system. Details in
    [POS.md](POS.md#cash-count).
17. **Cash closing by period** (owner request, 2026-12-09): a count no longer
    covers "the day". Each approved count closes the cashier's own counting
    period (everything since their last approved count; many counts a day,
    not a shift). The expected cash is the opening float plus cash sales,
    less cash refunds and voids (taken from the drawer of the bill's
    cashier), plus khata cash (for whoever took it). The cashier keeps a
    float in the drawer (**Keep in drawer (float)**) and hands over the rest;
    approval sends only the handed-over cash and the other methods' takings
    of the period, and the float opens the next period. Shortage and excess
    are stored apart. One count per cashier waits at a time, approval is
    refused while money of the count has no active account in **Settings →
    Sales money** (the empty choice is now **No account**), a rejected count
    leaves its period open, and both reviews are in the audit log. Sales and
    khata payments saved before this change are in no period. The same day,
    typing a unit's barcode and clicking the search result adds that unit at
    the till, in till returns and in the price check, as the purchase order
    search already did. Details in [POS.md](POS.md#cash-count).
18. **Supplier payment voids and reorder percent** (owner request,
    2026-12-09): voiding a supplier payment got its own switch, **Void
    supplier payments** (`voidSupplierPayments`, 13 switches now); **Supplier
    payments** only records them. The owner always can; managers and cashiers
    only with the switch, which is off by default, also for existing
    managers. The extra percent that automatic reorder drafts add to the last
    30 days' sales (20 by default) can now be set from 0 to 200 on the Auto
    orders page by the owner or staff with **Purchase orders**; existing
    drafts keep their quantities. Details in [AUTH.md](AUTH.md#staff-permissions)
    and [POS.md](POS.md#automatic-reorder-drafts-auto-orders).

## How the main flows work

### Buying stock
Purchase order (draft) → Mark as ordered → **Receive** (one transaction):
stock goes in (warehouse, or shop for shop-only items), net of kaat; average
cost updates; the supplier balance grows by the full bill; an optional payment
is recorded. Direct stock-in does order + receive in one step. Supplier returns
take stock out and reduce what we owe.

### Moving and checking stock
Transfers move stock warehouse ↔ shop. Adjustments record stock in and count
corrections; wastage, damage and expiry go through write-offs, which a manager
(never their own) or the owner approves before the stock moves. Stock counts compare counted vs system
quantities and correct the difference. Conversions open a bag into loose stock.
Every change writes a stock movement row with the balance after it.

### Selling
Scan or search (unit barcodes, scale labels, custom weight) → optional customer and khata amount → discount (capped for cashiers)
→ cash (or Other: JazzCash, Easypaisa, bank, card) → Complete (F9) or Complete & print (F8). The server re-prices every
line; a changed price or short stock is rejected and explained. Voids and
returns put stock back (or not, for spoiled items).

### Paying and tracking money
Money accounts (cash, bank, wallet) start with an opening balance. Sales
reach them when a manager or the owner approves a cashier's cash count, which
closes the cashier's counting period (the handed-over cash and the other
methods' takings of the period, as **Sales takings**; the float kept in the
drawer opens the next period). **Money
in** adds other money, **Move money** moves it between accounts. A supplier payment or an expense takes the money out of the
chosen account in the same transaction, with optional slip photos. Every change
is a ledger entry with the balance after it; a void posts a reversal. The
Finance overview adds it up: money in the accounts, what is unpaid to
suppliers and the advances they hold, and the payments and expenses of the
chosen days. Paying a supplier more than we owe leaves the extra as an
advance that their next delivery uses up.

### Controlling and reviewing
The super_admin manages staff, settings and staff permissions, and sees the
audit log. Reports (for whoever has the reports permission): sales summary,
profit by product and category, top products, margins, dead stock, stock
value, supplier dues, kaat, stock loss (approved write-offs), the stock
overview, void items (taken off bills before payment), reorder suggestions;
tables export to CSV. The Sales page prints a day report slip.

### Security model
Every request is checked on the server: session, role, then permission. The UI
only hides what a user cannot use.

## Status

- The advanced wave is finished. Last full verification: backend 707 tests,
  frontend 277 tests, e2e 25 tests, lint and build all passing.
- Purchase taxes added after that: backend 739 tests, frontend 296 tests, lint
  and build passing (e2e not rerun).
- Purchase taxes moved from Settings to the order form and Receive dialog:
  backend 769 tests, frontend 312 tests, lint and build passing (e2e not rerun).
- Shifts removed (2026-12-06): backend 756 tests, frontend 304 tests, e2e 25
  tests, lint and build passing.
- Payment methods added (2026-12-06): backend 775 tests, frontend 308 tests,
  e2e 26 tests, lint and build passing.
- Nothing has been committed yet.
- Added 2026-12-16 (not committed): purchase discount (order form, Receive,
  list column, order page columns, history), supplier name search on purchase
  orders, cost above sale price warning, Price change adds all units of a
  picked product, processing order page, stock overview shows one total
  quantity, and the auto logout fix (login and refresh left out of the shared
  API limit, the app signs out only when the session is refused). Backend 1088
  tests, frontend 489 tests, lint passing (e2e not rerun).
- 2026-12-16/17 (committed and pushed on `feat/processing-recipes`): processing
  recipes and cost at the till (`tillCost`), item discounts at the till (none
  below cost), keyboard quantity window, Products list shows the stock total,
  price change fixes (below-cost warning, per-kg barcode), Back on every page,
  void items log and report, processing split into One item and Mix of items,
  write-offs with approval, stock loss in Reports, Dashboard and Stock overview,
  stock overview discounts, no-cost handling, margins and a "How it is
  calculated" dialog. Backend 1145 tests, frontend 551 tests, lint passing.
- 2026-12-17 (not committed): **Print day report** on the Sales page (80 mm
  slip with sales, payments, cashiers, every bill and void items). Frontend 553
  tests, lint passing.

## Running it

- Install: `pnpm install` (on the original PC pnpm lived at
  `C:\Users\ahmad\AppData\Local\node\corepack\v1\pnpm\12.14.0\pnpm-native.exe`).
- MongoDB must be a replica set (see README). The original PC also has a
  standalone MongoDB service on 27017, so the demo used a separate replica set
  on port 27018 with `MONGODB_URI` passed as an environment variable.
- `pnpm seed` (staff accounts) and `pnpm --filter backend seed:demo` (sample
  shop). Logins: admin@example.com / Admin12345, manager@example.com /
  Manager12345, cashier@example.com / Cashier12345.
- Checks: backend `eslint` + `jest`, frontend `eslint` + `jest` + `vite build`,
  e2e `playwright test` (see [TESTING.md](TESTING.md)).

## Open items

- Go-live: automatic backups scheduled, install as an auto-start service with
  HTTPS, real hardware tests (scanner, 80 mm printer, label printer, scale), a
  1-2 week trial. See [GO-LIVE.md](GO-LIVE.md).
- Later: offline till, split payments (part cash, part card), price checker screen for customers, email or Slack notifications, multi-branch.
- Code-split the frontend bundle (one 860 kB chunk today).
