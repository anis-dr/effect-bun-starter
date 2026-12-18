import { assert, layer } from "@effect/vitest";
import { ConfigProvider, Effect } from "effect";

import {
  localOriginsConfig,
  productionOriginsConfig,
} from "../src/auth-config.js";

const configLayer = (env: Record<string, string>) =>
  ConfigProvider.layer(ConfigProvider.fromUnknown(env));

layer(configLayer({ PORT: "4100", WEB_PORT: "4200" }))((it) => {
  it.effect(
    "keeps cookies host-only on local ports and requires an explicit production domain",
    () =>
      Effect.gen(function* () {
        const origins = yield* localOriginsConfig;
        assert.strictEqual(origins.api, "http://localhost:4100");
        assert.strictEqual(origins.web, "http://localhost:4200");
        assert.deepStrictEqual(origins.cookies, { enabled: false });
        const error = yield* Effect.flip(productionOriginsConfig);
        assert.strictEqual(error._tag, "ConfigError");
      })
  );
});
layer(configLayer({ PRODUCTION_DOMAIN: "example.com" }))((it) => {
  it.effect("scopes production cookies to the shared web domain", () =>
    Effect.gen(function* () {
      const origins = yield* productionOriginsConfig;
      assert.strictEqual(origins.api, "https://api.example.com");
      assert.strictEqual(origins.web, "https://example.com");
      assert.deepStrictEqual(origins.cookies, {
        domain: "example.com",
        enabled: true,
      });
    })
  );
});
layer(configLayer({ PRODUCTION_DOMAIN: "https://example.com/path" }))((it) => {
  it.effect("refuses a URL as a cookie domain", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(productionOriginsConfig);
      assert.strictEqual(error._tag, "ConfigError");
    })
  );
});
