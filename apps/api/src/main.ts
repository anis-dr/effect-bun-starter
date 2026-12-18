import * as Cloudflare from "@alchemy.run/cloudflare";
import * as SQL from "@alchemy.run/sql/Postgres";
import { Auth } from "@effect-bun-starter/auth";
import { Database } from "@effect-bun-starter/database";
import { workerTelemetryLayer } from "@effect-bun-starter/domain/worker-telemetry";
import { Telemetry } from "alchemy";
import { Effect, Layer } from "effect";
import { SecureRandom } from "effect/crypto";

import { apiHandler } from "./api.js";
import { bucketLayer, emailLayer, imagesLayer } from "./cloudflare-adapters.js";
import {
  DatabaseHyperdrive,
  Email,
  hostingConfig,
  originsConfig,
  senderConfig,
  telemetryBindings,
  Uploads,
} from "./resources.js";
import { workerDefaults } from "./worker-defaults.js";

export default class Api extends Cloudflare.Worker<Api>()(
  "Api",
  Effect.gen(function* apiProps() {
    const { api: hosting } = yield* hostingConfig;
    return {
      ...hosting,
      main: import.meta.url,
      env: yield* telemetryBindings,
      ...workerDefaults,
    };
  }),
  Effect.gen(function* api() {
    const origins = yield* originsConfig;
    const from = yield* senderConfig;
    const database = yield* Cloudflare.Hyperdrive.Connect(
      yield* DatabaseHyperdrive
    );
    const bucket = yield* Cloudflare.R2.ReadWriteBucket(Uploads);
    const images = yield* Cloudflare.Images.Images();
    const email = yield* Cloudflare.Email.Send(Email);

    // Hyperdrive can switch sessions between transactions.
    const databaseLayer = Database.layerClient.pipe(
      Layer.provide(
        SQL.PostgresLayer({ prepare: false, url: database.connectionString })
      )
    );
    const authLayer = Auth.layer(origins, database.connectionString).pipe(
      Layer.provide(emailLayer(email, from))
    );
    const servicesLayer = Layer.mergeAll(
      authLayer,
      databaseLayer,
      imagesLayer(images),
      bucketLayer(bucket, origins.api),
      SecureRandom.layerWebCrypto
    );
    const fetch = yield* apiHandler(origins.web, servicesLayer);
    return { fetch };
  }).pipe(
    Effect.orDie,
    Effect.provide(
      Layer.mergeAll(
        Telemetry.layer(workerTelemetryLayer("api")),
        Cloudflare.Hyperdrive.ConnectBinding,
        Cloudflare.R2.ReadWriteBucketBinding,
        Cloudflare.Images.ImagesBinding,
        Cloudflare.Email.SendBinding
      )
    )
  )
) {}
