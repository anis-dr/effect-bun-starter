import {
  Clock,
  Context,
  Effect,
  Exit,
  Match,
  Option,
  References,
  Schema,
} from "effect";
import {
  HttpApi,
  type HttpApiEndpoint,
  type HttpApiGroup,
} from "effect/http-api";
import { SqlError } from "effect/sql";

import { Api } from "./api/api.js";
import { Role } from "./permissions.js";

// Only names and paths from the contract or this fixed table are public.
// Never derive a label from an arbitrary span, path segment or error message.
export const endpointOperation = (
  group: HttpApiGroup.Top,
  endpoint: HttpApiEndpoint.Top
) => ({
  operation: `${group.identifier}.${endpoint.identifier}`,
  route: endpoint.path,
});

export const routes = {
  auth: { operation: "auth.request", route: "/api/auth/*" },
  upload: { operation: "uploads.read", route: "/uploads/:key" },
  preflight: { operation: "http.preflight", route: "*" },
  unmatched: { operation: "http.unmatched", route: "*" },
  redirect: { operation: "web.redirect", route: "/" },
  stores: { operation: "web.stores", route: "/:locale" },
  account: { operation: "web.account", route: "/:locale/account" },
  admin: { operation: "web.admin", route: "/:locale/admin" },
  signIn: { operation: "web.signIn", route: "/:locale/sign-in" },
  forgot: {
    operation: "web.forgotPassword",
    route: "/:locale/forgot-password",
  },
  reset: { operation: "web.resetPassword", route: "/:locale/reset-password" },
  serverFn: { operation: "web.serverFunction", route: "/_serverFn/:id" },
} as const;

const operations = new Map<string, string>(
  Object.values(routes).map(({ operation, route }) => [operation, route])
);
HttpApi.reflect(Api, {
  onGroup: () => {},
  onEndpoint: ({ group, endpoint }) => {
    const { operation, route } = endpointOperation(group, endpoint);
    operations.set(operation, route);
  },
});
const templates = new Set(operations.values());
const knownRoute = (path: string) => templates.has(path);
export const knownOperation = (name: string) =>
  operations.has(name) || name === "Auth.mailLink";

const methodSchema = Schema.Literals([
  "GET",
  "POST",
  "PUT",
  "HEAD",
  "PATCH",
  "OPTIONS",
  "DELETE",
  "OTHER",
]);
const isMethod = Schema.is(methodSchema);
export const safeMethod = (method: string) => {
  if (isMethod(method)) return method;
  return "OTHER";
};

const publicTag = Schema.Literals([
  "Unauthorized",
  "Forbidden",
  "AuthenticationUnavailable",
  "StoresUnavailable",
  "StoreNameTaken",
  "AccountUnavailable",
  "AdminUnavailable",
  "AccountNotFound",
  "AccountNotVerified",
  "UnsupportedImage",
  "ImageTooLarge",
  "HttpApiSchemaError",
  "HttpApiPayloadTooLarge",
]);
const isPublicError = Schema.is(Schema.Struct({ _tag: publicTag }));

// Use the same field definitions when contributing to a request and when
// filtering both OTLP signals. Instrumentation can add arbitrary attributes.
export const SqlState = Schema.String.check(Schema.isPattern(/^[0-9A-Z]{5}$/u));
const details = {
  "error.tag": Schema.Union([
    publicTag,
    Schema.Literals(["InternalError", "NotFound"]),
  ]),
  "search.active": Schema.Boolean,
  "stores.count": Schema.Int,
  "account.role": Role,
  "db.query.count": Schema.Int,
  "db.query.duration_ms": Schema.Int,
  "cleanup.failed": Schema.Boolean,
  dependency: Schema.Literals([
    "database",
    "storage",
    "images",
    "auth",
    "http",
    "api",
  ]),
  errorType: Schema.Literals([
    "EffectDrizzleQueryError",
    "SqlError",
    "AuthReadError",
    "FileStorageError",
    "ImageServiceError",
    "RequestError",
    "AuthError",
    "ApiError",
  ]),
  reason: Schema.Union(
    SqlError.SqlErrorReason.members.map((reason) => reason.fields._tag)
  ),
  retryable: Schema.Boolean,
  sqlState: SqlState,
};
type Details = { [K in keyof typeof details]?: (typeof details)[K]["Type"] };

