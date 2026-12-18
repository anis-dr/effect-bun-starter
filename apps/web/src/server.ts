import {
  routes,
  withRequestEvent,
} from "@effect-bun-starter/domain/request-event";
import { workerTelemetryLayer } from "@effect-bun-starter/domain/worker-telemetry";
import handler from "@tanstack/react-start/server-entry";
import { ConfigProvider, Effect, Layer, Option, Scope } from "effect";
import { Headers, HttpTraceContext } from "effect/http";

import { isLocale } from "#lib/i18n";

import { requestContext } from "./server/request-context.server";

// Observe the final response outside Start, including redirects and errors.
// Start's second argument is router options, never the Worker bindings.
function pageOperation(request: Request) {
  const path = new URL(request.url).pathname;
  if (path === "/") return routes.redirect;
  if (path.startsWith("/_serverFn/")) return routes.serverFn;
  const [, locale = "", ...segments] = path.split("/");
  if (!isLocale(locale)) return routes.unmatched;
  const template = ["/:locale", ...segments].join("/").replace(/\/$/u, "");
  return (
    Object.values(routes).find((entry) => entry.route === template) ??
    routes.unmatched
  );
}

const serve = (request: Request, target = pageOperation(request)) =>
  Effect.gen(function* serveRequest() {
    const context = yield* Effect.context<never>();
    const result = requestContext.run(context, () => handler.fetch(request));
    if (result instanceof Response) return result;
    return yield* Effect.promise(() => result);
  }).pipe(
    Effect.catchCause(() =>
      Effect.succeed(new Response("Internal Server Error", { status: 500 }))
    ),
    Effect.tap((response) =>
      Effect.annotateCurrentSpan("http.response.status_code", response.status)
    ),
    withRequestEvent("web", request.method, target),
    Effect.withSpan(target.operation, {
      attributes: { "http.route": target.route },
      kind: "server",
      parent: Option.getOrUndefined(
        HttpTraceContext.w3c(Headers.fromInput(request.headers))
      ),
    })
  );

const fetchRequest = Effect.fn("Web.fetch")(function* (
  request: Request,
  env: {
    readonly TELEMETRY_VERSION: string;
    readonly TELEMETRY_ENVIRONMENT: string;
    readonly TELEMETRY_ENDPOINT?: string;
    readonly TELEMETRY_AUTHORIZATION?: string;
  },
  ctx: { waitUntil: (promise: Promise<unknown>) => void }
) {
  const scope = yield* Scope.make();
  const run = Effect.runPromiseWith(yield* Effect.context<never>());
  const telemetryLayer = workerTelemetryLayer("web").pipe(
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env)))
  );
  return yield* Layer.buildWithScope(telemetryLayer, scope).pipe(
    Effect.flatMap((context) => Effect.provideContext(serve(request), context)),
    Effect.onExit((exit) =>
      Effect.sync(() => {
        const close = run(Scope.close(scope, exit));
        ctx.waitUntil(close);
      })
    )
  );
});

export default {
  fetch: (...args: Parameters<typeof fetchRequest>) =>
    Effect.runPromise(fetchRequest(...args)),
};
