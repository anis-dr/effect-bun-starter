import { assert, layer } from "@effect/vitest";
import { ConfigProvider, Effect, Option, Redacted } from "effect";

import {
  browserTraceBinding,
  databaseOrigin,
  telemetryBindings,
  originsConfig,
  senderConfig,
  superadminEmailConfig,
} from "../src/resources.js";

const configLayer = (env: Record<string, string>) =>
  ConfigProvider.layer(ConfigProvider.fromUnknown(env));

layer(
  configLayer({
    ALCHEMY_DEV: "true",
    PRODUCTION_TELEMETRY_ENDPOINT: "https://collector.example.com",
    PRODUCTION_BROWSER_TRACE_URL: "https://browser.example.com/v1/traces",
    DATABASE_URL: "postgres://local:pass@127.0.0.1:5437/test",
  })
)((it) => {
  it.effect("isolates local defaults from production", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* telemetryBindings, {
        TELEMETRY_ENVIRONMENT: "development",
        TELEMETRY_VERSION: "local",
      });
      assert.deepStrictEqual(yield* browserTraceBinding, {});
      const db = yield* databaseOrigin(true);
      assert.strictEqual(db.port, 5437);
      assert.strictEqual(db.database, "test");
      assert.strictEqual(yield* senderConfig, "no-reply@example.com");
      assert.strictEqual((yield* originsConfig).web, "http://localhost:3000");
      const missing = yield* Effect.flip(databaseOrigin(false));
      assert.strictEqual(missing._tag, "ConfigError");
    })
  );
});
layer(
  configLayer({
    DATABASE_URL: "postgres://a:b@db.example.com/store",
    SUPERADMIN_EMAIL: "local@example.com",
    PRODUCTION_DATABASE_URL: "postgres://a:b@localhost/store",
  })
)((it) => {
  it.effect("rejects remote development and local production origins", () =>
    Effect.gen(function* () {
      assert.isTrue(Option.isNone(yield* superadminEmailConfig));
      for (const dev of [true, false]) {
        const invalid = yield* Effect.flip(databaseOrigin(dev));
        assert.strictEqual(invalid._tag, "DatabaseConfigError");
      }
      assert.strictEqual(
        (yield* Effect.flip(senderConfig))._tag,
        "ConfigError"
      );
      assert.strictEqual(
        (yield* Effect.flip(originsConfig))._tag,
        "ConfigError"
      );
    })
  );
});
layer(
  configLayer({
    PRODUCTION_DATABASE_URL: "postgresql://a%40b:p%2Fss@db.example.com/store",
    PRODUCTION_DOMAIN: "example.com",
    PRODUCTION_EMAIL_FROM: "mail@example.com",
    PRODUCTION_SUPERADMIN_EMAIL: "Owner@example.com",
  })
)((it) => {
  it.effect("decodes production credentials and retains redaction", () =>
    Effect.gen(function* () {
      const db = yield* databaseOrigin(false);
      assert.deepStrictEqual(
        yield* superadminEmailConfig,
        Option.some("owner@example.com")
      );
      assert.strictEqual(db.user, "a@b");
      assert.strictEqual(Redacted.value(db.password), "p/ss");
      assert.strictEqual(db.port, 5432);
      assert.strictEqual((yield* originsConfig).api, "https://api.example.com");
      assert.strictEqual(yield* senderConfig, "mail@example.com");
    })
  );
});

layer(
  configLayer({
    TELEMETRY_ENDPOINT: "http://localhost:4318",
    PRODUCTION_TELEMETRY_ENDPOINT: "https://collector.example.com",
    PRODUCTION_VERSION: "1.2.3",
    PRODUCTION_TELEMETRY_AUTHORIZATION: "Bearer example",
    PRODUCTION_BROWSER_TRACE_URL: "https://browser.example.com/v1/traces",
  })
)((it) => {
  it.effect("keeps server credentials out of browser bindings", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* browserTraceBinding, {
        VITE_BROWSER_TRACE_URL: "https://browser.example.com/v1/traces",
      });
      const bindings = yield* telemetryBindings;
      assert.strictEqual(bindings.TELEMETRY_VERSION, "1.2.3");
      assert.strictEqual(bindings.TELEMETRY_ENVIRONMENT, "production");
      assert("TELEMETRY_ENDPOINT" in bindings);
      assert("TELEMETRY_AUTHORIZATION" in bindings);
      assert.strictEqual(
        bindings.TELEMETRY_ENDPOINT,
        "https://collector.example.com/"
      );
      assert.isTrue(Redacted.isRedacted(bindings.TELEMETRY_AUTHORIZATION));
    })
  );
});
