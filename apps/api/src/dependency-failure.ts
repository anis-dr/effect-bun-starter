import type { AuthReadError } from "@effect-bun-starter/auth";
import {
  databaseErrorMetadata,
  type DatabaseQueryError,
} from "@effect-bun-starter/database";
import { Effect, type PlatformError } from "effect";
import type { HttpServerError } from "effect/http";

import type { FileStorageError } from "./file-storage.js";

type DependencyError =
  | DatabaseQueryError
  | AuthReadError
  | FileStorageError
  | PlatformError.PlatformError
  | HttpServerError.RequestError;

/** Log the failing operation and a closed set of error tags, never the
 * exception itself. Drizzle messages contain SQL and driver causes can
 * include parameter values. */
export const unavailable = <E>(operation: string, response: () => E) =>
  Effect.fn("Dependency.unavailable")(function* (error: DependencyError) {
    const metadata = databaseErrorMetadata(error);
    yield* Effect.logError("Dependency failed").pipe(
      Effect.annotateLogs({
        operation,
        errorType: error._tag,
        ...metadata,
      })
    );
    return yield* Effect.fail(response());
  });
