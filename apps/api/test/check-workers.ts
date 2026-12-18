// Run by scripts/stack.sh smoke against its own loopback listeners and database.
import { localOriginsConfig } from "@effect-bun-starter/auth";
import {
  AdminResponse,
  AdminSessionResponse,
  AvatarResponse,
} from "@effect-bun-starter/domain";
import { BunFileSystem, BunRuntime } from "@effect/platform-bun";
import { Config, Effect, FileSystem, Option, Schedule, Schema } from "effect";
import { SecureRandom } from "effect/crypto";

import { pngBytes } from "./png.js";

const check = Effect.fn("Smoke.check")(function* (
  ok: boolean,
  message: string
) {
  if (!ok) return yield* Effect.fail(message);
});

const request = Effect.fn("Smoke.request")(function* (
  url: string,
  status: number,
  init: RequestInit = {}
) {
  const result = yield* Effect.tryPromise({
    // oxlint-disable-next-line effect/noGlobals -- exercise the platform Request, redirects and raw Set-Cookie exactly as the Worker exposes them
    try: () => fetch(url, { ...init, redirect: "manual" }),
    catch: () => "Local Worker request failed",
  });
  yield* check(
    result.status === status,
    `Expected HTTP ${status}, received ${result.status}`
  );
  return result;
});

const encode = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const json = Effect.fn("Smoke.json")(function* <A, I>(
  response: Response,
  schema: Schema.Codec<A, I>
) {
  const body: unknown = yield* Effect.promise(() => response.json());
  return yield* Schema.decodeUnknownEffect(schema)(body).pipe(
    Effect.mapError(() => "Invalid Worker response")
  );
});

const mailDirectory = ".alchemy/local/email/text";
const mailLink = Effect.fn("Smoke.mailLink")(
  function* (prefix: string, existing: Set<string>) {
    const fs = yield* FileSystem.FileSystem;
    const names = yield* fs.readDirectory(mailDirectory);
    for (const name of names) {
      if (existing.has(name)) continue;
      const body = yield* fs.readFileString(`${mailDirectory}/${name}`);
      const link = body
        .split(/[\s\]]+/u)
        .find((word) => word.startsWith(prefix));
      if (link) {
        existing.add(name);
        return new URL(link);
      }
    }
    return yield* Effect.fail("Local auth email did not arrive");
  },
  Effect.retry({ schedule: Schedule.spaced("150 millis"), times: 50 })
);

