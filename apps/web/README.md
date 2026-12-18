# Web application

Run these commands from the repository root after `bun install --frozen-lockfile`. See the [project setup](../../README.md) for the API and database.

```bash
bun run dev
bun run --cwd apps/web i18n:check
bun run --cwd apps/web test
bun run --cwd apps/web build
```

Alchemy runs TanStack Start on a Cloudflare Worker alongside the API. See the [deployment guide](../../docs/deployment.md) for production settings.

## Where to make changes

| Directory | Responsibility |
| --- | --- |
| `src/app` | Client hydration, router, generated route tree, Start middleware and Astryx translations |
| `src/routes` | File routes, search parameters, loaders, redirects, page metadata and the root document |
| `src/features` | Store, account, admin and authentication screens and their feature-specific code |
| `src/components` | Shared Astryx controls and page layouts |
| `src/lib` | Shared form behavior, locale helpers, site paths, session types and browser API client |
| `src/server` | Server functions, request cookies, session lookup and the server API client |

Public pages load their data on the server. The store search uses a GET form before hydration and the router afterwards. The account and admin routes render in the browser and use `signedInOrSignIn` before loading private data. See [ADR 0016](../../docs/adr/0016-render-by-audience.md).

Use Astryx components and the neutral theme. Vite compiles the app’s StyleX overrides. See [ADR 0015](../../docs/adr/0015-style-through-the-astryx-ladder.md).

## Forms

Use the request codec from `@effect-bun-starter/domain` with `useFormValidation`. Submit the decoded value from TanStack Form’s `schemaOutputs` so transformations such as trimming apply to the payload. The Store example in `src/features/admin/admin-sections.tsx` shows how to return a field-specific refusal with `createValidationError`. The shared `submitForm` handler focuses the first invalid control after React renders the error.

The account forms share the API’s account email rules. Better Auth also expects a dotted domain. All password forms enforce its 128-character maximum. Sign-up and reset also require at least eight characters.

## Translations

Edit the flat JSON catalogs under `messages/`. Use the same message IDs and named placeholders in every language. Vite and Vitest compile the catalogs with Paraglide. Typed lint and typechecking run the compiler first, and `bun run --cwd apps/web i18n` refreshes editor types on demand. Generated files under `src/generated/` stay out of Git.

Pass the typed route locale explicitly, as in `m.storeCreated({ name }, { locale })`. This keeps simultaneous server renders independent. Only `/` negotiates a language from a cookie and the request headers. See the [language checklist](../../README.md#to-add-a-language) when adding another locale.
