import { telemetryUrl } from "@effect-bun-starter/domain/telemetry";
import { Effect, Exit, Match } from "effect";
import {
  HttpMiddleware,
  HttpServerError,
  HttpServerRequest,
} from "effect/http";

/** Use the server's response conversion for failures, including typed
 * errors that have not been rendered yet. Leave the original exit intact. */
export const requestLogger = HttpMiddleware.make((httpApp) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const exit = yield* Effect.exit(httpApp);
    const { status } = yield* Exit.match(exit, {
      onSuccess: Effect.succeed,
      onFailure: (cause) =>
        Effect.map(
          HttpServerError.causeResponse(cause),
          ([response]) => response
        ),
    });
    const log = Match.value(status).pipe(
      Match.when(
        (value) => value >= 500,
        () => Effect.logError
      ),
      Match.when(
        (value) => value >= 400,
        () => Effect.logWarning
      ),
      Match.orElse(() => Effect.logInfo)
    );
    yield* log("Sent HTTP response").pipe(
      Effect.annotateLogs({
        "http.method": request.method,
        "http.status": status,
        "http.url": telemetryUrl(request.url),
      })
    );
    return yield* exit;
  })
);
