# Grocery POS

A point of sale and stock system for a grocery shop: a barcode till, loose
items sold by weight, two stock locations, suppliers and customer credit
(khata). It runs on one shop PC with a local MongoDB and needs
no internet or outside services.

Going live in a shop? Follow the [go-live checklist](docs/GO-LIVE.md) and set
up [daily backups](docs/BACKUP.md).

Created by **Muhammad Ahmad**. Released under the [MIT License](LICENSE).

| Area | Stack |
|---|---|
| Backend | Node.js, Express 5, MongoDB (Mongoose 8), Zod, Pino, Helmet |
| Frontend | React 19, Vite 7, React Router 7, TanStack Query 5, Tailwind CSS 4, shadcn/ui components, Lucide icons |
| Tests | Jest + Supertest (API), Jest + Testing Library (UI), Playwright (E2E) |
| CI | GitHub Actions: lint, unit/integration tests, build, E2E, dependency audit |

## Features

- Products sold by weight, volume or piece, with sale units (250 g, 1 kg,
  "Box of 8", promo barcodes), generated barcodes and printed labels
- Till with barcode scanning, weighing-scale labels, custom weights, a capped
  cashier discount, item discounts (never below cost), receipts, voids and
  returns, and a log of items taken off bills before payment
- Customers with credit (khata), credit limits and payments
- Two stock locations (warehouse and shop), a stock ledger, transfers,
  adjustments, stock counts and expiry tracking
- Write-offs for dead, damaged and expired stock: anyone asks, a manager (never
  their own) or the owner approves before the stock moves
- Processing and conversions with saved recipes (one item or a mix of items)
- Suppliers, purchase orders with one-click receiving, supplier balances
  (unpaid, advance or paid up) and payments, including advance payments and
  an opening advance
- Cashier cash counts by period (everything since the last approved count,
  with a float kept for change), approved or rejected by a manager or the
  owner; an approved count sends the handed-over cash and the other takings
  of its period to the accounts chosen in Settings
- Finance: cash, bank and wallet accounts with a ledger, money in and moves
  between accounts, supplier payments from an account with slip photos,
  expenses (money or products from stock) and an overview of the accounts,
  what is unpaid to suppliers and the advances they hold.
  Photos are stored on the shop's own server (`UPLOADS_DIR`)
- Reports (sales, profit, margins, dead stock, stock loss, void items), a
  stock overview with discounts and profit after loss, a printable day report,
  and an audit log
- Staff accounts per person with roles (super_admin, manager, cashier) and
  per-person permissions for managers and cashiers, created by the super_admin
  (no public sign-up)
- Secure sessions: short-lived access token, rotating refresh cookie, "sign out
  everywhere", password reset, rate limiting and validated config
- Database backup and restore scripts
- Light and dark theme

## Project structure

```text
backend/    Express API (routes -> controllers -> services -> models)
frontend/   React app (pages, features, components/ui, services, lib)
e2e/        Playwright end-to-end tests
docs/       Architecture, auth flow, design system, safety, testing
rules/      AI agent rules (source for AGENTS.md)
```

## Requirements

- Node.js 22 or newer (CI uses the version in `.nvmrc`)
- pnpm 10 or newer (do not use npm, yarn, or bun). Install: `npm install -g pnpm`
- MongoDB: nothing to install. `pnpm dev` starts a local MongoDB 7 using the
  binary downloaded by `mongodb-memory-server` (or use your own / `docker compose up -d`)

Tests do not need a local MongoDB. They use `mongodb-memory-server`
(the first run downloads a MongoDB binary, about 600 MB).

## Getting started

```bash
# 1. Install dependencies
pnpm install

# 2. Configure environment
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
# Edit backend/.env: set MONGODB_URI and a long random JWT_ACCESS_SECRET

# 3. Start MongoDB + API + web app together
pnpm dev
#   MongoDB  127.0.0.1:27017, replica set rs0 (data in .mongo-data/, skipped if already running)
#   API      http://localhost:5050
#   Web app  http://localhost:5173
```

Seed staff accounts (run while MongoDB is up, for example in a second terminal):

```bash
pnpm seed
# admin@example.com   / Admin12345    (role: super_admin)
# manager@example.com / Manager12345  (role: manager)
# cashier@example.com / Cashier12345  (role: cashier)
```

Add sample shop data (development only, runs once):

```bash
pnpm --filter backend seed:demo
```

These defaults work only outside production. Override them with the
`SEED_*` variables in `backend/.env`. In production only the `SEED_ADMIN_*`
values are required; the manager and cashier are seeded only when their
values are set.

