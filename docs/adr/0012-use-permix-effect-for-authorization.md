# Use Permix's Effect Integration for Authorization

Permissions are declared with [Permix](https://permix.letstri.dev) and checked through `permix/effect`, so rules are typed by resource and action and checks run as Effect services. `packages/domain/src/permissions.ts` holds the catalog (`Permissions`), each role's rules (`rolePermissions`) and `allow(action)`, which fails with `Forbidden` (403). The `Authentication` middleware resolves the signed-in account's role and provides a fresh Permix holding that role's rules for every request, so no request sees another's rules.

Roles: `superadmin` is the account whose email equals `SUPERADMIN_EMAIL` (configuration, not a row), `admin` is an account with a row in `admins`, appointed by the superadmin, and `member` is every other signed-in account.

## Considered Options

- **Permix core behind a local `Context.Service`**: works unpatched, but re-implements the adapter's layers and helpers in this repo.
- **Plain `Effect.fn` policy functions**: no dependency, but no typed resource/action catalog to share with the web app.
- **PostgreSQL row-level security**: enforces row visibility in the database, but needs a transaction per request, a non-owner role, and privileged paths for cross-account queries.

## Consequences

- Permix checks individual actions and objects; it does not filter queries. Ownership filters (a row belongs to the signed-in account) stay in the SQL.
