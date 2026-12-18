import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { Effect, Layer } from "effect";

import Api from "./apps/api/src/main.ts";
import {
  databaseOrigin,
  hostingConfig,
  originsConfig,
  senderConfig,
  telemetryBindings,
  browserTraceBinding,
} from "./apps/api/src/resources.ts";
import { workerDefaults } from "./apps/api/src/worker-defaults.ts";

// Cloudflare state can bootstrap resources even during planning. Refuse
// incomplete or ambiguous deployment settings before selecting that backend.
const stateLayer = Layer.unwrap(
  Effect.gen(function* stateStore() {
    const dev = yield* Alchemy.ALCHEMY_DEV;
    const stage = yield* Alchemy.Stage;
    if (dev && stage !== "production") return Alchemy.localState();
    if (dev || stage !== "production")
      return yield* Effect.die(
        "Use alchemy dev for local work or explicitly select the production stage for deployment"
      );
    yield* originsConfig;
    yield* senderConfig;
    yield* databaseOrigin(false);
    yield* telemetryBindings;
    yield* browserTraceBinding;
    return Cloudflare.state();
  }).pipe(Effect.orDie)
);

export default Alchemy.Stack(
  "EffectBunStarter",
  {
    providers: Cloudflare.providers(),
    state: stateLayer,
  },
  Effect.gen(function* stack() {
    const site = yield* originsConfig;
    yield* Api;
    const { web: hosting } = yield* hostingConfig;
    const telemetry = yield* telemetryBindings;
    yield* Cloudflare.Website.Vite("Web", {
      ...hosting,
      ...workerDefaults,
      env: {
        VITE_API_URL: site.api,
        VITE_OTEL_SERVICE_VERSION: telemetry.TELEMETRY_VERSION,
        ...telemetry,
        ...(yield* browserTraceBinding),
      },
      rootDir: "apps/web",
    });
    return { apiUrl: site.api, webUrl: site.web };
  })
);
