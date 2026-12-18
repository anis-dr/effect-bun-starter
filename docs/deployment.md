# Deploy the two Workers

[The stack](../alchemy.run.ts) defines the API Worker, the TanStack Start Worker and the API bindings. Use a distinct stack name for each application before its first deployment. Keep that name and stage stable afterwards. Alchemy uses them to look up state, including the generated Better Auth signing secret.

## Local checks

Run the [quick start](../README.md#quick-start) and [verification commands](../README.md#verify-the-project) on a development database. CI runs the HTTP smoke check with local PostgreSQL, local Alchemy state, simulated mail, R2 and Images. After the regular Vite build, `bun run check:web-worker` runs Alchemy’s Cloudflare bundler with example inputs and checks the stylesheet linked by the server. This local check builds the artifact without selecting a state backend.

> [!WARNING] Only use `alchemy dev` for local development. Even a plan or dry run with Cloudflare state can provision state resources. CI has no deployment step. Run the production commands below only during an approved deployment.

## Before deployment

1. Prepare a Cloudflare account with Workers, R2, Hyperdrive, Images and Email Sending available. Verify the sending domain. Choose a domain in an active zone you control and reserve both the domain and its `api` subdomain for the Workers. Check for existing routes and records before attaching them.
2. Choose a cookie domain where you trust **every subdomain**. For `example.com`, the web origin is `https://example.com` and the API is `https://api.example.com`. The API accepts credentialed browser requests from the web origin. Both hosts need the secure session cookie so Start can forward it during SSR. Public suffixes and unrelated domains cannot support this arrangement. The stack disables Workers development URLs in production.
3. Prepare a reachable PostgreSQL 18 database with UTF-8 locale and a trusted TLS certificate matching the database hostname. The migration role needs permission to install `unaccent` and `pg_trgm` or have them installed already. Give the application role access to the migrated tables. Hyperdrive verifies the origin certificate and hostname and disables query caching. API queries and Better Auth use the Hyperdrive connection binding.
4. Use a clean deployment environment and a protected Alchemy profile for the intended Cloudflare account. For automated credentials supply `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` through a secret manager. Scope access to the required account, zone, Workers, bindings and state. Restrict access to state and deployment logs.

Supply the following Alchemy inputs in the environment or a private, ignored `.env.production` file. Do not put secrets in `VITE_*` variables. Alchemy supplies the public API URL to the web build.

| Input | Use |
| --- | --- |
| `PRODUCTION_DOMAIN` | Required lowercase domain without scheme, port or path |
| `PRODUCTION_DATABASE_URL` | Required direct PostgreSQL URL with user, password, host and database, optionally a port. Percent-encode special characters in credentials. Omit query parameters and fragments |
| `PRODUCTION_EMAIL_FROM` | Required plain address on the verified sending domain |
| `PRODUCTION_SUPERADMIN_EMAIL` | Optional. Only this verified account can appoint or remove admins. The development `SUPERADMIN_EMAIL` has no effect in production |
| `APP_NAME` | Optional product name for verification and password-reset emails |
| `PRODUCTION_TELEMETRY_ENDPOINT` | Optional HTTPS OTLP/HTTP collector base URL for server traces and logs |
| `PRODUCTION_TELEMETRY_AUTHORIZATION` | Optional Authorization header bound as a Worker secret |
| `PRODUCTION_BROWSER_TRACE_URL` | Optional public HTTPS trace ingestion URL including `/v1/traces` |

## Release

Back up the database and review the committed migrations first. Set `MIGRATION_DATABASE_URL` in the deployment shell to a direct, TLS-verified PostgreSQL URL with migration privileges. Apply compatible migrations before switching the Workers. Drizzle owns the schema, including Better Auth tables.

```bash
DATABASE_URL="${MIGRATION_DATABASE_URL:?Set the migration connection string}" bun run --cwd packages/database db:migrate
ALCHEMY_TELEMETRY_DISABLED=1 bunx alchemy deploy --stage production --env-file .env.production
```

Review the target account, domains, resource names and proposed changes before approving. If all inputs come from the environment, use `--env-file /dev/null` on Unix. The stack requires an explicit production stage and validates the domain, sender and database before selecting Cloudflare state.

Verify `/health` on the API and `/en` and `/fr` on the web host. Check session continuity after reload, verification and reset mail delivery, role enforcement and avatar replacement using a controlled test account. A rollback should redeploy the previous compatible revision against the same state. Handle schema reversals separately. Moving hosts or importing data from the old filesystem requires copying existing files into R2 and updating stored avatar URLs.

## Telemetry

Both Workers record the service, method and final response status. Automatic invocation events and native traces are disabled because they can include request URLs. Application logs omit credentials, headers, query parameters, SQL and raw errors. The local mail simulator prints delivery metadata and saves message bodies under `.alchemy/local/email/`. Use test addresses and keep the directory private.

Export is opt-in. The API and Start use request-scoped Effect exporters. They send OTLP/HTTP JSON to `/v1/traces` and `/v1/logs` under the configured base URL and flush in the request’s background lifetime. The Workers retain operation names, timing, trace context, response status and selected failure diagnostics. Only use the inputs in the table above. Alchemy can auto-enable a second exporter when standard `OTEL_EXPORTER_OTLP_*` bindings are present, bypassing the application’s filtering.

Browser tracing uses a separate, public endpoint that accepts browser requests from your web origin. Configure CORS and rate limiting there. Its URL is embedded in the client bundle and must contain no credentials. Browser spans omit queries, link credentials, headers and exception details. The server authorization header stays with the Workers. There is no public proxy to the authenticated collector.

For a local collector, set `TELEMETRY_ENDPOINT=http://127.0.0.1:4318` in `.env`. Optionally set `BROWSER_TRACE_URL=http://127.0.0.1:4318/v1/traces` if the collector allows the local web origin. Development accepts only loopback collectors. Production requires HTTPS. Omit URL credentials, query parameters and fragments in either environment.
