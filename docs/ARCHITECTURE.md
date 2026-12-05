# Architecture

## Backend (`backend/`)

CommonJS, Express 5. Async errors thrown in handlers reach the error
middleware automatically.

```text
src/
  server.js        Process entry: connect DB, listen, graceful shutdown
  app.js           createApp(): middleware, routes, error handling (used by tests)
  config/          env.js (Zod-validated config), db.js (Mongoose connection, replica set check)
  routes/          HTTP method + path + middleware + controller
  controllers/     Read validated input, call services, choose status codes
  services/        Business rules and database work (no req/res)
  models/          Mongoose schemas and public serializers
  validators/      Zod request schemas (shared pieces in common.validators.js)
  middleware/      authenticate, validate, rate limiters, origin check, errors
  lib/             errors, tokens, cookies, logger, pagination, search
  emails/          Email templates (HTML-escaped)
```

Request flow:

```text
route -> rate limit -> validate (Zod) -> authenticate -> controller -> service -> model
                                                                  \-> AppError -> errorHandler
```

Conventions:

- Throw `AppError` (see `lib/errors.js`) for expected failures. Unknown
  errors become a generic 500 and are logged with the request id.
- Validated input is on `req.validated.{body,params,query}`. Schemas are
  `.strict()`, so unknown fields (for example `role`) are rejected.
- Never return Mongoose documents directly. Use serializers such as
  `toPublicUser` and `toPublicSession`.
- Configuration comes only from `config/env.js`. Do not read `process.env`
  elsewhere.
- MongoDB always runs as a replica set (development, tests, and E2E use a
  single node), so services can use multi-document transactions.
  `connectDatabase` refuses to start against a standalone server.

## Frontend (`frontend/`)

ES modules, React 19, Vite. Path alias `@/` -> `src/`.

```text
src/
  main.jsx            Providers (QueryClientProvider, Router, AuthProvider)
  App.jsx             Route table
  pages/              One component per route
  features/auth/      AuthProvider, useAuth, route guards, roles, sessions hook and list
  features/staff/     Staff management: TanStack hooks, stats, table, dialogs
  components/ui/      shadcn/ui primitives (Button, Input, Card, Alert, ...)
  components/form/    FormField, PasswordInput, SubmitButton, FormAlert
  components/layout/  AuthLayout, AppLayout, Logo, ThemeToggle
  services/           API calls per domain (auth, profile, staff)
  lib/                api-client (fetch + refresh), query-client, query-string, validation, utils (cn)
  hooks/              Generic hooks (useFormState)
  test/               Jest setup, fetch mock, render helpers
```

Data fetching: TanStack Query on top of the existing services (see
`rules/scoped/tanstack-query.md`).

```text
component -> features/<x>/use-<x>.js (useQuery / useMutation)
          -> services/<x>.service.js -> lib/api-client.js (fetch) -> API
```

- `lib/query-client.js` creates the app's one `QueryClient`. Queries are not
  retried after a 4xx `ApiError` and at most twice otherwise. There is no
  global `staleTime`; set it per query.
- Query keys live next to their hooks (for example `['staff', 'list', params]`).
  A mutation invalidates only its feature's keys, or updates the cache
  directly when the response is authoritative (revoking a session).
- `AuthProvider` sits inside `QueryClientProvider` and clears the cache on sign
  out, sign out everywhere, and session expiry, so one user's data never shows
  for the next.
- Sign in, session restore, and the profile forms call services directly,
  because they update the auth context rather than cached server data.
- Axios is not installed. `apiRequest` handles the base URL, the bearer token,
  and one refresh-and-retry on 401.

Forms: controlled inputs with `useFormState`, client validation in
`lib/validation.js` that mirrors the backend rules, and server field errors
mapped back with `fieldErrorsFromApi`.

## E2E (`e2e/`)

Playwright starts the API with an in-memory MongoDB replica set
(`backend/scripts/start-e2e.js`) on port 5191 and the Vite dev server on
port 5190, then runs browser tests against them.
