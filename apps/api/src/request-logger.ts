import { RequestOperation } from "@effect-bun-starter/domain";
import {
  endpointOperation,
  routes,
  withOperation,
  withRequestEvent,
} from "@effect-bun-starter/domain/request-event";
import { Boolean, Effect, Layer, Option } from "effect";
import {
  HttpMiddleware,
  HttpServerError,
  HttpServerRequest,
} from "effect/http";
import { Statement } from "effect/sql";

export const operationLayer = Layer.succeed(
  RequestOperation,
  RequestOperation.of((handler, { group, endpoint }) =>
    handler.pipe(withOperation(endpointOperation(group, endpoint)))
  )
);

/** Materialize the response exactly once. The bridge would otherwise log
 * the failed cause, which may contain request URLs or SQL parameters. */
export const requestLogger = HttpMiddleware.make((app) =>
  Effect.gen(function* logRequest() {
    const { method } = yield* HttpServerRequest.HttpServerRequest;
    const fallback = Boolean.match(method === "OPTIONS", {
      onTrue: () => routes.preflight,
      onFalse: () => routes.unmatched,
    });
    const response = app.pipe(
      Effect.catchCause((cause) =>
        Effect.map(HttpServerError.causeResponse(cause), ([result]) => result)
      ),
      Effect.provideService(Statement.SpanNameGenerator, () => "db.query"),
      withRequestEvent("api", method, fallback)
    );
    // HttpEffect skips the server span for the native tracer. Keep local
    // trace IDs and incoming parentage without doubling exported spans.
    const active = yield* Effect.option(Effect.currentSpan);
    if (Option.isSome(active)) return yield* response;
    return yield* HttpMiddleware.tracer(response);
  })
);
