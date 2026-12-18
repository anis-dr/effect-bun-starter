import { logHttpResponse } from "@effect-bun-starter/domain";
import { Effect } from "effect";
import {
  HttpMiddleware,
  HttpServerError,
  HttpServerRequest,
} from "effect/http";

/** Materialize the response exactly once. The bridge would otherwise log
 * the failed cause, which may contain request URLs or SQL parameters. */
export const requestLogger = HttpMiddleware.make((app) =>
  Effect.gen(function* logRequest() {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const response = yield* app.pipe(
      Effect.catchCause((cause) =>
        Effect.map(HttpServerError.causeResponse(cause), ([result]) => result)
      )
    );
    yield* logHttpResponse("api", request.method, response.status);
    return response;
  })
);
