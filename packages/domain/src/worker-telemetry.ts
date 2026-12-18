import { Config, Effect, Layer, Option, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import {
  OtlpLogger,
  type OtlpResource,
  OtlpSerialization,
  OtlpTracer,
} from "effect/observability";

// The HTTP bridge has already seen the original URL, and database errors
// can reappear as status text or events. Apply the policy at serialization,
// including spans started outside the router.
const fields = new Set([
  "http.method",
  "http.status",
  "http.request.method",
  "http.response.status_code",
  "effect.sql.method",
  "operation",
  "errorType",
  "reason",
  "retryable",
  "sqlState",
]);

const attributes = (entries: OtlpResource.KeyValue[]) =>
  entries.filter(({ key }) => fields.has(key));

const messages = new Set([
  "api.response",
  "web.response",
  "Dependency failed",
  "Authentication request failed",
  "Link email failed",
  "Image file not removed",
  "system.health",
  "system.ping",
]);

const sanitize = (
  json: OtlpSerialization.OtlpSerialization["Service"]
): OtlpSerialization.OtlpSerialization["Service"] => ({
  metrics: json.metrics,
  logs: ({ resourceLogs }) =>
    json.logs({
      resourceLogs: resourceLogs.map((resource) => ({
        ...resource,
        scopeLogs: resource.scopeLogs.map((scope) => ({
          ...scope,
          logRecords: (scope.logRecords ?? [])
            .filter((log) => messages.has(log.body?.stringValue ?? ""))
            .map((log) => ({ ...log, attributes: attributes(log.attributes) })),
        })),
      })),
    }),
  traces: ({ resourceSpans }) =>
    json.traces({
      resourceSpans: resourceSpans.map((resource) => ({
        ...resource,
        scopeSpans: resource.scopeSpans.map((scope) => ({
          ...scope,
          spans: scope.spans.map((span) => ({
            ...span,
            name: operationName(span.name),
            attributes: attributes(span.attributes),
            status: { code: span.status.code },
            events: [],
            links: [],
          })),
        })),
      })),
    }),
});

// Keep named Effect operations and HTTP verbs. Driver spans sometimes
// use the database name or the complete statement as their name.
function operationName(name: string) {
  if (
    /^(?:[A-Za-z]+\.[A-Za-z]+|GET|POST|PUT|DELETE|HEAD|OPTIONS|PATCH)$/u.test(
      name
    )
  )
    return name;
  return "operation";
}

export const exporterLayer = (
  service: "api" | "web",
  endpoint: string,
  authorization: Option.Option<Redacted.Redacted<string>>
) => {
  const base = endpoint.replace(/\/+$/u, "");
  const headers = Option.match(authorization, {
    onNone: () => ({}),
    onSome: (value) => ({ authorization: Redacted.value(value) }),
  });
  const common = {
    resource: { serviceName: `effect-bun-starter-${service}` },
    headers,
    // Each request owns the layer. Closing its scope flushes both buffers.
    exportInterval: "1 hour",
    shutdownTimeout: "5 seconds",
  } satisfies Omit<Parameters<typeof OtlpTracer.layer>[0], "url">;
  return Layer.merge(
    OtlpTracer.layer({ ...common, url: base + "/v1/traces" }),
    OtlpLogger.layer({
      ...common,
      url: base + "/v1/logs",
      mergeWithExisting: true,
    })
  ).pipe(
    Layer.updateService(OtlpSerialization.OtlpSerialization, sanitize),
    Layer.provide(OtlpSerialization.layerJson)
  );
};

// Avoid the OTEL_* binding names. Alchemy auto-registers a second,
// unfiltered exporter when those are present.
export const workerTelemetryLayer = (service: "api" | "web") =>
  Layer.unwrap(
    Effect.gen(function* workerTelemetry() {
      const endpoint = yield* Config.option(
        Config.NonEmptyString("TELEMETRY_ENDPOINT")
      );
      if (Option.isNone(endpoint)) return Layer.empty;
      const authorization = yield* Config.option(
        Config.Redacted("TELEMETRY_AUTHORIZATION")
      );
      return exporterLayer(service, endpoint.value, authorization).pipe(
        Layer.provide(FetchHttpClient.layer)
      );
    }).pipe(Effect.orDie)
  );