const run = Effect.gen(function* smoke() {
  const { api, web } = yield* localOriginsConfig;
  const email = yield* Config.NonEmptyString("SUPERADMIN_EMAIL");
  const password = SecureRandom.uuidV4Unsafe();
  const name = "Café Marché";
  const post = (
    path: string,
    body: Record<string, string>,
    status = 200,
    cookie = ""
  ) =>
    request(api + path, status, {
      body: encode(body),
      method: "POST",
      headers: { cookie, "content-type": "application/json", origin: web },
    });

  const fs = yield* FileSystem.FileSystem;
  const existing = new Set<string>();
  if (yield* fs.exists(mailDirectory)) {
    for (const file of yield* fs.readDirectory(mailDirectory))
      existing.add(file);
  }
  const signedUp = yield* post("/api/auth/sign-up/email", {
    email,
    name: "Test Owner",
    password,
    callbackURL: web + "/en?verified=1",
  });
  const cookie = signedUp.headers.get("set-cookie")?.split(";")[0] ?? "";
  yield* check(
    cookie.length > 0 &&
      signedUp.headers.get("access-control-allow-origin") === web,
    "Missing session or incorrect CORS origin"
  );
  const headers = { cookie };
  const untrusted = yield* request(api + "/api/auth/sign-in/email", 403, {
    method: "POST",
    body: encode({ email, password }),
    headers: {
      ...headers,
      "content-type": "application/json",
      origin: "https://untrusted.example",
    },
  });
  yield* check(
    !untrusted.headers.has("access-control-allow-origin"),
    "Untrusted origin received credentialed CORS access"
  );
  const role = Effect.fn("Smoke.role")(function* (
    sessionCookie: string = cookie
  ) {
    const session = yield* request(api + "/admin/session", 200, {
      headers: { cookie: sessionCookie },
    });
    return (yield* json(session, AdminSessionResponse)).role;
  });
  yield* check((yield* role()) === "member", "Unverified account was elevated");
  yield* post("/stores", { name }, 403, cookie);
  const verification = yield* mailLink(
    api + "/api/auth/verify-email?",
    existing
  );
  const verified = yield* request(verification.href, 302);
  yield* check(
    verified.headers.get("location") === web + "/en?verified=1" &&
      (yield* role()) === "superadmin",
    "Email verification failed"
  );
  yield* post("/stores", { name }, 201, cookie);
  yield* post("/stores", { name }, 409, cookie);

  yield* post("/admin/admins", { email }, 403, cookie);
  const candidateEmail = "admin@example.com";
  const candidate = yield* post("/api/auth/sign-up/email", {
    email: candidateEmail,
    name: "Test Admin",
    password: SecureRandom.uuidV4Unsafe(),
    callbackURL: web + "/fr",
  });
  const candidateCookie =
    candidate.headers.get("set-cookie")?.split(";")[0] ?? "";
  yield* post("/admin/admins", { email: candidateEmail }, 409, cookie);
  const confirm = yield* mailLink(api + "/api/auth/verify-email?", existing);
  yield* request(confirm.href, 302);
  const appointment = yield* post(
    "/admin/admins",
    { email: candidateEmail },
    200,
    cookie
  );
  const { userId } = yield* json(appointment, AdminResponse);
  yield* check(
    (yield* role(candidateCookie)) === "admin",
    "Missing verified appointment"
  );
  yield* request(api + "/admin/admins", 403, {
    headers: { cookie: candidateCookie },
  });
  yield* request(api + "/admin/admins/" + userId, 204, {
    method: "DELETE",
    headers,
  });
  yield* check(
    (yield* role(candidateCookie)) === "member",
    "Revoked admin retained access"
  );
  const probe = SecureRandom.uuidV4Unsafe();
  for (const lang of ["en", "fr"]) {
    const page = yield* request(`${web}/${lang}?q=cafe&probe=${probe}`, 200, {
      headers,
    });
    const html = yield* Effect.promise(() => page.text());
    yield* check(
      html.includes(`lang="${lang}"`) &&
        html.includes(`>${name}<`) &&
        html.includes("Test Owner"),
      "Search did not render in the initial HTML"
    );
  }
  const pageTrace = SecureRandom.uuidV4Unsafe().replaceAll("-", "");
  const empty = yield* request(web + "/en?q=" + probe, 200, {
    headers: { traceparent: `00-${pageTrace}-1234567890abcdef-01` },
  });
  yield* check(
    !(yield* Effect.promise(() => empty.text())).includes(`>${name}<`),
    "Search ignored the query"
  );
  const preflight = yield* request(api + "/account/avatar", 204, {
    method: "OPTIONS",
    headers: { origin: web, "access-control-request-method": "PUT" },
  });
  yield* check(
    preflight.headers.get("access-control-allow-origin") === web &&
      preflight.headers.get("access-control-allow-credentials") === "true" &&
      preflight.headers.get("access-control-allow-methods")?.includes("PUT") ===
        true,
    "Avatar upload failed preflight"
  );
  const form = (bytes: Uint8Array<ArrayBuffer>) => {
    const body = new FormData();
    body.append(
      "image",
      new File([bytes], "avatar.png", { type: "image/png" })
    );
    return body;
  };
  yield* request(api + "/account/avatar", 422, {
    body: form(pngBytes.slice(0, 40)),
    headers,
    method: "PUT",
  });
  const upload = Effect.fn("Smoke.upload")(function* () {
    const saved = yield* request(api + "/account/avatar", 200, {
      body: form(pngBytes),
      headers,
      method: "PUT",
    });
    const { image } = yield* json(saved, AvatarResponse);
    yield* check(
      image.startsWith(api + "/uploads/") && image.endsWith("-200.webp"),
      "Wrong avatar origin or dimensions"
    );
    const served = yield* request(image, 200);
    const bytes = yield* Effect.promise(() => served.bytes());
    const info = yield* Effect.promise(() => new Bun.Image(bytes).metadata());
    yield* check(
      info.format === "webp" && info.width === 200,
      "Expected a resized WebP"
    );
    return image;
  });
  const first = yield* upload();
  const second = yield* upload();
  yield* request(first, 404);
  yield* request(api + "/account/avatar", 204, { headers, method: "DELETE" });
  yield* request(second, 404);

  yield* post("/api/auth/request-password-reset", {
    email,
    redirectTo: web + "/fr/reset-password",
  });
  const reset = yield* mailLink(api + "/api/auth/reset-password/", existing);
  const token = reset.pathname.split("/").at(-1) ?? "";
  const redirect = yield* request(reset.href, 302);
  const destination = redirect.headers.get("location") ?? "";
  yield* check(
    destination.startsWith(web + "/fr/reset-password?"),
    "Unexpected reset link destination"
  );
  yield* request(destination, 200);
  const newPassword = SecureRandom.uuidV4Unsafe();
  yield* post("/api/auth/reset-password", { token, newPassword });
  yield* request(api + "/admin/session", 401, { headers });
  yield* post("/api/auth/sign-in/email", { email, password: newPassword });
  const traceId = SecureRandom.uuidV4Unsafe().replaceAll("-", "");
  yield* request(api + "/missing?q=" + probe, 404, {
    headers: { traceparent: `00-${traceId}-1234567890abcdef-01` },
  });
  yield* request(web + "/en/not-found?q=" + probe, 404);
  // The Alchemy supervisor forwards Worker output asynchronously.
  const logPath = yield* Config.String("STACK_LOG");
  const log = yield* fs.readFileString(logPath).pipe(
    Effect.filterOrFail(
      (text) =>
        /WARN web http\.unmatched GET \* 404 \d+ms client_error .*trace_id=[a-f0-9]{32}/u.test(
          text
        ) &&
        /WARN api http\.unmatched GET \* 404 \d+ms client_error .*trace_id=[a-f0-9]{32}/u.test(
          text
        ),
      () => "Missing Worker response logs"
    ),
    Effect.retry({ schedule: Schedule.spaced("100 millis"), times: 30 })
  );
  const records = log.split("\n");
  // An anonymous render looks up its role through the API. Its 401 log
  // must carry the incoming page trace even without a configured collector.
  yield* check(
    records.filter(
      (line) =>
        line.includes("adminSession.me GET /admin/session 401 ") &&
        line.includes(`trace_id=${pageTrace}`)
    ).length === 1,
    "Missing web-to-API trace propagation"
  );
  yield* check(
    records.filter((line) => line.includes(`trace_id=${traceId}`)).length ===
      1 &&
      records.filter(
        (line) =>
          line.includes("adminStores.create POST /stores 409 ") &&
          line.includes("error.tag=StoreNameTaken")
      ).length === 1 &&
      records.filter(
        (line) =>
          line.includes("web web.stores GET /:locale 200 ") &&
          line.includes("search.active=true") &&
          line.includes("stores.count=1")
      ).length === 2 &&
      records.some(
        (line) =>
          line.includes("api stores.list GET /stores 200 ") &&
          line.includes("db.query.count=1")
      ) &&
      !/Dependency failed|api\.response|web\.response/u.test(log),
    "Expected one completion per request with safe operation-specific details"
  );
  const privateValues = [
    token,
    probe,
    cookie,
    candidateCookie,
    ...Option.toArray(Option.fromNullOr(confirm.searchParams.get("token"))),
    password,
    newPassword,
    ...Option.toArray(
      Option.fromNullOr(verification.searchParams.get("token"))
    ),
  ];
  yield* check(
    privateValues.every((value) => !log.includes(value)),
    "A credential or query value reached a log"
  );
  yield* Effect.logInfo("Worker smoke checks passed");
});

BunRuntime.runMain(run.pipe(Effect.provide(BunFileSystem.layer)));
