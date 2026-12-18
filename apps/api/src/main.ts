import {
  redactAuthTokens,
  trustedOriginConfig,
} from "@effect-bun-starter/auth";
import { Database } from "@effect-bun-starter/database";
import { Mailer } from "@effect-bun-starter/email";
import * as NodeSdk from "@effect/opentelemetry/NodeSdk";
import { BunHttpServer, BunRuntime, BunServices } from "@effect/platform-bun";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { BatchLogRecordProcessor } from "@opentelemetry/sdk-logs";
import {
  BatchSpanProcessor,
  NoopSpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import type { Span } from "@opentelemetry/sdk-trace-base";
import {
  ATTR_DEPLOYMENT_ENVIRONMENT_NAME,
  ATTR_SERVICE_NAMESPACE,
} from "@opentelemetry/semantic-conventions";
import {
  Cause,
  Config,
  Effect,
  Exit,
  Layer,
  Match,
  Option,
  Predicate,
} from "effect";
import { SecureRandom } from "effect/crypto";
import {
  HttpMiddleware,
  HttpRouter,
  HttpServerError,
  HttpServerRequest,
} from "effect/http";

import { appLayer } from "./api.js";
import { FileStorage, uploadsRouteLayer } from "./file-storage.js";
import { ImageProcessor } from "./image-processor.js";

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

const requestLogger = HttpMiddleware.make((httpApp) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const exit = yield* Effect.exit(httpApp);
    const [response, failureCause] = exit.pipe(
      Exit.match({
        onFailure: HttpServerError.causeResponseStripped,
        onSuccess: (value) =>
          [value, Option.none()] satisfies readonly [
            typeof value,
            Option.Option<never>,
          ],
      })
    );
    const status = response.status;
    const details = Option.map(failureCause, Cause.pretty);
    const detailSuffix = Option.match(details, {
      onNone: () => "",
      onSome: (detail) => `\n${detail}`,
    });
    const message = Match.value(status).pipe(
      Match.when(
        (value) => value < 400,
        () => "Sent HTTP response"
      ),
      Match.orElse(() => `HTTP request completed with ${status}${detailSuffix}`)
    );
    const log = Match.value(status).pipe(
      Match.when(
        (value) => value >= 500,
        () => Effect.logError(message)
      ),
      Match.when(
        (value) => value >= 400,
        () => Effect.logWarning(message)
      ),
      Match.orElse(() => Effect.logInfo(message))
    );
    const requestUrl = Option.getOrElse(
      Option.fromUndefinedOr(request.url.split(/[?#]/, 1)[0]),
      () => request.url
    );

    yield* log.pipe(
      Effect.annotateLogs({
        "http.method": request.method,
        "http.url": redactAuthTokens(requestUrl),
        "http.status": status,
      })
    );

    return yield* exit;
  })
);

/** Hides link tokens in a span's string attributes while it can still be
 * written: Effect's HTTP tracer records the full URL, its query and the
 * `Location` header, and a reset or verification link carries its token in
 * one of them. */
class RedactTokensProcessor extends NoopSpanProcessor {
  onEnding(span: Span) {
    for (const [key, value] of Object.entries(span.attributes)) {
      if (Predicate.isString(value)) {
        span.setAttribute(key, redactAuthTokens(value));
      }
    }
  }
}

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
      // Order matters: redaction runs before the exporter queues the span.
      spanProcessor: [
        new RedactTokensProcessor(),
        new BatchSpanProcessor(
          new OTLPTraceExporter({ url: `${otlpBaseUrl}/v1/traces` })
        ),
      ],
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
