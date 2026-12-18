import { trustedOriginConfig } from "@effect-bun-starter/auth";
import { Database } from "@effect-bun-starter/database";
import { SafeSpanProcessor } from "@effect-bun-starter/domain/telemetry";
import { Mailer } from "@effect-bun-starter/email";
import * as NodeSdk from "@effect/opentelemetry/NodeSdk";
import { BunHttpServer, BunRuntime, BunServices } from "@effect/platform-bun";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { BatchLogRecordProcessor } from "@opentelemetry/sdk-logs";
import {
  ATTR_DEPLOYMENT_ENVIRONMENT_NAME,
  ATTR_SERVICE_NAMESPACE,
} from "@opentelemetry/semantic-conventions";
import { Config, Effect, Layer } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpRouter } from "effect/http";

import { appLayer } from "./api.js";
import { FileStorage, uploadsRouteLayer } from "./file-storage.js";
import { ImageProcessor } from "./image-processor.js";
import { requestLogger } from "./request-logger.js";

const httpLayer = appLayer.pipe(
  // The web app's origin, the same one better-auth trusts.
  Layer.provide(
    Layer.unwrap(
      Effect.map(trustedOriginConfig, (origin) =>
        HttpRouter.cors({
          allowedMethods: ["DELETE", "GET", "OPTIONS", "POST", "PUT"],
          credentials: true,
          allowedOrigins: [origin],
        })
      )
    )
  ),
  Layer.provide(uploadsRouteLayer)
);

const fileStorageLayer = FileStorage.layerConfig.pipe(
  Layer.provide(BunServices.layer)
);

const observabilityLayer = NodeSdk.layer(
  Effect.gen(function* observabilityConfig() {
    const otlpEndpoint = yield* Config.String(
      "OTEL_EXPORTER_OTLP_ENDPOINT"
    ).pipe(Config.withDefault("http://127.0.0.1:27686"));
    const deploymentEnvironment = yield* Config.String(
      "OTEL_DEPLOYMENT_ENVIRONMENT"
    ).pipe(Config.withDefault("development"));
    const serviceVersion = yield* Config.String("OTEL_SERVICE_VERSION").pipe(
      Config.withDefault("0.0.0")
    );
    const otlpBaseUrl = otlpEndpoint.replace(/\/$/, "");

    return {
      logRecordProcessor: [
        new BatchLogRecordProcessor({
          exporter: new OTLPLogExporter({
            url: `${otlpBaseUrl}/v1/logs`,
          }),
        }),
      ],
      resource: {
        attributes: {
          [ATTR_DEPLOYMENT_ENVIRONMENT_NAME]: deploymentEnvironment,
          [ATTR_SERVICE_NAMESPACE]: "effect-bun-starter",
        },
        serviceName: "effect-bun-starter-api",
        serviceVersion,
      },
      spanProcessor: new SafeSpanProcessor(
        new OTLPTraceExporter({ url: `${otlpBaseUrl}/v1/traces` })
      ),
    };
  })
);

const main = Effect.gen(function* main() {
  const port = yield* Config.Port("PORT").pipe(Config.withDefault(3002));

  return yield* HttpRouter.serve(httpLayer, {
    disableLogger: true,
    middleware: requestLogger,
  }).pipe(
    // Bun refuses larger bodies before they are read; the image endpoint
    // answers its own, smaller limit (`maxImageBytes`) with a typed error.
    Layer.provide(
      BunHttpServer.layer({ maxRequestBodySize: 6 * 1024 * 1024, port })
    ),
    Layer.provide(Database.layer),
    Layer.provide(SecureRandom.layerWebCrypto),
    Layer.provide(Mailer.layerConfig),
    Layer.provide(fileStorageLayer),
    Layer.provide(ImageProcessor.layerBun),
    Layer.provide(observabilityLayer),
    Layer.launch
  );
});

BunRuntime.runMain(main);
