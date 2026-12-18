import { Config, ConfigProvider, Effect } from "effect";

const apiBaseUrlConfig = Config.String("VITE_API_URL").pipe(
  Config.withDefault("http://localhost:3002"),
  Config.map((url) => url.replace(/\/+$/u, ""))
);

export const apiBaseUrl = Effect.runSync(
  apiBaseUrlConfig.pipe(
    Effect.provide(
      ConfigProvider.layer(ConfigProvider.fromUnknown(import.meta.env))
    )
  )
);
