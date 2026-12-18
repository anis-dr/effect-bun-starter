import { Images } from "@alchemy.run/cloudflare";
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";

import { imagesLayer } from "../src/cloudflare-adapters.js";
import { ImageProcessor } from "../src/image-processor.js";
import { pngBytes } from "./png.js";

for (const [code, expected] of [
  [9412, "UnsupportedImage"],
  [9520, "UnsupportedImage"],
  [9413, "ImageTooLarge"],
  [9523, "ImageServiceError"],
  [9422, "ImageServiceError"],
] satisfies [number, string][]) {
  layer(
    imagesLayer({
      raw: Effect.die("unexpected raw access"),
      input: () => Effect.die("unexpected conversion"),
      info: () =>
        Effect.fail(
          new Images.ImagesError({
            code,
            message: "untrusted",
            cause: "untrusted",
          })
        ),
    })
  )((it) => {
    it.effect(`classifies Images response ${code} as ${expected}`, () =>
      Effect.gen(function* () {
        const images = yield* ImageProcessor;
        const failure = yield* Effect.flip(images.process(pngBytes, [128]));
        assert.strictEqual(failure._tag, expected);
      })
    );
  });
}
