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
- Per-manager permission switches (Staff → Permissions), all on by default.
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

## How the main flows work

### Buying stock
Purchase order (draft) → Mark as ordered → **Receive** (one transaction):
stock goes in (warehouse, or shop for shop-only items), net of kaat; average
cost updates; the supplier balance grows by the full bill; an optional payment
is recorded. Direct stock-in does order + receive in one step. Supplier returns
take stock out and reduce what we owe.

### Moving and checking stock
Transfers move stock warehouse ↔ shop. Adjustments record stock in, wastage,
damage, expiry and count corrections. Stock counts compare counted vs system
quantities and correct the difference. Conversions open a bag into loose stock.
Every change writes a stock movement row with the balance after it.

### Selling
Scan or search (unit barcodes, scale labels, custom weight) → optional customer and khata amount → discount (capped for cashiers)
→ cash (or Other: JazzCash, Easypaisa, bank, card) → Complete (F9) or Complete & print (F8). The server re-prices every
line; a changed price or short stock is rejected and explained. Voids and
returns put stock back (or not, for spoiled items).

### Controlling and reviewing
The super_admin manages staff, settings and manager permissions, and sees the
audit log. Reports (for whoever has the reports permission): sales summary,
profit by product and category, top products, margins, dead stock, stock
value, supplier dues, kaat, reorder suggestions; tables export to CSV.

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
