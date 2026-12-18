import { admins, Database, eq, user } from "@effect-bun-starter/database";
import { SafeSpanProcessor } from "@effect-bun-starter/domain/telemetry";
import * as NodeSdk from "@effect/opentelemetry/NodeSdk";
import { assert, it, layer } from "@effect/vitest";
import {
  InMemoryLogRecordExporter,
  SimpleLogRecordProcessor,
} from "@opentelemetry/sdk-logs";
import { InMemorySpanExporter } from "@opentelemetry/sdk-trace-base";
import { Config, ConfigProvider, Effect, Layer, Redacted } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpEffect, HttpRouter } from "effect/http";
import { HttpApiError } from "effect/http-api";

import { requestLogger } from "../src/request-logger.js";
import { encodeJson, signUp, TestApp, testAppLayer } from "./test-app.js";

// PostgreSQL settings apply only to this app's connections, even when
// another test is reading or writing the same tables.
const observe = Effect.fn("TelemetryTest.observe")(function* (
  options: string = ""
) {
  const url = new URL(Redacted.value(yield* Config.Redacted("DATABASE_URL")));
  if (options) url.searchParams.set("options", options);
  const logs = new InMemoryLogRecordExporter();
  const spans = new InMemorySpanExporter();
  const processor = new SafeSpanProcessor(spans);
  const telemetryLayer = NodeSdk.layer(() => ({
    loggerMergeWithExisting: false,
    logRecordProcessor: new SimpleLogRecordProcessor({ exporter: logs }),
    spanProcessor: processor,
  }));
  const routesLayer = Layer.merge(
    testAppLayer,
    HttpRouter.add("GET", "/defect", Effect.die(new Error("private-defect")))
  ).pipe(
    Layer.provideMerge(telemetryLayer),
    Layer.provide(
      ConfigProvider.layerAdd(
        ConfigProvider.fromUnknown({ DATABASE_URL: url.href }),
        { asPrimary: true }
      )
    )
  );
  const app = HttpRouter.toWebHandler(routesLayer, {
    disableLogger: true,
    middleware: requestLogger,
  });
  yield* Effect.addFinalizer(() => Effect.promise(app.dispose));
  const request = Effect.fn("TelemetryTest.request")(function* (
    path: string,
    init: RequestInit = {}
  ) {
    const response = yield* Effect.promise(() =>
      app.handler(new Request(`http://localhost:3002${path}`, init))
    );
    yield* Effect.promise(() => processor.forceFlush());
    return response;
  });
  return { request, logs, spans };
});

it.effect("logs a typed failure before the server renders it", () =>
  Effect.gen(function* () {
    const logs = new InMemoryLogRecordExporter();
    const app = HttpEffect.toWebHandlerLayer(
      requestLogger(Effect.fail(new HttpApiError.Conflict())),
      NodeSdk.layer(() => ({
        loggerMergeWithExisting: false,
        logRecordProcessor: new SimpleLogRecordProcessor({ exporter: logs }),
      }))
    );
    yield* Effect.addFinalizer(() => Effect.promise(app.dispose));
    const response = yield* Effect.promise(() =>
      app.handler(new Request("http://localhost:3002/conflict"))
    );
    assert.strictEqual(response.status, 409);
    assert.strictEqual(
      logs.getFinishedLogRecords()[0]?.attributes["http.status"],
      response.status
    );
  })
);

it.effect(
  "logs the status sent to the client without request or error details",
  () =>
    Effect.gen(function* () {
      const { request, logs, spans } = yield* observe();
      for (const [path, status, level] of [
        ["/health", 200, "Info"],
        ["/stores?q=" + "private-query".repeat(10), 400, "Warn"],
        ["/admin/session", 401, "Warn"],
        ["/missing?%74oken=private-token", 404, "Warn"],
        ["/defect?search=private-query", 500, "Error"],
      ] satisfies [string, number, string][]) {
        const response = yield* request(path);
        assert.strictEqual(response.status, status);
        const log = logs.getFinishedLogRecords().at(-1);
        assert.strictEqual(log?.attributes["http.status"], response.status);
        assert.strictEqual(log?.severityText, level);
        const server = spans.getFinishedSpans().at(-1);
        assert.strictEqual(
          server?.attributes["http.response.status_code"],
          response.status
        );
      }
      yield* request(
        "/api/auth/reset-password/private-path?callbackURL=private-target"
      );
      assert.strictEqual(
        logs.getFinishedLogRecords().at(-1)?.attributes["http.url"],
        "/api/auth/reset-password/:token"
      );
      assert.strictEqual(
        spans.getFinishedSpans().at(-1)?.attributes["url.path"],
        "/api/auth/reset-password/:token"
      );
      assert.notInclude(encodeJson(logs.getFinishedLogRecords()), "private-");
      assert.notInclude(encodeJson(spans.getFinishedSpans()), "private-");
    })
);

