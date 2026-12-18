import { SafeSpanProcessor } from "@effect-bun-starter/domain/telemetry";
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { NodeSDK } from "@opentelemetry/sdk-node";
import {
  ATTR_DEPLOYMENT_ENVIRONMENT_NAME,
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_NAMESPACE,
  ATTR_SERVICE_VERSION,
} from "@opentelemetry/semantic-conventions";
import { Config, Effect, Option } from "effect";

declare global {
  var __effectBunStarterWebOtelSdk: Option.Option<NodeSDK>;
}

if (!("__effectBunStarterWebOtelSdk" in globalThis)) {
  globalThis.__effectBunStarterWebOtelSdk = Option.none();
}

if (Option.isNone(globalThis.__effectBunStarterWebOtelSdk)) {
  const otlpEndpoint = Effect.runSync(
    Config.String("OTEL_EXPORTER_OTLP_ENDPOINT").pipe(
      Config.withDefault("http://127.0.0.1:27686")
    )
  ).replace(/\/$/, "");
  const deploymentEnvironment = Effect.runSync(
    Config.String("OTEL_DEPLOYMENT_ENVIRONMENT").pipe(
      Config.withDefault("development")
    )
  );
  const serviceVersion = Effect.runSync(
    Config.String("OTEL_SERVICE_VERSION").pipe(Config.withDefault("0.0.0"))
  );
  const otlpTraceUrl = `${otlpEndpoint}/v1/traces`;
  const otlpTraceEndpoint = new URL(otlpTraceUrl);

  const sdk = new NodeSDK({
    instrumentations: [
      getNodeAutoInstrumentations({
        "@opentelemetry/instrumentation-http": {
          disableIncomingRequestInstrumentation: true,
          ignoreOutgoingRequestHook: (request) =>
            request.path === otlpTraceEndpoint.pathname &&
            request.host === otlpTraceEndpoint.host,
        },
        "@opentelemetry/instrumentation-undici": {
          ignoreRequestHook: (request) =>
            new URL(request.path, request.origin).pathname ===
              otlpTraceEndpoint.pathname &&
            request.origin === otlpTraceEndpoint.origin,
        },
      }),
    ],
    logRecordProcessors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url: `${otlpEndpoint}/v1/logs`,
        }),
      }),
    ],
    resource: resourceFromAttributes({
      [ATTR_DEPLOYMENT_ENVIRONMENT_NAME]: deploymentEnvironment,
      [ATTR_SERVICE_NAME]: "effect-bun-starter-web",
      [ATTR_SERVICE_NAMESPACE]: "effect-bun-starter",
      [ATTR_SERVICE_VERSION]: serviceVersion,
    }),
    spanProcessors: [
      new SafeSpanProcessor(new OTLPTraceExporter({ url: otlpTraceUrl })),
    ],
  });

  globalThis.__effectBunStarterWebOtelSdk = Option.some(sdk);
  sdk.start();
}
