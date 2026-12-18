// A separate entry point keeps the tracing SDK out of the API contracts.
import {
  BatchSpanProcessor,
  type ReadableSpan,
} from "@opentelemetry/sdk-trace-base";
import { Predicate } from "effect";

import { redactAuthTokens } from "./redact-auth-tokens.js";

export const telemetryUrl = (url: string) =>
  redactAuthTokens(url.replace(/[?#].*$/su, ""));

// Keep routing, timing and outcome data. New instrumentation must opt in:
// headers, raw queries, SQL and exception attributes can all carry user data.
const allowedAttributes = new Set([
  "db.system.name",
  "effect.fiber.interrupted",
  "effect.sql.method",
  "email.transport",
  "http.method",
  "http.request.method",
  "http.response.status_code",
  "http.route",
  "http.status_code",
  "http.target",
  "http.url",
  "server.address",
  "server.port",
  "tanstack.start.handler.type",
  "url.full",
  "url.path",
  "url.scheme",
]);

/** Queue only the public span fields. Effect also records causes as status
 * messages and exception events, independently of the span attributes. */
export class SafeSpanProcessor extends BatchSpanProcessor {
  override onEnd(span: ReadableSpan) {
    const safe: ReadableSpan["attributes"] = {};
    for (const [key, value] of Object.entries(span.attributes)) {
      if (!allowedAttributes.has(key)) continue;
      if (Predicate.isString(value)) safe[key] = telemetryUrl(value);
      else if (Predicate.isNumber(value) || Predicate.isBoolean(value))
        safe[key] = value;
    }

    const context = span.spanContext();
    super.onEnd({
      attributes: safe,
      droppedAttributesCount: span.droppedAttributesCount,
      droppedEventsCount: span.droppedEventsCount,
      droppedLinksCount: span.droppedLinksCount,
      duration: span.duration,
      ended: span.ended,
      endTime: span.endTime,
      events: span.events.map(({ name, time }) => ({
        name: telemetryUrl(name),
        time,
      })),
      instrumentationScope: span.instrumentationScope,
      kind: span.kind,
      links: span.links.map(({ context }) => ({ context })),
      name: telemetryUrl(span.name),
      ...(span.parentSpanContext && {
        parentSpanContext: span.parentSpanContext,
      }),
      resource: span.resource,
      spanContext: () => context,
      startTime: span.startTime,
      status: { code: span.status.code },
    });
  }
}
