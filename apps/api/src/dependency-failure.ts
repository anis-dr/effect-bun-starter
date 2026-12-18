import type { AuthReadError } from "@effect-bun-starter/auth";
import {
  databaseErrorMetadata,
  type DatabaseQueryError,
} from "@effect-bun-starter/database";
import {
  recordDetails,
  recordQuery,
} from "@effect-bun-starter/domain/request-event";
import { Duration, Effect, Match } from "effect";
import type { HttpServerError } from "effect/http";
import type { SqlError } from "effect/sql";

import type { FileStorageError } from "./file-storage.js";
import type { ImageServiceError } from "./image-processor.js";

type DependencyError =
  | ImageServiceError
  | DatabaseQueryError
  | AuthReadError
  | FileStorageError
  | SqlError.SqlError
  | HttpServerError.RequestError;

// Count individual Drizzle statements, including failed attempts and statements
// inside transactions. This also runs when tracing is disabled.
export const measureQuery = <A, E, R>(query: Effect.Effect<A, E, R>) =>
  query.pipe(
    Effect.exit,
    Effect.timed,
    Effect.tap(([duration]) =>
      recordQuery(Math.round(Duration.toMillis(duration)))
    ),
    Effect.flatMap(([, result]) => result)
  );

function databaseFailure(failure: DatabaseQueryError | SqlError.SqlError) {
  const metadata = databaseErrorMetadata(failure);
  return recordDetails({
    ...metadata,
    dependency: "database",
    errorType: failure._tag,
  });
}

// Keep the public response decision with its handler. Only classified causes
// and validated driver metadata enter the event, never the exception.
export const captureDependency = (error: DependencyError) =>
  Match.value(error).pipe(
    Match.tag("EffectDrizzleQueryError", "SqlError", databaseFailure),
    Match.tag("FileStorageError", (failure) =>
      recordDetails({ dependency: "storage", errorType: failure._tag })
    ),
    Match.tag("ImageServiceError", (failure) =>
      recordDetails({ dependency: "images", errorType: failure._tag })
    ),
    Match.tag("AuthReadError", (failure) =>
      recordDetails({ dependency: "auth", errorType: failure._tag })
    ),
    Match.orElse(() =>
      recordDetails({ dependency: "http", errorType: "RequestError" })
    )
  );

// Only for selective catch branches. Expected domain errors pass through.
export const translateDependency =
  <E>(failure: () => E) =>
  (cause: DependencyError) =>
    Effect.gen(function* translate() {
      yield* captureDependency(cause);
      return yield* Effect.fail(failure());
    });
