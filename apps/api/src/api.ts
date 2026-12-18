import { type Auth, authRoutesLayer } from "@effect-bun-starter/auth";
import type { Database } from "@effect-bun-starter/database";
import { Api } from "@effect-bun-starter/domain";
import { Platform } from "alchemy/Http";
import { ByteSize, Context, Effect, Layer, type Scope, Tracer } from "effect";
import type { SecureRandom } from "effect/crypto";
import { HttpIncomingMessage, HttpMiddleware, HttpRouter } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { accountAvatarLayer } from "./account/avatar/avatar-handlers.js";
import { adminAdminsLayer } from "./admin/admins/admins-handlers.js";
import { adminSessionLayer } from "./admin/session/session-handlers.js";
import { adminStoresLayer } from "./admin/stores/stores-handlers.js";
import { authenticationLayer } from "./authentication-middleware.js";
import { type FileStorage, uploadsRouteLayer } from "./file-storage.js";
import type { ImageProcessor } from "./image-processor.js";
import { storesLayer } from "./public/stores/stores-handlers.js";
import { systemLayer } from "./public/system/system-handlers.js";
import { requestLogger } from "./request-logger.js";

const apiLayer = HttpApiBuilder.layer(Api).pipe(
  Layer.provide(systemLayer),
  Layer.provide(storesLayer),
  Layer.provide(adminStoresLayer),
  Layer.provide(adminSessionLayer),
  Layer.provide(adminAdminsLayer),
  Layer.provide(accountAvatarLayer),
  Layer.provide(authenticationLayer)
);

type Services =
  | Auth
  | Database
  | FileStorage
  | ImageProcessor
  | SecureRandom.SecureRandom;

/** The same router, request services and response boundary in both hosts. */
export const apiHandler = Effect.fn("Api.handler")(function* <E, R>(
  webOrigin: string,
  servicesLayer: Layer.Layer<Services, E, R>
) {
  const sharedLayer = Layer.succeedContext(yield* Layer.build(servicesLayer));
  const routesLayer = Layer.mergeAll(
    apiLayer,
    authRoutesLayer,
    uploadsRouteLayer
  ).pipe(
    HttpRouter.provideRequest(sharedLayer),
    Layer.provide(sharedLayer),
    Layer.provide(Platform),
    Layer.provide(
      HttpRouter.middleware(
        HttpMiddleware.cors({
          allowedMethods: ["DELETE", "GET", "OPTIONS", "POST", "PUT"],
          credentials: true,
          allowedOrigins: (origin) => origin === webOrigin,
        }),
        { global: true }
      )
    )
  );
  // HttpApiBuilder captures its construction context for every handler.
  // Keep the isolate's setup span out so the incoming request is the parent.
  const handle = yield* HttpRouter.toHttpEffect(routesLayer).pipe(
    Effect.updateContext((context: Context.Context<Scope.Scope>) =>
      Context.omit(Tracer.ParentSpan)(context)
    )
  );
  // @effect-diagnostics-next-line returnEffectInGen:off -- the bridge runs this handler once per fetch
  return requestLogger(handle).pipe(
    Effect.provideService(
      HttpIncomingMessage.MaxBodySize,
      ByteSize.mebibytes(6)
    )
  );
});