const fields = {
  ...details,
  service: Schema.Literals(["api", "web"]),
  outcome: Schema.Literals(["success", "client_error", "server_error"]),
  duration_ms: Schema.Int,
  "http.status": Schema.Int,
  "http.method": methodSchema,
  "http.request.method": methodSchema,
  "http.response.status_code": Schema.Int,
  "effect.sql.method": Schema.Literals([
    "execute",
    "executeValues",
    "executeRaw",
    "executeWithoutTransform",
    "executeUnprepared",
    "executeValuesUnprepared",
    "executeStream",
  ]),
  operation: Schema.String.check(Schema.makeFilter(knownOperation)),
  "http.route": Schema.String.check(Schema.makeFilter(knownRoute)),
};
export const fieldChecks = new Map(
  Object.entries(fields).map(([key, field]) => [key, Schema.is(field)])
);

type Operation = ReturnType<typeof endpointOperation>;
interface Event {
  target: Operation;
  readonly details: Details;
}

// Allocate at the HTTP boundary. Child fibers inherit the reference, including
// parallel SQL work. Never put a mutable default in a Context.Reference.
const current = Context.Reference<Option.Option<Event>>("RequestEvent", {
  defaultValue: () => Option.none(),
});

const update = (write: (event: Event) => void) =>
  Effect.map(
    current,
    Option.match({
      onNone: () => {},
      onSome: write,
    })
  );

export const recordDetails = (details: Details) =>
  update((event) => {
    Object.assign(event.details, details);
  });

export const recordQuery = (milliseconds: number) =>
  update(({ details }) => {
    details["db.query.count"] = (details["db.query.count"] ?? 0) + 1;
    details["db.query.duration_ms"] =
      (details["db.query.duration_ms"] ?? 0) + milliseconds;
  });

const captureError = <E>(error: E) => {
  if (isPublicError(error)) return recordDetails({ "error.tag": error._tag });
  return Effect.void;
};

// HttpApi invokes this before decoding and authentication. The operation
// survives early returns and does not require a sampled or even active span.
export const withOperation =
  (target: Operation) =>
  <A, E, R>(handler: Effect.Effect<A, E, R>) =>
    update((event) => {
      event.target = target;
    }).pipe(
      Effect.andThen(handler),
      Effect.tapError(captureError),
      Effect.withSpan(target.operation, {
        attributes: { "http.route": target.route },
      })
    );

const resultOf = (status: number) =>
  Match.value(status).pipe(
    Match.when(
      (n) => n >= 500,
      () => ({ level: "Error", outcome: "server_error" }) as const
    ),
    Match.when(
      (n) => n >= 400,
      () => ({ level: "Warn", outcome: "client_error" }) as const
    ),
    Match.orElse(() => ({ level: "Info", outcome: "success" }) as const)
  );

export const withRequestEvent =
  (service: "api" | "web", method: string, target: Operation) =>
  <A extends { readonly status: number }, E, R>(app: Effect.Effect<A, E, R>) =>
    Effect.gen(function* runRequest() {
      const start = yield* Clock.currentTimeMillis;
      const event: Event = { target, details: {} };
      return yield* app.pipe(
        Effect.provideService(current, Option.some(event)),
        Effect.onExit((exit) =>
          Effect.gen(function* complete() {
            const status = Exit.match(exit, {
              onFailure: () => 500,
              onSuccess: (value) => value.status,
            });
            const { level, outcome } = resultOf(status);
            const { target, details } = event;
            if (status >= 500) details["error.tag"] ??= "InternalError";
            if (status === 404) details["error.tag"] ??= "NotFound";
            const fields = {
              service,
              operation: target.operation,
              "http.method": safeMethod(method),
              "http.route": target.route,
              "http.status": status,
              duration_ms: Math.max(
                0,
                (yield* Clock.currentTimeMillis) - start
              ),
              outcome,
              ...details,
            };
            yield* Effect.annotateCurrentSpan(fields);
            const log = Effect.logWithLevel(level)("request.completed");
            yield* Effect.provideService(
              log,
              References.CurrentLogAnnotations,
              fields
            );
          })
        )
      );
    });
