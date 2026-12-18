import type { AuthReadError } from "@effect-bun-starter/auth";
import {
  databaseErrorMetadata,
  type DatabaseQueryError,
} from "@effect-bun-starter/database";
import { Effect } from "effect";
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

/** Log the failing operation and a closed set of error tags, never the
 * exception itself. Drizzle messages contain SQL and driver causes can
 * include parameter values. */
export const reportDependencyFailure = (
  operation: string,
  error: DependencyError
) => {
  const metadata = databaseErrorMetadata(error);
  return Effect.logError("Dependency failed").pipe(
    Effect.annotateLogs({ operation, errorType: error._tag, ...metadata })
  );
};

export const unavailable = <E>(operation: string, response: () => E) =>
  Effect.fn("Dependency.unavailable")(function* (error: DependencyError) {
    yield* reportDependencyFailure(operation, error);
    return yield* Effect.fail(response());
  });
