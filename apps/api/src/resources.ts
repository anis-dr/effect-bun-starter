import * as Cloudflare from "@alchemy.run/cloudflare";
import {
  localOriginsConfig,
  productionOriginsConfig,
} from "@effect-bun-starter/auth";
import { ALCHEMY_DEV } from "alchemy";
import * as Output from "alchemy/Output";
import { Boolean, Config, Effect, Option, Redacted, Schema } from "effect";

export const originsConfig = Effect.gen(function* originsConfig() {
  if (yield* ALCHEMY_DEV) return yield* localOriginsConfig;
  return yield* productionOriginsConfig;
});

export const hostingConfig = Effect.gen(function* hostingConfig() {
  const site = yield* originsConfig;
  if ("domain" in site)
    return {
      api: { domain: new URL(site.api).hostname, workersDev: false },
      web: { domain: site.domain, workersDev: false },
    };
  return {
    api: { dev: { port: site.apiPort, strictPort: true } },
    web: { dev: { port: site.webPort, strictPort: true } },
  };
});

export class DatabaseConfigError extends Schema.TaggedError<DatabaseConfigError>()(
  "DatabaseConfigError",
  { message: Schema.String }
) {}

/** Parse the origin at the infrastructure boundary. Neither the origin
 * password nor the direct connection string belongs in a Worker binding. */
export const databaseOrigin = Effect.fn("Resources.databaseOrigin")(function* (
  dev: boolean
) {
  const value = yield* devDatabaseConfig(dev);
  const invalid = () =>
    new DatabaseConfigError({
      message:
        "Expected a PostgreSQL URL with credentials and one database. Use loopback only in development.",
    });
  const parsed = yield* Effect.try({
    try: () => {
      const url = new URL(Redacted.value(value));
      const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      if (
        !["postgres:", "postgresql:"].includes(url.protocol) ||
        local !== dev ||
        !url.username ||
        !url.password ||
        !/^\/[^/]+$/u.test(url.pathname) ||
        url.search ||
        url.hash
      )
        return Option.none();
      return Option.some({
        scheme: "postgres",
        host: url.hostname,
        port: Number(url.port || 5432),
        database: decodeURIComponent(url.pathname.slice(1)),
        user: decodeURIComponent(url.username),
        password: Redacted.make(decodeURIComponent(url.password)),
      } satisfies Cloudflare.Hyperdrive.PublicOrigin);
    },
    catch: invalid,
  });
  return yield* parsed.pipe(Effect.fromOption(invalid));
});

function devDatabaseConfig(dev: boolean) {
  if (dev) return Config.Redacted("DATABASE_URL");
  return Config.Redacted("PRODUCTION_DATABASE_URL");
}

// A developer's local account must never gain production privileges.
export const superadminEmailConfig = Effect.gen(
  function* superadminEmailConfig() {
    if (yield* ALCHEMY_DEV)
      return yield* Config.option(Config.String("SUPERADMIN_EMAIL"));
    return yield* Config.option(Config.String("PRODUCTION_SUPERADMIN_EMAIL"));
  }
).pipe(
  Effect.map(Option.map((email) => email.trim().toLowerCase())),
  Effect.map(Option.filter((email) => email.length > 0))
);

export const senderConfig = Effect.gen(function* senderConfig() {
  if (yield* ALCHEMY_DEV) return "no-reply@example.com";
  return yield* Config.schema(
    Schema.String.check(Schema.isPattern(/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/u)),
    "PRODUCTION_EMAIL_FROM"
  );
});

export const DatabaseHyperdrive = Cloudflare.Hyperdrive.Connection(
  "Database",
  Effect.gen(function* hyperdrive() {
    const dev = yield* ALCHEMY_DEV;
    // Nested resource inputs resolve in the stack. Yielding the URL during
    // Worker initialization would also bind the direct password to the Worker.
    const origin = databaseOrigin(dev).pipe(Effect.orDie, Output.fromEffect);
    const caching = { disabled: true };
    if (dev)
      return {
        origin,
        caching,
        dev: Output.map(
          origin,
          (settings) =>
            ({
              ...settings,
              sslmode: "disable",
            }) satisfies Cloudflare.Hyperdrive.DevOrigin
        ),
      };
    return {
      origin,
      caching,
      mtls: { sslmode: "verify-full" } satisfies Cloudflare.Hyperdrive.Mtls,
    };
  }).pipe(Effect.orDie)
);

export const Uploads = Cloudflare.R2.Bucket("Uploads");
export const Email = Cloudflare.Email.SendEmail("Email");

// No automatic collection. The browser can send to a separate public
// collector, never to the credentialed Worker destination.
const setting = (dev: boolean, key: string) =>
  Boolean.match(dev, { onTrue: () => key, onFalse: () => `PRODUCTION_${key}` });

const collector = Effect.fn("Resources.collector")(function* (
  dev: boolean,
  key: string
) {
  const configured = yield* Config.option(Config.URL(setting(dev, key)));
  if (Option.isNone(configured)) return Option.none<string>();
  const url = configured.value;
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const valid = Boolean.match(dev, {
    onTrue: () => loopback && ["http:", "https:"].includes(url.protocol),
    onFalse: () => !loopback && url.protocol === "https:",
  });
  if (!valid || url.username || url.password || url.hash || url.search)
    return yield* Effect.die(
      "Use a loopback collector locally or HTTPS in production without credentials or query parameters"
    );
  return Option.some(url.href);
});

export const telemetryBindings = Effect.gen(function* telemetryBindings() {
  const dev = yield* ALCHEMY_DEV;
  const endpoint = yield* collector(dev, "TELEMETRY_ENDPOINT");
  const version = yield* Boolean.match(dev, {
    onTrue: () => Effect.succeed("local"),
    onFalse: () =>
      Config.schema(
        Schema.String.check(
          Schema.isPattern(/^(?:[0-9a-f]{7,40}|[0-9]+\.[0-9]+\.[0-9]+)$/u)
        ),
        "PRODUCTION_VERSION"
      ),
  });
  const identity = {
    TELEMETRY_ENVIRONMENT: Boolean.match(dev, {
      onTrue: () => "development",
      onFalse: () => "production",
    }),
    TELEMETRY_VERSION: version,
  };
  if (Option.isNone(endpoint)) return identity;
  const credentials = yield* Config.option(
    Config.Redacted(setting(dev, "TELEMETRY_AUTHORIZATION"))
  );
  const bindings = { ...identity, TELEMETRY_ENDPOINT: endpoint.value };
  return Option.match(credentials, {
    onNone: () => bindings,
    onSome: (secret) => ({ ...bindings, TELEMETRY_AUTHORIZATION: secret }),
  });
});

export const browserTraceBinding = Effect.gen(function* browserTraceBinding() {
  const dev = yield* ALCHEMY_DEV;
  const url = yield* collector(dev, "BROWSER_TRACE_URL");
  return Option.match(url, {
    onNone: () => ({}),
    onSome: (value) => ({ VITE_BROWSER_TRACE_URL: value }),
  });
});
