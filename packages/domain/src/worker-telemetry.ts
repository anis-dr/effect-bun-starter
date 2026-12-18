import {
  Boolean,
  Config,
  Effect,
  Layer,
  Logger,
  Option,
  Predicate,
  Schema,
  Redacted,
  References,
} from "effect";
import { FetchHttpClient } from "effect/http";
import {
  OtlpLogger,
  type OtlpResource,
  OtlpSerialization,
  OtlpTracer,
} from "effect/observability";

import { fieldChecks, knownOperation, safeMethod } from "./request-event.js";

// The bridge and driver see raw data before our application does. Drop
// everything except the request record and specific diagnostic fields.
function allowed({ key, value }: OtlpResource.KeyValue) {
  return (
    fieldChecks.get(key)?.(
      value.stringValue ?? value.intValue ?? value.boolValue
    ) === true
  );
}
const attributes = (entries: OtlpResource.KeyValue[]) =>
  entries.filter(allowed);

const isEvent = Schema.is(
  Schema.Literals(["request.completed", "Link email failed"])
);

// OTLP represents both SERVER span kind and ERROR status with code 2.
// Translating an exception to an HTTP response makes the Effect succeed.
const serverKind = 2;
const errorStatus = 2;
function spanStatus(span: OtlpTracer.ScopeSpan["spans"][number]) {
  if (
    span.kind === serverKind &&
    span.attributes.some(
      ({ key, value }) =>
        key === "http.response.status_code" &&
        Predicate.isNumber(value.intValue) &&
        value.intValue >= 500
    )
  )
    return errorStatus;
  return span.status.code;
}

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
            .filter((log) => isEvent(log.body?.stringValue ?? ""))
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
            status: { code: spanStatus(span) },
            events: [],
            links: [],
          })),
        })),
      })),
    }),
});

// Never infer safe names from a pattern. Both SQL and a user-provided
// path can look like an operation.
const childSpans = new Set([
  "db.query",
  "AccountAvatar.readImage",
  "AccountAvatar.replace",
  "Auth.userId",
  "Authentication.authenticate",
  "Email.render",
  "Email.renderResetPassword",
  "Email.renderVerifyEmail",
  "Mailer.send",
  "Image.store",
  "Image.removeBytes",
  "Image.removeFile",
  "ImageProcessor.process",
]);
function operationName(name: string) {
  if (knownOperation(name) || childSpans.has(name) || safeMethod(name) === name)
    return name;
  return "operation";
}

function format({ date, logLevel, fiber, message }: Logger.Options<unknown>) {
  const time = date.toISOString().slice(11, 23);
  const prefix = [time, logLevel.toUpperCase()];
  const trace = fiber.cache.span?.traceId;
  if (!Array.isArray(message) || message[0] !== "request.completed") {
    const background = [...prefix, "Auth.mailLink", "failed"];
    if (trace) background.push(`trace_id=${trace}`);
    return background.join(" ");
  }
  const {
    service,
    operation,
    "http.method": method,
    "http.route": route,
    "http.status": status,
    duration_ms: elapsed,
    outcome,
    ...rest
  } = fiber.getRef(References.CurrentLogAnnotations);
  const line = [
    ...prefix,
    service,
    operation,
    method,
    route,
    status,
    `${String(elapsed)}ms`,
    outcome,
  ];
  for (const [key, value] of Object.entries(rest)) {
    if (fieldChecks.get(key)?.(value)) line.push(`${key}=${String(value)}`);
  }
  if (trace && logLevel !== "Info") line.push(`trace_id=${trace}`);
  return line.join(" ");
}
const consoleLine = Logger.make(format).pipe(Logger.withConsoleLog);
const eventLogger = (logger: Logger.Logger<unknown, void>) =>
  Logger.make(function write(options) {
    if (Array.isArray(options.message) && isEvent(options.message[0]))
      logger.log(options);
  });

export const exporterLayer = (
  service: "api" | "web",
  endpoint: string,
  authorization: Option.Option<Redacted.Redacted<string>>,
  identity: { readonly environment: string; readonly version: string }
) => {
  const base = endpoint.replace(/\/+$/u, "");
  const headers = Option.match(authorization, {
    onNone: () => ({}),
    onSome: (value) => ({ authorization: Redacted.value(value) }),
  });
  const common = {
    resource: {
      serviceName: `effect-bun-starter-${service}`,
      serviceVersion: identity.version,
      attributes: { "deployment.environment.name": identity.environment },
    },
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
      mergeWithExisting: identity.environment === "development",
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
      const environment = yield* Config.NonEmptyString("TELEMETRY_ENVIRONMENT");
      const version = yield* Config.NonEmptyString("TELEMETRY_VERSION");
      const consoleLayer = Logger.layer([
        eventLogger(
          Boolean.match(environment === "development", {
            onTrue: () => consoleLine,
            onFalse: () => Logger.consoleJson,
          })
        ),
      ]);
      const endpoint = yield* Config.option(
        Config.NonEmptyString("TELEMETRY_ENDPOINT")
      );
      if (Option.isNone(endpoint)) return consoleLayer;
      const authorization = yield* Config.option(
        Config.Redacted("TELEMETRY_AUTHORIZATION")
      );
      return exporterLayer(service, endpoint.value, authorization, {
        environment,
        version,
      }).pipe(
        Layer.provide(FetchHttpClient.layer),
        Layer.provide(consoleLayer)
      );
    }).pipe(Effect.orDie)
  );
