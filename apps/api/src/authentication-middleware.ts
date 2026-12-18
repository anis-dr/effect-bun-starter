import { Auth } from "@effect-bun-starter/auth";
import { Database, eq, sql, user } from "@effect-bun-starter/database";
import {
  Authentication,
  AuthenticationUnavailable,
  CurrentAccount,
  makePermix,
  permix,
  type Role,
  Unauthorized,
} from "@effect-bun-starter/domain";
import { recordDetails } from "@effect-bun-starter/domain/request-event";
import { Effect, Layer, Option } from "effect";
import { HttpServerRequest } from "effect/http";

import { captureDependency, measureQuery } from "./dependency-failure.js";
import { superadminEmailConfig } from "./resources.js";

const failure = () =>
  new AuthenticationUnavailable({
    message: "Authentication unavailable",
  });

const unauthorized = () =>
  new Unauthorized({ message: "Authentication required" });

/** An account's role, most powerful first. Better Auth stores emails in
 * lower case. The superadmin's email must be verified: anyone can sign up
 * with any address, and only the verification link proves who owns it.
 * The subquery names its tables in full: Drizzle drops the qualifier on
 * single-table selects, which would make `id` ambiguous. */
const roleOf = (superadminEmail: Option.Option<string>) =>
  sql<Role>`case
    when not ${user.emailVerified} then 'member'
    when ${Option.match(superadminEmail, {
      onNone: () => sql`false`,
      onSome: (email) => sql`${user.email} = ${email}`,
    })} then 'superadmin'
    when exists (select 1 from "admins" where "admins"."user_id" = "user"."id") then 'admin'
    else 'member' end`;

export const authenticationLayer = Layer.effect(
  Authentication,
  Effect.gen(function* makeAuthentication() {
    const auth = yield* Auth;
    const db = yield* Database;
    const superadminEmail = yield* superadminEmailConfig;

    return (httpEffect) =>
      Effect.gen(function* authenticate() {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const webRequest = yield* HttpServerRequest.toWeb(request).pipe(
          Effect.tapError(captureDependency),
          Effect.mapError(failure)
        );
        const session = yield* auth
          .userId(webRequest.headers)
          .pipe(Effect.tapError(captureDependency), Effect.mapError(failure));
        const userId = yield* session.pipe(Effect.fromOption(unauthorized));
        const [account] = yield* db
          .select({ role: roleOf(superadminEmail) })
          .from(user)
          .where(eq(user.id, userId))
          .pipe(
            measureQuery,
            Effect.tapError(captureDependency),
            Effect.mapError(failure)
          );
        const { role } = yield* Option.fromUndefinedOr(account).pipe(
          Effect.fromOption(unauthorized)
        );

        yield* recordDetails({ "account.role": role });
        return yield* httpEffect.pipe(
          Effect.provideService(CurrentAccount, { role, userId }),
          // A fresh Permix per request: its rules are this account's role.
          Effect.provideService(permix.Tag, makePermix(role))
        );
      }).pipe(Effect.withSpan("Authentication.authenticate"));
  })
);
