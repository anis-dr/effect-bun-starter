import { admins, Database, eq, user } from "@effect-bun-starter/database";
import { exporterLayer } from "@effect-bun-starter/domain/worker-telemetry";
import { assert, it, layer } from "@effect/vitest";
import {
  Config,
  ConfigProvider,
  Context,
  Effect,
  Layer,
  Option,
  Redacted,
  Schema,
  Scope,
} from "effect";
import { SecureRandom } from "effect/crypto";
import {
  HttpBody,
  HttpClient,
  type HttpClientRequest,
  HttpClientResponse,
} from "effect/http";
import { OtlpExporter } from "effect/observability";

import { encodeJson, signUp, TestApp, verifyEmail } from "./test-app.js";

const RecordBody = Schema.Struct({
  traceId: Schema.optional(Schema.String),
  severityText: Schema.optional(Schema.String),
  attributes: Schema.Array(
    Schema.Struct({
      key: Schema.String,
      value: Schema.Struct({
        stringValue: Schema.optional(Schema.String),
        intValue: Schema.optional(Schema.Finite),
        boolValue: Schema.optional(Schema.Boolean),
      }),
    })
  ),
});

const readLogs = Schema.decodeSync(
  Schema.fromJsonString(
    Schema.Struct({
      resourceLogs: Schema.Array(
        Schema.Struct({
          scopeLogs: Schema.Array(
            Schema.Struct({ logRecords: Schema.Array(RecordBody) })
          ),
        })
      ),
    })
  )
);
const readTraces = Schema.decodeSync(
  Schema.fromJsonString(
    Schema.Struct({
      resourceSpans: Schema.Array(
        Schema.Struct({
          scopeSpans: Schema.Array(
            Schema.Struct({ spans: Schema.Array(RecordBody) })
          ),
        })
      ),
    })
  )
);

const record = ({
  traceId,
  severityText,
  attributes,
}: typeof RecordBody.Type) => ({
  traceId,
  severityText,
  attributes: Object.fromEntries(
    attributes.map(({ key, value }) => [
      key,
      value.stringValue ?? value.intValue ?? value.boolValue,
    ])
  ),
});

// Intercept only the collector transport. Exercise the real Worker encoder
// and search the complete payload, including events and status text.
function capture() {
  const logs: ReturnType<typeof record>[] = [];
  const spans: ReturnType<typeof record>[] = [];
  const sent: string[] = [];
  function receiveBatch(
    request: HttpClientRequest.HttpClientRequest,
    url: URL
  ) {
    assert.instanceOf(request.body, HttpBody.Uint8Array);
    const body = new TextDecoder().decode(request.body.body);
    sent.push(body);
    if (url.pathname === "/v1/traces") {
      for (const group of readTraces(body).resourceSpans)
        for (const scope of group.scopeSpans)
          spans.push(...scope.spans.map(record));
    } else {
      for (const group of readLogs(body).resourceLogs)
        for (const scope of group.scopeLogs)
          logs.push(...scope.logRecords.map(record));
    }
    return HttpClientResponse.fromWeb(request, new Response("{}"));
  }
  const client = HttpClient.make((request, url) =>
    Effect.succeed(receiveBatch(request, url))
  );
  const telemetryLayer = exporterLayer(
    "api",
    "https://collector.example",
    Option.none()
  ).pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, client)));
  return { logs, spans, sent, telemetryLayer };
}