There is no public sign-up: the super_admin creates the other staff accounts.
A database from before staff roles existed (roles `admin` and `user`) needs a
one-time migration. `pnpm --filter backend migrate:roles` shows what would
change, and adding `--apply` changes it (see
[docs/AUTH.md](docs/AUTH.md#staff-accounts-and-roles)).

### MongoDB

MongoDB must run as a replica set, so the API can use multi-document
transactions. The API refuses to start against a standalone server.

- `pnpm dev` starts a single-node replica set `rs0` and initiates it on the
  first start. An existing `.mongo-data/` folder keeps its data.
- Tests and E2E start their own in-memory replica set.
- MongoDB Atlas is already a replica set.
- **Existing setup:** add `?replicaSet=rs0` to `MONGODB_URI` in your own
  `backend/.env`, for example
  `MONGODB_URI=mongodb://127.0.0.1:27017/starter-kit?replicaSet=rs0`.
- **Your own MongoDB** (for example a Windows service on port 27017):
  `pnpm dev` does not start a second one, so that server must be a replica
  set. Add `replication: { replSetName: rs0 }` to its config file
  (`mongod.cfg`), restart it, and run once in `mongosh`:
  `rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27017' }] })`.

### Logs

The backend terminal prints one line per API call:

```text
12:30:05 INFO  POST /api/auth/login 200 45ms
12:30:09 WARN  GET /api/admin/stats 403 3ms userId=665f...
```

In development the same entries are also written as JSON to
`backend/logs/app.log`, and errors (with stack traces) to
`backend/logs/error.log`. Request bodies, headers, passwords, and tokens are
never logged. Configure with `LOG_LEVEL`, `LOG_FORMAT`, and `LOG_DIR`
(see `backend/.env.example`).

Every user has a **Profile** page (in the sidebar, `/profile`): profile
picture, name, email, password, and light, dark, or system theme.

Sign in as the super_admin and open **Staff** in the sidebar (`/staff`) to
manage staff: create accounts, edit names, change roles, set a new password,
deactivate or reactivate an account, and sign someone out everywhere, with
staff and session stats, search, and role and status filters. See
[docs/AUTH.md](docs/AUTH.md#staff-endpoints).

In development, password reset emails are printed to the API log
(`EMAIL_TRANSPORT=console`). Configure SMTP for real delivery.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Start MongoDB, API, and web app (Ctrl+C stops all) |
| `pnpm dev:backend` / `pnpm dev:frontend` | Start only one part |
| `pnpm seed` | Create a super_admin, a manager, a cashier and the "Cash in shop" money account for cash sales (skips existing ones; MongoDB must be running) |
| `pnpm --filter backend seed:demo` | Add sample products, suppliers, stock and sales (development only, once) |
| `pnpm --filter backend backup` | Back up the database to `backend/backups/` (keeps the newest 14) |
| `pnpm --filter backend restore <folder> --yes` | Replace all data with a backup (without `--yes` it only shows the plan) |
| `pnpm lint` | ESLint for backend and frontend |
| `pnpm test` | Backend and frontend Jest suites |
| `pnpm test:e2e` | Playwright E2E (starts API + web app automatically) |
| `pnpm build` | Production build of the frontend |

This is a pnpm workspace (`pnpm-workspace.yaml`) with one lockfile. Run a
package script with `pnpm --filter <backend|frontend|e2e> <script>`.

## Backups

```bash
pnpm --filter backend backup
pnpm --filter backend restore "<backup folder>" --yes
```

A backup is a timestamped folder with one Extended JSON file per collection,
a copy of the photos folder (`UPLOADS_DIR`) and a `manifest.json`. It runs
while the shop is open. Configure it with `BACKUP_DIR` and `BACKUP_KEEP` in
`backend/.env`. Backups hold password hashes, customer data and slip photos,
so keep them private. Restore checks the backup, saves the
current data as a backup, then replaces it and signs everyone out; stop the API
first. [docs/BACKUP.md](docs/BACKUP.md) covers restoring, a daily Windows Task
Scheduler job and copies to a USB drive or cloud folder.

## Documentation

- [docs/GO-LIVE.md](docs/GO-LIVE.md): checklist before using the POS in a shop
- [docs/BACKUP.md](docs/BACKUP.md): backup, restore and daily scheduling
- [docs/POS.md](docs/POS.md): products, stock, purchasing, selling and reports
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): layers, folders, conventions
- [docs/AUTH.md](docs/AUTH.md): token, session, and password reset flows
- [docs/DESIGN.md](docs/DESIGN.md): design tokens, components, icons, images
- [docs/TESTING.md](docs/TESTING.md): test strategy and how to run tests
- [docs/SAFETY.md](docs/SAFETY.md): data, environment, and operational safety
- [SECURITY.md](SECURITY.md): security model and vulnerability reporting
- [CONTRIBUTING.md](CONTRIBUTING.md): workflow and quality checklist

## Deployment notes

- Serve the frontend and API from the same site (for example `app.example.com`
  and `/api` behind a reverse proxy) so the `SameSite=Strict` refresh cookie works.
- Set `NODE_ENV=production`, `EMAIL_TRANSPORT=smtp`, `TRUST_PROXY`, and HTTPS.
  The API refuses to start with an unsafe production configuration.
- Use a MongoDB replica set in production too (Atlas already is one).
- The rate limiter uses in-memory storage. Use a shared store (for example Redis)
  when running more than one API instance.

## License

[MIT](LICENSE) © 2026 Muhammad Ahmad

You are free to use this starter kit for personal and commercial projects.
Keep the copyright notice and the [LICENSE](LICENSE) file in your copy, as the
MIT License requires.
