import { SafeSpanProcessor } from "@effect-bun-starter/domain/telemetry";
import { assert, it } from "@effect/vitest";
import { SpanStatusCode } from "@opentelemetry/api";
import {
  InMemorySpanExporter,
  WebTracerProvider,
} from "@opentelemetry/sdk-trace-web";
import { Effect, Schema } from "effect";

it.effect(
  "exports the HTTP outcome without queries, headers or exception details",
  () =>
    Effect.gen(function* () {
      const exporter = new InMemorySpanExporter();
      const provider = new WebTracerProvider({
        spanProcessors: [new SafeSpanProcessor(exporter)],
      });
      yield* Effect.addFinalizer(() =>
        Effect.promise(() => provider.shutdown())
      );
      const tracer = provider.getTracer("web");
      const span = tracer.startSpan("private-operation", {
        attributes: {
          "http.request.method": "GET",
          "url.full":
            "https://private-user:private-password@example.com/stores?q=private-query#private-fragment",
          "url.query": "q=private-query&%74oken=private-token",
          "http.url": "https://example.com/verify-email?%74oken=private-token",
          "http.target": "/reset-password/private-path?callbackURL=private-url",
          "http.request.header.referer": [
            "https://example.com/?q=private-query",
          ],
          "http.response.header.location": "/reset-password/private-redirect",
          "http.response.status_code": 503,
        },
      });
      span.addEvent("private-event");
      span.recordException({
        message: "private-message",
        stack: "private-stack",
        name: "Error",
      });
      span.setStatus({ code: SpanStatusCode.ERROR, message: "private-status" });
      span.end();
      yield* Effect.promise(() => provider.forceFlush());
      const [sent] = exporter.getFinishedSpans();
      assert.isDefined(sent);
      assert.strictEqual(sent.status.code, SpanStatusCode.ERROR);
      assert.strictEqual(sent.name, "OTHER");
      assert.deepStrictEqual(sent.attributes, {
        "http.request.method": "GET",
        "http.response.status_code": 503,
      });
      const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
      assert.notInclude(yield* encode(sent), "private-");
    })
);
