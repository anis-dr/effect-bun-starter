import { AsyncLocalStorage } from "node:async_hooks";

import { BetterAuth, Database as AuthDatabase } from "@alchemy.run/better-auth";
import {
  account,
  session,
  user,
  verification,
} from "@effect-bun-starter/database";
import {
  type LinkEmailProps,
  Mailer,
  type RenderedEmail,
  renderResetPasswordEmail,
  renderVerifyEmail,
} from "@effect-bun-starter/email";
import { RuntimeContext } from "alchemy/RuntimeContext";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Scope } from "effect";
import {
  Config,
  Context,
  Effect,
  Layer,
  Option,
  Redacted,
  Schema,
} from "effect";
import { HttpServerRequest, HttpServerResponse } from "effect/http";
import { Pool } from "pg";

import type { AuthOrigins } from "./auth-config.js";
import { localeOfLink } from "./link-locale.js";

export class AuthReadError extends Schema.TaggedError<AuthReadError>()(
  "AuthReadError",
  {
    cause: Schema.Defect(),
  }
) {}

export type AuthenticatedUserId = string;

// Better Auth needs a promise-based adapter over the existing Drizzle tables.
// Alchemy evaluates runtime once per event and closes this pool with the event.
const authDatabaseLayer = (
  url: Effect.Effect<Redacted.Redacted<string>, never, RuntimeContext>
) =>
  Layer.succeed(
    AuthDatabase,
    AuthDatabase.of({
      provider: "postgres",
      runtime: Effect.gen(function* openAuthDatabase() {
        const connectionString = Redacted.value(yield* url);
        const open = Effect.sync(() => new Pool({ connectionString, max: 1 }));
        const pool = yield* Effect.acquireRelease(open, (opened) =>
          Effect.promise(() => opened.end())
        );
        return drizzleAdapter(drizzle({ client: pool }), {
          provider: "pg",
          schema: { account, session, user, verification },
          transaction: true,
        });
      }),
    })
  );

const inRequest = Effect.provide(RuntimeContext.phantom);

const makeAuth = Effect.fn("Auth.make")(function* (
  origins: AuthOrigins,
  secret: Option.Option<Redacted.Redacted<string>>
) {
  const mailer = yield* Mailer;
  const appName = yield* Config.String("APP_NAME").pipe(
    Config.withDefault("App")
  );
  // Alchemy tracks Better Auth background promises with the event lifetime.
  // A detached fiber could be cancelled before the mail reaches the binding.
  // Better Auth invokes mail callbacks from a promise. Capture the context
  // of the initiating fetch, never the shared layer's initialization span.
  const requests = new AsyncLocalStorage<Context.Context<never>>();
  const mailLink =
    (
      render: (
        props: LinkEmailProps
      ) => Effect.Effect<RenderedEmail, never, never>
    ) =>
    ({
      url,
      user: account,
    }: {
      readonly url: string;
      readonly user: { readonly email: string; readonly name: string };
    }) =>
      Effect.runPromiseWith(requests.getStore() ?? Context.empty())(
        render({
          appName,
          locale: localeOfLink(url),
          name: account.name,
          url,
        }).pipe(
          Effect.flatMap((email) => mailer.send(account.email, email)),
          Effect.catchCause(() => Effect.logError("Link email failed")),
          Effect.annotateLogs({ operation: "Auth.mailLink" })
        )
      );
  const signing = Option.match(secret, {
    onNone: () => ({}),
    onSome: (value) => ({ secret: value }),
  });
  const auth = yield* BetterAuth({
    advanced: { crossSubDomainCookies: origins.cookies },
    baseURL: origins.api,
    // Drizzle migrations own the tables. Alchemy owns the stable signing secret.
    migrate: false,
    logger: { disabled: true },
    onAPIError: { throw: true },
    ...signing,
    emailAndPassword: {
      enabled: true,
      // A reset proves control of the email; end every other session.
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: mailLink(renderResetPasswordEmail),
    },
    // Proves the account owns its address; sign-in doesn't wait for it, but
    // roles picked by email (the superadmin, appointed admins) do.
    emailVerification: {
      sendOnSignUp: true,
      sendVerificationEmail: mailLink(renderVerifyEmail),
    },
    trustedOrigins: [origins.web],
  });

  return {
    handle: Effect.gen(function* handleAuth() {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const web = yield* HttpServerRequest.toWeb(request).pipe(Effect.orDie);
      const instance = yield* auth.auth.pipe(inRequest);
      const context = yield* Effect.context<never>();
      const response = yield* Effect.promise(() =>
        requests.run(context, () => instance.handler(web))
      );
      return HttpServerResponse.fromWeb(response);
    }),
    userId: Effect.fn("Auth.userId")((headers: Headers) =>
      auth.getSession(headers).pipe(
        Effect.mapError((cause) => new AuthReadError({ cause })),
        Effect.map((activeSession) =>
          Option.map(
            Option.fromNullishOr(activeSession),
            ({ user: owner }) => owner.id
          )
        ),
        inRequest
      )
    ),
  };
});

export class Auth extends Context.Service<
  Auth,
  {
    readonly handle: Effect.Effect<
      HttpServerResponse.HttpServerResponse,
      never,
      HttpServerRequest.HttpServerRequest | Scope.Scope
    >;
    readonly userId: (
      headers: Headers
    ) => Effect.Effect<Option.Option<AuthenticatedUserId>, AuthReadError>;
  }
>()("@effect-bun-starter/auth/Auth") {
  static readonly layer = (
    origins: AuthOrigins,
    url: Effect.Effect<Redacted.Redacted<string>, never, RuntimeContext>,
    secret: Option.Option<Redacted.Redacted<string>> = Option.none()
  ) =>
    Layer.effect(Auth, makeAuth(origins, secret)).pipe(
      Layer.provide(authDatabaseLayer(url))
    );
}
