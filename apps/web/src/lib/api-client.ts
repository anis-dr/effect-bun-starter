import { Api } from "@effect-bun-starter/domain";
import { Layer } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { AtomHttpApi } from "effect/reactivity";

import { apiBaseUrl } from "./api-base-url";

const browserHttpClientLayer = FetchHttpClient.layer.pipe(
  Layer.provide(
    Layer.merge(
      Layer.succeed(FetchHttpClient.RequestInit, {
        credentials: "include",
      }),
      // Browser OpenTelemetry owns cross-origin propagation for these fetches.
      Layer.succeed(HttpClient.TracerPropagationEnabled, false)
    )
  )
);

export class ApiClient extends AtomHttpApi.Service<ApiClient>()(
  "@effect-bun-starter/web/ApiClient",
  {
    api: Api,
    baseUrl: apiBaseUrl,
    httpClient: browserHttpClientLayer,
  }
) {}
