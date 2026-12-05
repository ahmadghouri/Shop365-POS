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

Login, forgot, and reset are rate limited (`RATE_LIMIT_AUTH_MAX` per 15
minutes per IP).

## Staff accounts and roles

There is no public sign-up. A `super_admin` creates every staff account with
a password (see [Staff endpoints](#staff-endpoints)), and staff sign in with
email and password only.

| Role | Purpose |
|---|---|
| `super_admin` | Owner. Can do everything a manager can, plus staff accounts, roles and shop settings |
| `manager` | Runs the shop day to day: stock, purchasing, suppliers, voids and returns |
| `cashier` | Uses the till. Default role for new accounts |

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

## Manager permissions

A super_admin switches individual shop actions on or off per manager. Every
switch is ON for a new manager. Viewing pages is always allowed; a switch
only controls actions, except `reports`.

| Key | Allows |
|---|---|
| `catalog` | Create and edit categories and products, generate barcodes |
| `stock` | Stock adjustments, including expiry removal |
| `transfers` | Stock transfers |
| `suppliers` | Create and edit suppliers |
| `supplierPayments` | Record and void supplier payments |
| `purchaseOrders` | Create, edit, order and cancel purchase orders |
| `receivePurchaseOrders` | Receive purchase orders |
| `voidsAndReturns` | Void sales and record returns |
| `sell` | Sell at the till |
| `reports` | All reports and profit. Without it, the sales summary shows only the manager's own sales without profit, and the other reports return 403 |

- Only switches that are OFF are stored (`User.deniedPermissions`), so a
  manager without stored data, or a key added later, counts as ON.
- A super_admin always has every permission. A cashier has only `sell`;
  the other actions stay blocked by role.
- Every user response includes `permissions`, a map of every key to its
  effective value for that user's role.
- A manager's switches are read from the database on each guarded request,
  so a change applies on their next request without signing in again. A
  switched-off action returns 403 `PERMISSION_DENIED` ("The owner has
  turned this off for your account.").
- A role change resets the switches to all ON.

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
| PATCH | `/api/admin/users/:userId/role` | `{ role: "super_admin" \| "manager" \| "cashier" }`. Revokes that user's sessions and resets their permissions to all ON |
| PUT | `/api/admin/users/:userId/permissions` | `{ permissions: { <every key>: boolean } }` -> `{ user }`. Managers only, otherwise 409 `NOT_A_MANAGER`. Keeps the user's sessions. See [Manager permissions](#manager-permissions) |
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
- When the refresh fails, the app switches to signed-out state.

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
