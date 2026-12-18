import type { Role } from "@effect-bun-starter/domain";
import { recordDetails } from "@effect-bun-starter/domain/request-event";
import { createServerFn } from "@tanstack/react-start";
import { Effect, Option, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";

import { apiBaseUrl } from "#lib/api-base-url";
import { type Session, User } from "#lib/session-state";

import { runServerRequest } from "./request-context.server";
import { api, withCookie } from "./server-api";

// Better Auth's get-session body: the session and its user, or null.
const SessionBody = Schema.NullOr(Schema.Struct({ user: User }));

const signedOut: Session = { signedIn: false };
const apiFailure = recordDetails({ dependency: "api", errorType: "ApiError" });

// Better Auth's get-session: the signed-in user, or null.
const readUser = Effect.gen(function* () {
  const client = HttpClient.mapRequest(
    yield* HttpClient.HttpClient,
    withCookie
  );
  const response = yield* client
    .get(`${apiBaseUrl}/api/auth/get-session`)
    .pipe(Effect.flatMap(HttpClientResponse.filterStatusOk));
  return yield* Schema.decodeUnknownEffect(SessionBody)(yield* response.json);
});

// The account's role (`GET /admin/session`), asked alongside the user so the
// page waits for one round trip. It answers 401 when signed out; any failure
// reads as the least-privileged role.
const readRole = api.pipe(
  Effect.flatMap((client) => client.adminSession.me()),
  Effect.map(({ role }) => role),
  Effect.catchTag("Unauthorized", () => Effect.succeed<Role>("member")),
  Effect.tapError(() => apiFailure),
  Effect.orElseSucceed((): Role => "member")
);

/** The signed-in account (Better Auth's get-session) and its role, or
 * signed out. An API that can't answer reads as signed out rather than
 * breaking the page. */
const readSession = Effect.all([readUser, readRole], {
  concurrency: "unbounded",
}).pipe(
  Effect.map(([body, role]) =>
    Option.match(Option.fromNullOr(body), {
      onNone: () => signedOut,
      onSome: ({ user }): Session => ({ role, signedIn: true, user }),
    })
  ),
  Effect.tapError(() => apiFailure),
  Effect.orElseSucceed(() => signedOut),
  Effect.provide(FetchHttpClient.layer)
);

export const getSession = createServerFn().handler(() =>
  runServerRequest(readSession)
);
