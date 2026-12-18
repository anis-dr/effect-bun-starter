import { assert, it } from "@effect/vitest";
import { Effect, Logger, References } from "effect";
import { HttpServerRequest } from "effect/http";
import { HttpApiError } from "effect/http-api";

import { requestLogger } from "../src/request-logger.js";

it.effect.each([
  [
    500,
    "Error",
    { outcome: "server_error", "error.tag": "InternalError" },
    Effect.die(new Error("private")),
  ],
  [
    409,
    "Warn",
    { outcome: "client_error" },
    Effect.fail(new HttpApiError.Conflict()),
  ],
] satisfies ReadonlyArray<
  readonly [
    number,
    string,
    Record<string, string>,
    Effect.Effect<never, unknown>,
  ]
>)(
  "logs the final %s without the URL, headers or failure",
  ([status, level, expected, failed]) =>
    Effect.gen(function* () {
      const logs: unknown[] = [];
      const logger = Logger.make(({ message, logLevel, cause, fiber }) => {
        logs.push({
          message,
          logLevel,
          causes: cause.reasons,
          annotations: fiber.getRef(References.CurrentLogAnnotations),
        });
      });
      const request = HttpServerRequest.fromWeb(
        new Request("https://example.com/reset/private?token=private", {
          headers: { cookie: "session=private" },
        })
      );
      const response = yield* requestLogger(failed).pipe(
        Effect.provideService(HttpServerRequest.HttpServerRequest, request),
        Effect.provideService(Logger.CurrentLoggers, new Set([logger]))
      );
      assert.strictEqual(response.status, status);
      assert.deepStrictEqual(logs, [
        {
          message: ["request.completed"],
          logLevel: level,
          causes: [],
          annotations: {
            service: "api",
            "http.method": "GET",
            "http.route": "*",
            "http.status": status,
            operation: "http.unmatched",
            duration_ms: 0,
            ...expected,
          },
        },
      ]);
    })
);
