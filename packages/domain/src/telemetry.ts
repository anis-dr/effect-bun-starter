// A separate entry point keeps the tracing SDK out of the API contracts.
import {
  BatchSpanProcessor,
  type ReadableSpan,
} from "@opentelemetry/sdk-trace-base";
import { Predicate } from "effect";

import { safeMethod } from "./request-event.js";

// Fetch instrumentations use both the original and the stable semantic
// conventions. Export the method and status only. Complete URLs, path
// segments, arbitrary span names and event names can contain credentials.
const methods = new Set(["http.method", "http.request.method"]);
const statuses = new Set(["http.status_code", "http.response.status_code"]);

/** Queue only the public span fields. Effect also records causes as status
 * messages and exception events, independently of the span attributes. */
export class SafeSpanProcessor extends BatchSpanProcessor {
  override onEnd(span: ReadableSpan) {
    const safe: ReadableSpan["attributes"] = {};
    for (const [key, value] of Object.entries(span.attributes)) {
      if (methods.has(key) && Predicate.isString(value))
        safe[key] = safeMethod(value);
      if (statuses.has(key) && Predicate.isNumber(value)) safe[key] = value;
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
      events: [],
      instrumentationScope: span.instrumentationScope,
      kind: span.kind,
      links: [],
      name: safeMethod(span.name),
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
