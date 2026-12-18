# Effect Bun Starter

A full-stack TypeScript monorepo starter built around Bun and Effect v4. It includes a typed HTTP API, TanStack Start web app, PostgreSQL persistence, Better Auth, two Cloudflare Workers managed by Alchemy, shared UI and domain packages, and repository-wide verification through Turborepo.

The repository is a GitHub template: create a new project from it, rename the starter identifiers, and replace the example resource (stores) with your first domain feature. Accounts, roles, email, uploads, search, languages and theming are already wired, so a new project starts on its own features.

## Use this template

Create a repository in GitHub with [Use this template](https://github.com/new?template_name=effect-bun-starter&template_owner=anis-dr), or use the GitHub CLI:

```bash
gh repo create my-app \
  --template anis-dr/effect-bun-starter \
  --private \
  --clone
cd my-app
```

## Prerequisites

- [Bun](https://bun.sh/) 1.4.2 or a compatible release
- [Node.js](https://nodejs.org/) 24.15 or newer in the 24.x line for lint and tests (see [`.nvmrc`](.nvmrc))
- [Docker](https://docs.docker.com/get-docker/) with Docker Compose, or PostgreSQL 18 on loopback with a UTF-8 database and support for `unaccent` and `pg_trgm`

## Quick start

Run these commands in a new checkout. Local development needs no Cloudflare account, API keys or email service.

```bash
cp .env.example .env
bun install --frozen-lockfile
bun run db:up
bun run --cwd packages/database db:migrate
bun run dev
```

Alchemy starts two local Workers. Open [the English store list](http://localhost:3000/en) or [the French store list](http://localhost:3000/fr). The API serves [health](http://localhost:3002/health) and [stores](http://localhost:3002/stores). PostgreSQL listens on port 5437. Stop Alchemy with Ctrl+C and stop the database with `docker compose stop database`.

To try admin actions, set `SUPERADMIN_EMAIL` in `.env` before starting Alchemy. [Sign up](http://localhost:3000/en/sign-in?mode=signUp) with that address. Open the verification link from the newest file in `.alchemy/local/email/text/`. Until verification, the account has member access. A verified superadmin can create stores and appoint other verified accounts as admins.

Alchemy captures verification and password-reset mail locally. Its development console shows mail metadata and the capture path. Keep `.alchemy/` and `.scratchpad/` private. They can contain working links, state, credentials and uploaded data. Preview templates separately with `bun run email:dev` on port 3005.

## What's included

- **Example resource:** stores, from table to page. The home page lists and searches them on the server; admins create them in the admin area.
- **Accounts:** sign in, create an account, forgot and reset password on [Better Auth](https://www.better-auth.com/); the header shows the signed-in account, read on the server, with its avatar. An account page uploads or removes the avatar and signs out.
- **Roles:** `member`, `admin` and `superadmin` (the verified account selected for the current environment), checked with [Permix](https://permix.letstri.dev/) on every API action ([ADR 0012](docs/adr/0012-use-permix-effect-for-authorization.md)). The admin area creates stores; the superadmin also appoints and removes admins; members get an access-denied page.
- **Email:** Cloudflare Email Sending through `Mailer` and localized React Email templates for verification and password resets.
- **Uploads:** Cloudflare Images converts avatars to WebP and makes width variants. R2 holds the bytes, PostgreSQL tracks the files, and the API serves them under `/uploads/`.
- **Search:** typo- and accent-tolerant search with `pg_trgm` and `unaccent` (`GET /stores?q=`, [ADR 0017](docs/adr/0017-search-by-folded-trigram-similarity.md)).
- **Typed IDs:** entity ids cross the API as prefixed TypeIDs (`store_…`) over UUIDv7 ([ADR 0013](docs/adr/0013-typed-prefixed-ids.md)).
- **Rendering:** public pages render on the server with their data from the route loader; signed-in areas render in the browser ([ADR 0016](docs/adr/0016-render-by-audience.md)).
- **Languages:** Paraglide messages for `/en` and `/fr`; `/` negotiates from the `locale` cookie, then Accept-Language; a language menu, `<html lang dir>`, hreflang and canonical links, and Astryx's own strings translated.
- **Styling:** Astryx 0.6.3 with its neutral theme and the StyleX compiler for `xstyle`; the styling ladder and rem sizing are in [ADR 0015](docs/adr/0015-style-through-the-astryx-ladder.md). Two Astryx patches live in `patches/`.
- **Theme:** light, dark or system, stored in a cookie and rendered on the server, so reloads don't flash.
- **Forms:** TanStack Form with Effect Schema validation, errors after blur or submit, API refusals shown on their field, and focus moved to what needs attention.
- **Security:** server functions forward the session cookie to the API and reject cross-site calls (`createCsrfMiddleware`); `?redirect=` targets must stay on the site.
- **Telemetry:** Each Worker logs one completion per request, with operation, status, timing and safe context. An optional OpenTelemetry collector receives correlated server logs and traces. Browser traces use a separate public endpoint. See [telemetry setup](docs/deployment.md#telemetry).
- **Editor:** `.zed/settings.json` runs tsgo as the primary language server and vtsls for refactors.

## Included stack

- [Bun](https://bun.sh/) for package management, migrations, tests and local tooling
- [Effect v4](https://effect.website/) for typed effects, configuration, layers, schemas, HTTP contracts, and testing
- [Turborepo](https://turbo.build/repo) for workspace task orchestration
- [TanStack Start](https://tanstack.com/start) and React 19 for the web application
- [Better Auth](https://www.better-auth.com/) with the Alchemy integration and a Drizzle adapter
- [Drizzle ORM](https://orm.drizzle.team/) and PostgreSQL 18 for persistence
- [Alchemy](https://alchemy.run/) for development, Cloudflare bindings and deployment
- TypeScript 7 with [`@effect/tsgo`](https://www.npmjs.com/package/@effect/tsgo)
- [Vitest](https://vitest.dev/) and `@effect/vitest` for tests
- [Astryx](https://github.com/facebook/astryx) with its neutral theme for accessible React UI
- OXC-based formatting and linting through Oxfmt and Ultracite

Some core dependencies currently use beta or release-candidate versions, including Drizzle ORM and Alchemy. Upgrade them deliberately and run every verification command after dependency changes.

## Workspace layout

```text
alchemy.run.ts           Stack, state selection and Worker configuration
apps/
├── api/                 Effect HTTP Worker, auth routes, bindings and handlers
└── web/                 TanStack Start Worker and browser application
packages/
├── auth/                Better Auth configuration and session service
├── database/            PostgreSQL layer, Drizzle schema, migrations, search helpers
├── domain/              Shared Effect Schema and HttpApi contracts, typed IDs, permissions
├── email/               Mailer and react-email templates
└── typescript-config/   Shared TypeScript project configurations
```

API handlers are grouped by audience under `apps/api/src/`: `public/`, `account/` and `admin/`.

The example resource (stores) is intentionally small. It demonstrates the database → domain contract → API handler → web page path, for a public page and for the admin area, and can be replaced with your first domain feature.

## Commands

Run these commands from the repository root:

| Command | Purpose |
| --- | --- |
| `bun run dev` | Start both local Workers with Alchemy |
| `bun run db:up` | Start the local PostgreSQL container and wait for health |
| `bun run email:dev` | Preview the email templates on port 3005 |
| `bun --filter @effect-bun-starter/database db:migrate` | Apply committed Drizzle migrations |
| `bun --filter @effect-bun-starter/database auth:generate` | Regenerate Better Auth tables after changing the CLI config in `packages/database/scripts/auth-cli.ts` |
| `bun --filter @effect-bun-starter/database db:generate` | Generate a migration after schema changes |
| `bun --filter @effect-bun-starter/database db:studio` | Open Drizzle Studio |
| `bun run typecheck` | Typecheck source and tests across workspaces |
| `bun run test` | Run all workspace tests |
| `bun run architecture` | Check import cycles and workspace boundaries with Fallow |
| `bun run test:quality` | Exercise the lint and architecture gates on isolated fixtures |
| `bun run lint` | Check type-aware lint rules and formatting through Ultracite |
| `bun run format` | Check formatting through Oxfmt |
| `bun run build` | Build the shared packages and check the web Vite build |
| `bun run check:web-worker` | Bundle Start with Alchemy and verify that the server references a shipped stylesheet, using example inputs and no Cloudflare state |
| `bun run --cwd apps/web i18n:check` | Compile the web catalogs and verify languages, message IDs and placeholders |
| `bun run lint:fix` | Apply supported lint fixes |
| `bun run format:fix` | Format the repository |
| `scripts/stack.sh up <name>` | Start a throwaway API and web stack on its own database and free ports |
| `scripts/stack.sh smoke <name>` | Start an isolated stack and exercise both Workers over HTTP |
| `scripts/stack.sh down <name>` | Stop that stack and drop its database |

Use a fresh name for each isolated stack. The script reads the loopback database URL from `.env`, creates a separate suffixed database, runs migrations and picks two free ports. It requires permission to create databases. Each stack gets its own Alchemy stage. Local email captures share a directory. The smoke run leaves the stack available for inspection until you run `scripts/stack.sh down <name>`, which drops that stack's database.

## Configuration

Local settings live in `.env`. Alchemy generates the Better Auth signing secret and keeps it in stage state. The web app and API derive their URLs, CORS policy, auth callbacks and cookie scope from the same settings. Use `localhost` consistently in the browser so both ports receive the session cookie.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | See `.env.example` | Loopback PostgreSQL URL with user, password, port and database, without query parameters |
| `PORT` | `3002` | API Worker port |
| `WEB_PORT` | `3000` | TanStack Start Worker port |
| `SUPERADMIN_EMAIL` | Unset | Verified account allowed to appoint and remove admins |
| `APP_NAME` | `App` | Name shown in email templates |
| `TELEMETRY_ENDPOINT` | Unset | Optional loopback OTLP/HTTP collector base URL for the two Workers |
| `TELEMETRY_AUTHORIZATION` | Unset | Optional server-only Authorization header for that collector |
| `BROWSER_TRACE_URL` | Unset | Optional public loopback trace URL ending in `/v1/traces`, with CORS enabled |

See [deployment](docs/deployment.md) for production inputs and the logging policy.

## Customize the starter

Rename these identifiers before building product features:

- Root name: `effect-bun-starter`
- Workspace scope: `@effect-bun-starter/*`
- Database name: `effect_bun_starter`
- Alchemy stack name `EffectBunStarter` in `alchemy.run.ts` before the first deployment

Find remaining occurrences with:

```bash
git grep -n -i -E 'effect-bun-starter|effect_bun_starter'
```

Update package names, imports, TypeScript configuration references, Alchemy stack name, Docker configuration, environment examples, and the lockfile together. Then run `bun install` to regenerate workspace metadata and execute the full verification suite.

Set `appName` in each `apps/web/messages/*.json` catalog and set `APP_NAME` for the emails.

Delete or replace the example resource only after its replacement covers the same database, contract, API, and web boundaries you need.

### To add a language

1. Add the locale to `apps/web/project.inlang/settings.json` and its native name to `localeNames` in `apps/web/src/lib/i18n.ts`.
2. Translate `apps/web/messages/en.json` into `apps/web/messages/<locale>.json`, keeping every key and named placeholder. Add the Astryx component strings to `apps/web/src/app/astryx-messages.ts`.
3. Add the language to `EmailLocale`, `emailLocales` and `emailCopy` in `packages/email/src/copy.ts`.
4. Extend the supported-language cases in `packages/auth/test/link-locale.test.ts`. The fallback case needs a language the app does not support.
5. Run `bun run --cwd apps/web i18n:check` and `bun run typecheck`. Request a reset from `/<locale>/forgot-password` and confirm the message in `.alchemy/local/email/text/` uses the new language and links to `/<locale>/reset-password`.

## Verify the project

Run the full gate before starting product work and before every deployment:

```bash
bun install --frozen-lockfile
bun run typecheck
bun run test
bun run lint
bun run architecture
bun run test:quality
bun run format
bun run build
bun run check:web-worker
```

Fallow checks the whole workspace. Web code can import domain contracts. Database code can also import the domain, and auth owns its dependency on the database. The reverse import would recreate a cycle. Update the zones in [`.fallowrc.jsonc`](.fallowrc.jsonc) when adding a workspace.

API, database, and auth tests require the configured PostgreSQL instance, migrated. Start it with `bun run db:up` first.

For a real HTTP check, run `scripts/stack.sh smoke verify`. It exercises both Workers, the local bindings, bilingual SSR and search, auth emails, roles, avatar replacement and deletion, and response logging. Use `scripts/stack.sh down verify` when you no longer need its database.

## Deployment

Both applications deploy as Cloudflare Workers through [the Alchemy stack](alchemy.run.ts). Read the [deployment guide](docs/deployment.md) before using a production stage. Even planning against Cloudflare state can create resources.

## Coding Standards

[`CODING_STANDARDS.md`](CODING_STANDARDS.md) lists every rule the repository follows (code, naming, web, work), one line each, with the reason and what enforces it: a lint rule, a test, or review. The name is the one `/code-review` looks for. Agent instructions live in [`AGENTS.md`](AGENTS.md).

## Architecture decisions

Reusable technical decisions live in [`docs/adr`](docs/adr):

| ADR | Decision |
| --- | --- |
| [0001](docs/adr/0001-effect-rpc-and-http-transports.md) | Typed HTTP API contracts; RPC only for controlled transports |
| [0003](docs/adr/0003-json-schema-as-schema-interop-bridge.md) | Effect Schema first; JSON Schema as the interop bridge |
| [0004](docs/adr/0004-use-drizzle-effect-postgres.md) | Drizzle over Effect PostgreSQL |
| [0005](docs/adr/0005-prefer-effect-fn-for-effectful-functions.md) | `Effect.fn` for named effectful functions |
| [0006](docs/adr/0006-use-oxc-for-linting.md) | OXC for linting |
| [0007](docs/adr/0007-use-better-auth.md) | Better Auth for authentication |
| [0008](docs/adr/0008-use-effect-config-for-env.md) | Effect `Config` for environment variables |
| [0009](docs/adr/0009-use-source-exports-with-project-references.md) | Source exports with declaration-only project references |
| [0010](docs/adr/0010-use-uuidv7-for-public-ids.md) | UUIDv7 for public database ids |
| [0011](docs/adr/0011-use-tanstack-form.md) | TanStack Form for forms |
| [0012](docs/adr/0012-use-permix-effect-for-authorization.md) | Permix for authorization |
| [0013](docs/adr/0013-typed-prefixed-ids.md) | Typed, prefixed IDs at the API edge |
| [0014](docs/adr/0014-branch-with-effect-matchers.md) | Branch with Effect matchers |
| [0015](docs/adr/0015-style-through-the-astryx-ladder.md) | Style through the Astryx ladder; size in rem and tokens |
| [0016](docs/adr/0016-render-by-audience.md) | Public pages render on the server; signed-in areas may render in the browser |
| [0017](docs/adr/0017-search-by-folded-trigram-similarity.md) | Search by folded trigram similarity in PostgreSQL |
| [0018](docs/adr/0018-name-effect-code-the-way-effect-does.md) | Name Effect code the way Effect does |