it.effect("reports failed store searches without SQL or query values", () =>
  Effect.gen(function* () {
    const { request, logs, spans } = yield* observe(
      "-c search_path=pg_catalog"
    );
    const response = yield* request("/stores?q=private-search");
    assert.strictEqual(response.status, 503);
    const records = logs.getFinishedLogRecords();
    assert.include(records.at(-1)?.attributes, {
      "http.status": 503,
      "http.url": "/stores",
    });
    const failure = records.find(
      (log) => log.attributes.operation === "Stores.list"
    );
    assert.strictEqual(failure?.severityText, "Error");
    assert.include(failure?.attributes, {
      reason: "SqlSyntaxError",
      retryable: false,
      sqlState: "42P01",
    });
    const database = spans
      .getFinishedSpans()
      .find((span) => "effect.sql.method" in span.attributes);
    assert.isDefined(database);
    assert.strictEqual(
      database.spanContext().traceId,
      failure?.spanContext?.traceId
    );
    assert.notMatch(
      encodeJson([records, spans.getFinishedSpans()]),
      /private-|select |failed query|params:|db\.query\.text/iu
    );
  })
);

layer(Layer.merge(Database.layer, TestApp.layer), {
  excludeTestServices: true,
})((it) => {
  it.effect(
    "reports read-only store and avatar writes and a failed session lookup safely",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const email = `private-${SecureRandom.uuidV4Unsafe()}@example.com`;
        yield* Effect.addFinalizer(() =>
          Effect.orDie(db.delete(user).where(eq(user.email, email)))
        );
        const { cookie, userId } = yield* signUp(email);
        yield* db.insert(admins).values({ userId });

        const readOnly = yield* observe("-c default_transaction_read_only=on");
        const create = yield* readOnly.request("/stores", {
          body: encodeJson({ name: "private-store-name" }),
          headers: { "content-type": "application/json", cookie },
          method: "POST",
        });
        assert.strictEqual(create.status, 503);
        const remove = yield* readOnly.request("/account/avatar", {
          headers: { cookie },
          method: "DELETE",
        });
        assert.strictEqual(remove.status, 503);
        for (const operation of [
          "AdminStores.create",
          "AccountAvatar.replace",
        ]) {
          const error = readOnly.logs
            .getFinishedLogRecords()
            .find((log) => log.attributes.operation === operation);
          assert.include(error?.attributes, {
            sqlState: "25006",
            errorType: "EffectDrizzleQueryError",
          });
        }

        const noTables = yield* observe("-c search_path=pg_catalog");
        const session = yield* noTables.request("/admin/session", {
          headers: { cookie },
        });
        assert.strictEqual(session.status, 503);
        const error = noTables.logs
          .getFinishedLogRecords()
          .find((log) => log.attributes.operation === "Authentication.session");
        assert.include(error?.attributes, { errorType: "AuthReadError" });
        const authResponse = yield* noTables.request("/api/auth/get-session", {
          headers: { cookie },
        });
        assert.strictEqual(authResponse.status, 500);
        assert.isTrue(
          noTables.logs
            .getFinishedLogRecords()
            .some((log) => log.attributes.operation === "Auth.handler")
        );

        for (const { logs, spans } of [readOnly, noTables]) {
          const data = encodeJson([
            logs.getFinishedLogRecords(),
            spans.getFinishedSpans(),
          ]);
          assert.notInclude(data, userId);
          assert.notInclude(data, cookie);
          assert.notMatch(
            data,
            /private-|select |update |insert into |failed query|params:|db\.query\.text/iu
          );
        }
      })
  );
});
