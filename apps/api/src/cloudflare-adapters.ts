import type * as Cloudflare from "@alchemy.run/cloudflare";
import { MailError, Mailer } from "@effect-bun-starter/email";
import { RuntimeContext } from "alchemy/RuntimeContext";
import { Effect, Layer, Option, Stream } from "effect";

import { FileStorage, FileStorageError } from "./file-storage.js";
import { ImageDecodeError, ImageProcessor } from "./image-processor.js";

// The Alchemy bridge supplies this context for each fetch. Binding I/O
// stays inside the request, even when the layer is shared by the isolate.
const inRequest = Effect.provide(RuntimeContext.phantom);
const storageError = (cause: unknown) => new FileStorageError({ cause });
const decodeError = (cause: unknown) => new ImageDecodeError({ cause });

export const bucketLayer = (
  bucket: Cloudflare.R2.ReadWriteBucketClient,
  origin: string
) =>
  Layer.succeed(
    FileStorage,
    FileStorage.of({
      get: (key) =>
        bucket
          .get(key)
          .pipe(
            Effect.map(Option.fromNullishOr),
            Effect.map(Option.map((object) => object.bytes())),
            Effect.flatMap(Effect.transposeOption),
            Effect.mapError(storageError),
            inRequest
          ),
      put: (key, bytes) =>
        bucket
          .put(key, bytes, { httpMetadata: { contentType: "image/webp" } })
          .pipe(Effect.asVoid, Effect.mapError(storageError), inRequest),
      remove: (key) =>
        bucket.delete(key).pipe(Effect.mapError(storageError), inRequest),
      url: (key) => `${origin}/uploads/${key}`,
    })
  );

export const imagesLayer = (images: Cloudflare.Images.ImagesClient) =>
  ImageProcessor.layer({
    width: (bytes) =>
      images.info(Stream.make(bytes)).pipe(
        Effect.filterOrFail(
          <A extends object>(
            info: A
          ): info is Extract<A, { readonly width: number }> => "width" in info
        ),
        Effect.map((info) => info.width),
        Effect.mapError(decodeError),
        inRequest
      ),
    webp: (bytes, { quality, width }) =>
      images.input(Stream.make(bytes)).pipe(
        Effect.flatMap((image) =>
          Option.match(width, {
            onNone: () => image,
            onSome: (value) => image.transform({ width: value }),
          }).output({ format: "image/webp", quality })
        ),
        Effect.flatMap((result) => result.response),
        Effect.flatMap((response) =>
          Effect.tryPromise(() => response.arrayBuffer())
        ),
        Effect.map((buffer) => new Uint8Array(buffer)),
        Effect.mapError(decodeError),
        inRequest
      ),
  });

export const emailLayer = (sender: Cloudflare.Email.SendClient, from: string) =>
  Layer.succeed(
    Mailer,
    Mailer.of({
      send: Effect.fn("Mailer.send")(function* (to, message) {
        yield* sender.send({ ...message, from, to }).pipe(
          Effect.mapError((cause) => new MailError({ cause })),
          inRequest
        );
      }),
    })
  );
