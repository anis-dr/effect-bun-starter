import { Effect, Option } from "effect";

import {
  ImageProcessor,
  type ImageCodec,
  ImageDecodeError,
} from "../src/image-processor.js";
const undecodable = (cause: unknown) => new ImageDecodeError({ cause });

/** Bun's built-in codec (libwebp, lanczos3 resize), so no image library is
 * installed. */
const bunCodec: ImageCodec = {
  webp: (bytes, { quality, width }) =>
    Effect.tryPromise({
      catch: undecodable,
      try: () =>
        Option.match(width, {
          onNone: () => new Bun.Image(bytes),
          onSome: (copyWidth) => new Bun.Image(bytes).resize(copyWidth),
        })
          .webp({ quality })
          .bytes(),
    }),
  width: (bytes) =>
    Effect.tryPromise({
      catch: undecodable,
      try: () => new Bun.Image(bytes).metadata(),
    }).pipe(Effect.map((metadata) => metadata.width)),
};

export const testImageLayer = ImageProcessor.layer(bunCodec);
