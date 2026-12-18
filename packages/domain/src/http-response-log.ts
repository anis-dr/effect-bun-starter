import { Effect, Match, Schema } from "effect";

// A route, query, header or exception can contain a credential. Only these
// bounded fields cross the logging boundary on either Worker.
const isMethod = Schema.is(
  Schema.Literals(["GET", "POST", "PUT", "HEAD", "PATCH", "OPTIONS", "DELETE"])
);
export const logHttpResponse = Effect.fn("HttpResponse.log")(function* (
  service: "api" | "web",
  method: string,
  status: number
) {
  const level = Match.value(status).pipe(
    Match.when(
      (value) => value >= 500,
      (): "Error" => "Error"
    ),
    Match.when(
      (value) => value >= 400,
      (): "Warn" => "Warn"
    ),
    Match.orElse((): "Info" => "Info")
  );
  const verb = Match.value(method).pipe(
    Match.when(isMethod, (value) => value),
    Match.orElse(() => "OTHER")
  );
  yield* Effect.logWithLevel(level)(`${service}.response`).pipe(
    Effect.annotateLogs({ "http.method": verb, "http.status": status })
  );
});
