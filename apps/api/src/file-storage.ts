import {
  routes,
  withOperation,
} from "@effect-bun-starter/domain/request-event";
import { Context, Effect, Option, Result, Schema } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";

import { captureDependency } from "./dependency-failure.js";

export class FileStorageError extends Schema.TaggedError<FileStorageError>()(
  "FileStorageError",
  { cause: Schema.Defect() }
) {}

export class FileStorage extends Context.Service<
  FileStorage,
  {
    readonly put: (
      key: string,
      bytes: Uint8Array
    ) => Effect.Effect<void, FileStorageError>;
    readonly get: (
      key: string
    ) => Effect.Effect<Option.Option<Uint8Array>, FileStorageError>;
    readonly remove: (key: string) => Effect.Effect<void, FileStorageError>;
    readonly url: (key: string) => string;
  }
>()("@effect-bun-starter/api/FileStorage") {}

// ponytail: the only files the starter serves are re-encoded WebP images.
export const uploadsRouteLayer = HttpRouter.add(
  "GET",
  routes.upload.route,
  Effect.gen(function* serveUpload() {
    const { key = "" } = yield* HttpRouter.params;
    const storage = yield* FileStorage;
    const result = yield* Effect.result(storage.get(key));
    if (Result.isFailure(result)) {
      yield* captureDependency(result.failure);
      return HttpServerResponse.empty({ status: 503 });
    }
    return Option.match(result.success, {
      onNone: () => HttpServerResponse.empty({ status: 404 }),
      onSome: (bytes) =>
        HttpServerResponse.uint8Array(bytes, {
          contentType: "image/webp",
          headers: {
            "cache-control": "public, max-age=31536000, immutable",
            "x-content-type-options": "nosniff",
          },
        }),
    });
  }).pipe(withOperation(routes.upload))
);
