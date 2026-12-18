import { Auth, localOriginsConfig } from "@effect-bun-starter/auth";
import { Database } from "@effect-bun-starter/database";
import { Mailer, type RenderedEmail } from "@effect-bun-starter/email";
import { assert } from "@effect/vitest";
import {
  ConfigProvider,
  Context,
  Effect,
  Config,
  Redacted,
  Layer,
  Option,
  Schedule,
  Schema,
} from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpEffect } from "effect/http";

import { apiHandler } from "../src/api.js";
import { FileStorage } from "../src/file-storage.js";
import { testImageLayer } from "./image-codec.js";

export { pngBytes } from "./png.js";

/** The account the test app treats as superadmin (`SUPERADMIN_EMAIL`). */
export const testSuperadminEmail = "superadmin@test.example.com";

/** Every email the test app sent, oldest first. */
export const sentMail: Array<{
  readonly email: RenderedEmail;
  readonly to: string;
}> = [];

const recordingMailerLayer = Layer.succeed(
  Mailer,
  Mailer.of({
    send: (to, email) =>
      Effect.sync(() => {
        sentMail.push({ email, to });
      }),
  })
);

// Keep cookies valid across the separate database connections used to
// exercise failures in one test module.
const signingSecret = Redacted.make(SecureRandom.uuidV4Unsafe());

const makeTestApp = Effect.gen(function* makeTestApp() {
  const origins = yield* localOriginsConfig;
  const url = Config.Redacted("DATABASE_URL").pipe(Effect.orDie);
  const stored = new Map<string, Uint8Array>();
  const storageLayer = Layer.succeed(
    FileStorage,
    FileStorage.of({
      get: (key) => Effect.succeed(Option.fromUndefinedOr(stored.get(key))),
      put: (key, bytes) =>
        Effect.sync(() => {
          stored.set(key, bytes);
        }),
      remove: (key) =>
        Effect.sync(() => {
          stored.delete(key);
        }),
      url: (key) => `${origins.api}/uploads/${key}`,
    })
  );
  const authLayer = Auth.layer(origins, url, Option.some(signingSecret)).pipe(
    Layer.provide(recordingMailerLayer)
  );
  const handle = yield* apiHandler(
    origins.web,
    Layer.mergeAll(
      authLayer,
      Database.layer,
      storageLayer,
      testImageLayer,
      SecureRandom.layerWebCrypto
    )
  );
  const context = yield* Effect.context<never>();
  const handler = HttpEffect.toWebHandler(handle);
  return {
    request: Effect.fn("TestApp.request")((request: Request) =>
      Effect.promise(() => handler(request, context))
    ),
  };
}).pipe(
  Effect.provide(
    ConfigProvider.layerAdd(
      ConfigProvider.fromUnknown({
        ALCHEMY_DEV: "true",
        SUPERADMIN_EMAIL: testSuperadminEmail,
        PORT: "3002",
        WEB_PORT: "3000",
      }),
      { asPrimary: true }
    )
  )
);

export class TestApp extends Context.Service<
  TestApp,
  {
    readonly request: (request: Request) => Effect.Effect<Response>;
  }
>()("@effect-bun-starter/api/TestApp") {
  /** The whole API over the test database, disposed with the layer. */
  static readonly layer = Layer.effect(TestApp, makeTestApp);
}

export const encodeJson = Schema.encodeSync(
  Schema.fromJsonString(Schema.Unknown)
);

export const decodeJson = Effect.fn("TestApp.decodeJson")(function* <A, I, R>(
  schema: Schema.Codec<A, I, R>,
  response: Response
) {
  const body: unknown = yield* Effect.promise(() => response.json());
  return yield* Schema.decodeUnknownEffect(schema)(body);
});

const SignUpResponse = Schema.Struct({
  user: Schema.Struct({ id: Schema.String }),
});

/** Creates an account through Better Auth, as the web app does, and returns
 * its session cookie. Mail recorded for an earlier account with this email
 * is dropped, so `mailTo` sees only this account's. */
export const signUp = Effect.fn("TestApp.signUp")(function* (email: string) {
  const app = yield* TestApp;
  const kept = sentMail.filter((mail) => mail.to !== email);
  sentMail.splice(0, sentMail.length, ...kept);
  const response = yield* app.request(
    new Request("http://localhost:3002/api/auth/sign-up/email", {
      body: encodeJson({ email, name: "Test Account", password: "Test123!pw" }),
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      method: "POST",
    })
  );
  assert.strictEqual(response.status, 200);
  const body = yield* decodeJson(SignUpResponse, response);
  const cookie = Option.fromNullishOr(response.headers.get("set-cookie")).pipe(
    Option.flatMap((header) => Option.fromUndefinedOr(header.split(";", 1)[0]))
  );
  assert(Option.isSome(cookie));
  return { cookie: cookie.value, email, userId: body.user.id };
});

/** The mails sent to `to` whose subject is `subject`; waits until at least
 * one arrived, since Better Auth sends them in the background (tests that
 * wait need the real clock: `excludeTestServices`). */
export const mailTo = Effect.fn("TestApp.mailTo")(function* (
  to: string,
  subject: string
) {
  return yield* Effect.suspend(() =>
    Effect.succeed(
      sentMail.filter(
        (mail) => mail.to === to && mail.email.subject === subject
      )
    )
  ).pipe(
    Effect.filterOrFail((mails) => mails.length > 0),
    Effect.retry({ schedule: Schedule.spaced("20 millis"), times: 100 })
  );
});

/** Opens the verification link mailed to `email` at sign-up, as its owner
 * does from the inbox. */
export const verifyEmail = Effect.fn("TestApp.verifyEmail")(function* (
  email: string
) {
  const app = yield* TestApp;
  const [mail] = yield* mailTo(email, "Confirm your email");
  assert.isDefined(mail);
  const link = Option.fromNullishOr(
    /http:\/\/localhost:3002\/api\/auth\/verify-email\?[^\s\]]+/u.exec(
      mail.email.text
    )
  );
  assert(Option.isSome(link));
  const response = yield* app.request(new Request(link.value[0]));
  assert.strictEqual(response.status, 302);
});
