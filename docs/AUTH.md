# Authentication

## Tokens

| Token | Format | Lifetime | Where it lives |
|---|---|---|---|
| Access token | JWT (HS256), claims `sub`, `role`, `sid` | 15 min (`ACCESS_TOKEN_TTL_SECONDS`) | Frontend memory only |
| Refresh token | 48 random bytes, base64url | 7 days sliding, 30 days max | `refresh_token` cookie: `HttpOnly`, `Secure` (prod), `SameSite=Strict`, `Path=/api/auth` |
| Reset token | 32 random bytes, base64url | 30 min (`PASSWORD_RESET_TTL_MINUTES`) | Email link only |

The database stores only SHA-256 hashes of refresh and reset tokens.
Passwords are hashed with bcrypt (cost 12 by default).

## Endpoints

All responses use `{ "data": ... }` on success and
`{ "error": { "code", "message", "details?" } }` on failure.

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/api/auth/login` | none | `{ email, password }` -> 200. Deactivated account: 403 `ACCOUNT_DISABLED` |
| POST | `/api/auth/refresh` | cookie | Rotates the refresh token, returns a new access token |
| POST | `/api/auth/logout` | cookie | Revokes the current session -> 204 |
| POST | `/api/auth/logout-all` | bearer | Revokes every session of the user -> 204 |
| GET | `/api/auth/me` | bearer | Current user |
| GET | `/api/auth/sessions` | bearer | Active sessions, `current: true` for this device |
| DELETE | `/api/auth/sessions/:id` | bearer | Revokes one of the user's own sessions -> 204 |
| POST | `/api/auth/forgot-password` | none | Always 200 with the same message |
| POST | `/api/auth/reset-password` | none | `{ token, password }`, signs out all devices |
| GET | `/api/health/live`, `/api/health/ready` | none | Liveness and readiness |

Login, forgot, and reset are rate limited (`RATE_LIMIT_AUTH_MAX`, default 30, per
15 minutes per IP). For login only failed attempts count. All other API calls
share `RATE_LIMIT_API_MAX` (default 3000 per 15 minutes per IP). Login and
refresh are not counted in that shared limit (they have their own), so a busy
till that hits the API limit can still refresh its session. Keep
`RATE_LIMIT_API_MAX` at 3000 or more on the server; a low value such as 300
blocked a busy shop.

## Staff accounts and roles

There is no public sign-up. A `super_admin` creates every staff account with
a password (see [Staff endpoints](#staff-endpoints)), and staff sign in with
email and password only.

| Role | Purpose |
|---|---|
| `super_admin` | Owner. Can do everything a manager can, plus staff accounts, roles and shop settings |
| `manager` | Runs the shop day to day: stock, purchasing, suppliers, voids and returns |
| `cashier` | Uses the till, plus any actions the owner switches on (see [Staff permissions](#staff-permissions)). Default role for new accounts |

Users are never deleted, because other records reference them. A
`super_admin` deactivates them instead (`isActive: false`):

- Deactivation revokes all of the user's sessions (`user_disabled`).
- Login with the correct password returns 403 `ACCOUNT_DISABLED`. A wrong
  password still returns the generic 401 `INVALID_CREDENTIALS`, so the check
  does not reveal which emails exist.
- A refresh for an inactive user revokes that session and returns 401
  `ACCOUNT_DISABLED`.

Databases created before staff roles existed must be migrated once:
`pnpm --filter backend migrate:roles` prints what would change (dry run), and
`pnpm --filter backend migrate:roles --apply` maps `admin` to `super_admin`
and `user` to `cashier`, marks users without `isActive` as active, and signs
out every user whose role changed. Running it again changes nothing.

## Staff permissions

A super_admin switches individual shop actions on or off per manager and per
cashier (Staff → Permissions). There are 14 switches (`PERMISSIONS` in
`models/User.js`, one row each in `frontend/src/features/staff/StaffDialogs.jsx`).
A manager starts with every switch ON except `voidSupplierPayments` and `tillCost`; a cashier starts with only `sell` ON. For a manager, viewing pages is always allowed and a
switch only controls actions, except `reports`, which also hides cost prices.
For a cashier, a switch also opens the pages and API areas that action needs
(see [Cashier access](#cashier-access)).

| Key | Allows |
|---|---|
| `catalog` | Create and edit categories and products, generate barcodes |
| `stock` | Stock adjustments, including expiry removal |
| `transfers` | Stock transfers |
| `suppliers` | Create and edit suppliers |
| `supplierPayments` | Record supplier payments, and pay now when receiving. Supplier returns need it too |
| `voidSupplierPayments` | Void a supplier payment. OFF by default for every manager and cashier, also for managers added before the switch existed; the super_admin always can. A cashier also needs one of the `/api/suppliers` area keys (see below) |
| `purchaseOrders` | Create, edit, order and cancel purchase orders. Supplier returns need it and `supplierPayments` |
| `receivePurchaseOrders` | Receive purchase orders (a "paid now" amount above 0 also needs `supplierPayments`) |
| `voidsAndReturns` | Void sales and record returns |
| `sell` | Sell at the till |
| `tillCost` | See each cart line's cost and the bill's cost and margin at the till: `GET /api/products/catalog` adds each product's `avgCost`. Independent of `reports`. OFF by default for every manager and cashier, also for managers added before the switch existed; the super_admin always sees it. The till's offline copy of the catalog never keeps the cost |
| `customers` | Edit customers and their credit limits, and void khata payments. Adding a customer and taking a khata payment need only `sell` |
| `reports` | All reports, profit and the shop's cost prices, and for a cashier the cash counts list (read only). Without it, the sales summary shows only the user's own sales without profit (a cashier's only for today), the other reports return 403, and responses omit cost fields (see below) |
| `accounts` | "Accounts and expenses": add and edit money accounts, record money in, move money between accounts, and add expenses. Voiding money in, a move or an expense stays super_admin only |

- Only changes from the role defaults are stored: `User.deniedPermissions`
  (defaults switched off) and `User.grantedPermissions` (extras switched on,
  in practice only for cashiers). A user without stored data, or a key added
  later, gets the role default.
- A super_admin always has every permission and cannot be switched: the
  permissions endpoint answers 409 `PERMISSIONS_FIXED`.
- Every user response includes `permissions`, a map of every key to its
  effective value for that user's role.
- Switches are read from the database on each guarded request, so a change
  applies on the user's next request without signing in again. A request
  blocked by a switch returns 403 `PERMISSION_DENIED` ("The owner has
  turned this off for your account."), also when a cashier calls a
  management area they have no switch for.
- A role change resets both lists, so the user starts with the new role's
  defaults.

### Cashier access

Management always gets into the management areas. A cashier gets in with any
one of the area's keys: `requireAccess(...keys)` in `middleware/authenticate.js`
(using `hasAccess(auth, keys)` from `models/User.js`) guards the router, and
each action inside still needs its own key through `requirePermission(key)`.

| Area | Opened to a cashier by |
|---|---|
| `/api/products` (`/catalog` stays open to every role) | `catalog`, `stock`, `transfers`, `purchaseOrders`, `receivePurchaseOrders` or `reports` |
| `/api/inventory` | `stock` or `transfers` |
| `/api/purchase-orders` | `purchaseOrders` or `receivePurchaseOrders` |
| `/api/suppliers` | `suppliers`, `supplierPayments`, `purchaseOrders` or `receivePurchaseOrders` |
| `/api/finance`, `/api/expenses` | `accounts` |
| `/api/money-accounts` | `accounts`, `supplierPayments` or `receivePurchaseOrders` (to choose the account a payment comes from); the ledger (`GET /:accountId/entries`) needs `accounts` |
| `/api/supplier-payments` (every supplier's payments) | `supplierPayments` or `accounts` |
| `/api/attachments` (receipt and slip photos) | `accounts`, `supplierPayments` or `receivePurchaseOrders` |

Categories, customers, sales, reports and cash counts have no area guard;
their action routes use `requirePermission(key)` alone (for example `catalog`
for category changes, `voidsAndReturns` for voids and returns, `reports` for
reports; management always reads the cash counts list, a cashier needs
`reports`). A cashier with `catalog` also sees inactive
categories.

Sales: management, and a cashier with `voidsAndReturns` or `reports`, see
every cashier's sales on any day (`GET /api/sales` with its date filter,
`GET /api/sales/:id`). Any other cashier sees only their own sales of today.

The web app mirrors this: `PAGE_ACCESS` and `hasAccess` in
`frontend/src/features/auth/roles.js` give each management page its keys, and
nav items and `RoleRoute` take them as `access`.

| `PAGE_ACCESS` key | Keys | Pages |
|---|---|---|
| `products` | `catalog`, `stock` | Products |
| `categories` | `catalog` | Categories |
| `stock` | `stock` | Stock movements, Expiry, Stock counts, Conversions |
| `transfers` | `transfers` | Transfers |
| `purchaseOrders` | `purchaseOrders`, `receivePurchaseOrders` | Purchase orders |
| `autoOrders` | `purchaseOrders` | Auto orders |
| `suppliers` | `suppliers`, `supplierPayments` | Suppliers |
| `accounts` | `accounts` | Finance: Overview (`/finance`), Accounts (`/finance/accounts`, `/finance/accounts/:accountId`), Expenses (`/finance/expenses`) |
| `supplierPayments` | `supplierPayments`, `accounts` | Finance: Supplier payments (`/finance/payments`) |

Inside a page, buttons follow the action's own key (`can(user, key)`), for
example **Add account**, **Money in** and **Add expense** need `accounts`.
Links follow the target page: on **Supplier payments** and the Finance
overview, a cashier with `accounts` but no supplier key sees supplier names
as plain text.

Still role-based, whatever the switches:

- Staff, settings and the audit log: super_admin only (403 `FORBIDDEN`).
- Voiding money in, a move between accounts or an expense
  (`POST /api/money-accounts/entries/:entryId/void`,
  `POST /api/expenses/:expenseId/void`): super_admin only (403 `FORBIDDEN`).
  Supplier payments are voided with the `voidSupplierPayments` switch (off
  until the super_admin turns it on; the super_admin always can).
- The cash count of the drawer, which closes the cashier's own counting period
  (`GET /api/cash-counts/today`, `POST /api/cash-counts`): cashiers only (403
  `FORBIDDEN` for others).
- Approving or rejecting a cash count (approving sends that period's money to
  the accounts chosen in **Settings → Sales money**): management (super_admin
  or manager) only. A cashier with `reports` can read the counts but not
  approve them.
- **Settings → Sales money** (which account each payment method's sales go
  to) is part of the settings: super_admin only.
- In the web app, the Dashboard stock alerts, the till's "Back to app" button
  and removing unsynced offline bills: management only.
- The cashier discount cap from Settings applies to every cashier.

### Cost visibility

The shop's own cost view follows `reports`: a super_admin always sees it, a
manager or cashier only with `reports` on. Without it the backend omits
these fields (the keys are absent, not zero) and the UI hides their columns:

| Endpoint | Omitted fields |
|---|---|
| `GET/POST /api/products`, `GET/PATCH /api/products/:id` | `avgCost`, `lastCost` |
| `GET /api/inventory/movements`, `POST /api/inventory/adjustments` | `unitCost` |
| `/api/inventory/counts` (list, detail, create, lines, complete, cancel) | lines' `unitCost` and `varianceValue`; summary `shortageValue`, `excessValue`, `netValue` |
| `GET/POST /api/inventory/conversions` | `value`, `from.unitCost`, `to.unitCost` |
| `POST /api/sales`, `GET /api/sales/:id`, void, returns | lines' `lineCost` |
| `GET /api/reports/sales-summary` | `grossProfit` |
| `/api/expenses` (list, detail, create, void) | items' `unitCost` and `cost`, the expense's `itemsCost`, and `totals.itemsCost` in the list |

Sending `avgCost` to `POST /api/products` or `PATCH /api/products/:id` also
needs `reports` (403 `PERMISSION_DENIED` otherwise).

The till has its own switch: `GET /api/products/catalog` adds `avgCost` only with
`tillCost`, whatever `reports` says.

Supplier bill prices stay visible to staff with the purchase switches,
because they type them: purchase order and receive costs, supplier statements,
payments, and supplier return (debit note) costs, whose default is the last
cost billed by that supplier. A stock-in adjustment still accepts a cost.

## Profile endpoints

All `/api/profile/*` routes require a bearer token and act on the signed-in
user only. Users include `avatarVersion` (a timestamp, or `null` without a
picture).

| Method | Path | Notes |
|---|---|---|
| PATCH | `/api/profile` | `{ name }` -> `{ user }` |
| PATCH | `/api/profile/email` | `{ email, currentPassword }` -> `{ user }`. 409 `EMAIL_TAKEN` if used. Deletes pending reset links |
| PUT | `/api/profile/password` | `{ currentPassword, newPassword }`. Signs out every other device, keeps this one |
| PUT | `/api/profile/avatar` | Raw image body (`Content-Type: image/webp`, `image/avif`, `image/png`, or `image/jpeg`), max 512 KB -> `{ user }` |
| DELETE | `/api/profile/avatar` | Removes the picture -> `{ user }` |
| GET | `/api/avatars/:userId?v=<avatarVersion>` | Public image, so `<img>` tags work without a token |

Email and password changes need the current password (wrong password: 400
`INVALID_CURRENT_PASSWORD` with a `currentPassword` field error) and share
the login rate limit.

Avatar safety: the browser crops the image to 256x256 and re-encodes it as
WebP (PNG if the browser cannot encode WebP), which also strips EXIF data.
The server never trusts the `Content-Type` header; it detects the format
from the file's magic bytes, rejects everything else (including SVG), and
serves images with `nosniff` and `Content-Security-Policy: default-src 'none'`.
Avatars are stored in a separate `avatars` collection. Avatar URLs are public
by design, like most apps; do not use them for private images.

Receipt and bank slip photos (`/api/attachments`) are the private kind: the
same byte check and headers, files in the `UPLOADS_DIR` folder on the server,
and served only to signed-in staff with access. See
[POS.md](POS.md#photos-receipts-bank-slips).

The theme (light, dark, system) is a per-browser preference stored in
`localStorage`, not on the server.

## Staff endpoints

Every `/api/admin/*` route requires a bearer token with
`role: "super_admin"` (401 without a valid session, 403 for other roles).
A user is returned as `{ id, name, email, role, isActive, permissions, avatarVersion, createdAt }`.

| Method | Path | Notes |
|---|---|---|
| GET | `/api/admin/stats` | `{ totalUsers, activeUsers, byRole: { super_admin, manager, cashier }, newUsersLast7Days, activeSessions }` |
| GET | `/api/admin/users` | Query: `page` (default 1), `limit` (1 to 100, default 20), `search` (name or email, plain text), `role`, `status` (`active` or `inactive`). Returns `users` (with `activeSessions`) and `pagination` |
| POST | `/api/admin/users` | `{ name, email, password, role }` -> 201 `{ user }`. 409 `EMAIL_TAKEN` if used |
| PATCH | `/api/admin/users/:userId` | `{ name?, isActive? }` (at least one) -> `{ user }`. Deactivating revokes the user's sessions. 400 `CANNOT_DEACTIVATE_SELF` for your own account |
| PUT | `/api/admin/users/:userId/password` | `{ password }` -> 204. Revokes the user's sessions (`password_set_by_admin`) |
| PATCH | `/api/admin/users/:userId/role` | `{ role: "super_admin" \| "manager" \| "cashier" }`. Revokes that user's sessions and resets their permissions to the new role's defaults |
| PUT | `/api/admin/users/:userId/permissions` | `{ permissions: { <every key>: boolean } }` -> `{ user }`. Managers and cashiers; a super_admin answers 409 `PERMISSIONS_FIXED`. Keeps the user's sessions. See [Staff permissions](#staff-permissions) |
| DELETE | `/api/admin/users/:userId/sessions` | Signs the user out on every device -> 204 |

Unknown users return 404 `USER_NOT_FOUND`.

The role is part of the access token, so a role change revokes the user's
sessions (`revokedReason: "role_changed"`). The new role applies the next
time they sign in, and a demoted super_admin loses access immediately. A
super_admin cannot change their own role, deactivate themselves, or revoke
their own sessions through these endpoints, which also prevents locking out
the last super_admin.

The web app shows the admin dashboard at `/admin` only to super_admins. That
check is for UX; the API enforces the role on every request.

## Audit log

Every important change writes one append-only `AuditLog` entry: who
(`actor`, `actorName`), what (`action`, `entityType`, `entityId`,
`entityLabel`), the changed fields only (`changes: [{ field, from, to }]`)
and when (`createdAt`). Passwords, hashes and tokens are never logged; a
password change is logged without values.

Logged actions (`AUDIT_ACTIONS` in `models/AuditLog.js`): `product.create`,
`product.update`, `product.delete`, `category.create`, `category.update`,
`stock.adjust`, `stock.transfer`, `stock.count`, `stock.convert`,
`supplier_return.create`, `purchase_order.receive`, `supplier_payment.create`,
`supplier_payment.void`, `sale.void`, `sale.return`, `sale.offline_price`,
`customer.create`, `customer.update`, `customer_payment.create`,
`customer_payment.void`, `user.create`, `user.update`, `user.role`,
`user.password`, `user.permissions`, `settings.update`,
`money_account.create`, `money_account.update`, `money_in.create`,
`money_transfer.create`, `account_entry.void`, `expense.create`,
`expense.void`, `cash_count.approve`, `cash_count.reject`.

Writing an entry from a service (`lib/audit.js`):

```js
const { recordAudit, diffChanges } = require('../lib/audit');

// Inside runInTransaction, pass the session so the entry commits with the change.
await recordAudit(
  {
    actorId: userId, // required; the actor's name is looked up and stored
    action: 'product.update', // must be in AUDIT_ACTIONS (add new ones there first)
    entityType: 'product', // free text, snake_case, for example 'stock_count'
    entityId: product._id, // optional
    entityLabel: product.name, // optional, searchable
    changes: diffChanges(before, after, ['salePrice', 'isActive']), // optional
  },
  { session }, // optional outside a transaction
);
```

`diffChanges(before, after, fields)` returns `{ field, from, to }` for the
listed fields whose plain values differ. Money stays in paisa and
quantities in base units; the web app formats known fields (for example
`salePrice` as `Rs 480 → Rs 500`).

| Method | Path | Notes |
|---|---|---|
| GET | `/api/audit-logs` | super_admin only (403 for others). Query: `page`, `limit` (1 to 100, default 20), `dateFrom`, `dateTo` (shop-timezone days), `actorId`, `entityType`, `action`, `search` (entity label, plain text). Newest first. Returns `{ entries, pagination }` |

The web app shows it at **Admin → Audit log** (`/audit-log`), with filters for
staff, item type, action, dates and a search by item name or number. Changes
read like `Price: Rs 480 → Rs 500`.

## Sessions

A `Session` document represents one signed-in device. It stores the current
refresh token hash, the previous hash, user agent, IP, and expiry dates.
MongoDB deletes expired sessions with a TTL index.

Every authenticated request checks that the session in the access token
(`sid`) is still active. Because of this, logout and "sign out everywhere"
take effect immediately, not after the access token expires.

## Refresh flow and rotation

```text
Browser                         API
  | POST /auth/refresh (cookie)  |
  |----------------------------->|  find session by token hash
  |                              |  swap hash atomically (old -> previousTokenHash)
  |  200 { accessToken, user }   |
  |<-----------------------------|  Set-Cookie: new refresh token
```

Reuse detection: if a request presents a token that matches `previousTokenHash`:

- within `REFRESH_REUSE_GRACE_SECONDS` (default 10s): treated as a parallel
  request from the same browser, rejected with `REFRESH_CONFLICT`, session kept
- after the grace window: treated as a stolen token, the whole session is
  revoked (`reuse_detected`) and a warning is logged

## Frontend behaviour

- `src/lib/api-client.js` keeps the access token in a module variable.
- On app start, `AuthProvider` calls `/auth/refresh` to restore the session.
- Any authenticated request that returns 401 triggers one refresh and one retry.
- Concurrent refresh calls share a single request (needed because tokens rotate).
- A refresh that returns `REFRESH_CONFLICT` is retried once after 300 ms.
- Only a refused session (401 from `/auth/refresh`) signs the user out and
  clears the token. Any other failure (429, 5xx, network) keeps the session and
  rethrows the original error, so a busy or unreachable server does not log
  anyone out.
- On app start, a refresh that fails for any reason other than a refusal loads
  the saved user in offline mode and tries again every 30 s.

## Password reset

1. `forgot-password` creates a token (only the newest one is valid) and emails
   `APP_URL/reset-password?token=...`. The response is identical whether or not
   the email exists, and email sending does not block the response.
2. `reset-password` consumes the token atomically (`findOneAndDelete`), so it
   works only once, updates the password hash, and revokes all sessions.

## Not included yet

- Change password while signed in
- Multi-factor authentication
- Account lockout per account (rate limiting is per IP)
