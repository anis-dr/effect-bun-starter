import { Boolean, Effect, Layer } from "effect";
import { HttpEffect, HttpRouter } from "effect/http";

import { Auth } from "./auth.js";

const reportFailure = Effect.logError("Authentication request failed").pipe(
  Effect.annotateLogs({ operation: "Auth.handler" })
);

export const authRoutesLayer = Layer.unwrap(
  Effect.gen(function* () {
    const { handler } = yield* Auth;
    const request = HttpEffect.fromWebHandler(handler).pipe(
      Effect.tapError(() => reportFailure),
      Effect.tap(({ status }) =>
        Boolean.match(status >= 500, {
          onTrue: () => reportFailure,
          onFalse: () => Effect.void,
        })
      )
    );
    return HttpRouter.add("*", "/api/auth/*", request);
  })
);
