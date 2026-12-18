import { Config, ConfigProvider, Effect } from "effect";

const apiBaseUrlConfig = Config.NonEmptyString("VITE_API_URL").pipe(
  Config.map((url) => url.replace(/\/+$/u, ""))
);

export const apiBaseUrl = Effect.runSync(
  apiBaseUrlConfig.pipe(
    Effect.provide(
      ConfigProvider.layer(ConfigProvider.fromUnknown(import.meta.env))
    )
  )
);