// PostgreSQL settings affect only this app's connections.
const observe = Effect.fn("TelemetryTest.observe")(function* (
  options: string = ""
) {
  const url = new URL(Redacted.value(yield* Config.Redacted("DATABASE_URL")));
  if (options) url.searchParams.set("options", options);
  const { logs, spans, sent, telemetryLayer } = capture();
  const context = yield* TestApp.layer.pipe(
    Layer.provideMerge(telemetryLayer),
    Layer.provide(
      ConfigProvider.layerAdd(
        ConfigProvider.fromUnknown({ DATABASE_URL: url.href }),
        { asPrimary: true }
      )
    ),
    // A nested app must not reuse the outer test’s healthy connection pool.
    Layer.buildWithMemoMap(yield* Layer.makeMemoMap, yield* Scope.Scope)
  );
  const app = Context.get(context, TestApp);
  const flusher = Context.get(context, OtlpExporter.Flusher);
  // Flush construction spans before measuring individual requests.
  yield* flusher.flush;
  const request = Effect.fn("TelemetryTest.request")(function* (
    path: string,
    init: RequestInit = {}
  ) {
    const response = yield* app.request(
      new Request(`http://localhost:3002${path}`, init)
    );
    yield* flusher.flush;
    return response;
  });
  return { request, logs, spans, sent };
});

it.effect(
  "logs the status sent to the client without request or error details",
  () =>
    Effect.gen(function* () {
      const { request, logs, spans, sent } = yield* observe();
      for (const [path, status, level] of [
        ["/health", 200, "Info"],
        ["/stores?q=" + "private-query".repeat(10), 400, "Warn"],
        ["/admin/session", 401, "Warn"],
        ["/missing?%74oken=private-token", 404, "Warn"],
      ] satisfies [string, number, string][]) {
        const response = yield* request(path);
        assert.strictEqual(response.status, status);
        const log = logs.at(-1);
        assert.strictEqual(log?.attributes["http.status"], response.status);
        assert.strictEqual(log?.severityText, level);
        const server = spans.at(-1);
        assert.strictEqual(
          server?.attributes["http.response.status_code"],
          response.status
        );
      }
      yield* request(
        "/api/auth/reset-password/private-path?callbackURL=private-target"
      );
      assert.notProperty(logs.at(-1)?.attributes ?? {}, "http.url");
      assert.notProperty(spans.at(-1)?.attributes ?? {}, "url.path");
      assert.notInclude(encodeJson(logs), "private-");
      assert.notInclude(encodeJson(sent), "private-");
    })
);

it.effect(
  "keeps each store lookup and its SQL spans on the incoming request trace",
  () =>
    Effect.gen(function* () {
      const { request, logs, spans } = yield* observe();
      for (const id of ["1".repeat(32), "2".repeat(32)]) {
        const previous = spans.length;
        const response = yield* request("/stores?q=private-value", {
          headers: { traceparent: `00-${id}-1234567890abcdef-01` },
        });
        assert.strictEqual(response.status, 200);
        const current = spans.slice(previous);
        assert.isTrue(
          current.some((span) => "effect.sql.method" in span.attributes)
        );
        assert.deepStrictEqual(
          new Set(current.map((span) => span.traceId)),
          new Set([id])
        );
        assert.strictEqual(logs.at(-1)?.traceId, id);
      }
    })
);

it.effect("reports failed store searches without SQL or query values", () =>
  Effect.gen(function* () {
    const { request, logs, spans, sent } = yield* observe(
      "-c search_path=pg_catalog"
    );
    const response = yield* request("/stores?q=private-search");
    assert.strictEqual(response.status, 503);
    const records = logs;
    assert.include(records.at(-1)?.attributes, {
      "http.status": 503,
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
    const database = spans.find(
      (span) => "effect.sql.method" in span.attributes
    );
    assert.isDefined(database);
    assert.strictEqual(database.traceId, failure?.traceId);
    assert.notMatch(
      encodeJson(sent),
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
        yield* verifyEmail(email);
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
          const error = readOnly.logs.find(
            (log) => log.attributes.operation === operation
          );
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
        const error = noTables.logs.find(
          (log) => log.attributes.operation === "Authentication.session"
        );
        assert.include(error?.attributes, { errorType: "AuthReadError" });
        const authResponse = yield* noTables.request("/api/auth/get-session", {
          headers: { cookie },
        });
        assert.strictEqual(authResponse.status, 500);
        assert.isTrue(
          noTables.logs.some(
            (log) => log.attributes.operation === "Auth.handler"
          )
        );

        for (const { sent } of [readOnly, noTables]) {
          const data = encodeJson(sent);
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
