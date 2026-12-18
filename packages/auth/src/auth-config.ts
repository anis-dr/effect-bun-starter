import { Config, type Effect, Schema } from "effect";

/** One origin pair for Better Auth, CORS, SSR, uploads and browser requests.
 * Production uses the web domain and its api subdomain. */
export const localOriginsConfig = Config.all({
  apiPort: Config.Port("PORT").pipe(Config.withDefault(3002)),
  webPort: Config.Port("WEB_PORT").pipe(Config.withDefault(3000)),
}).pipe(
  Config.map(({ apiPort, webPort }) => ({
    api: `http://localhost:${apiPort}`,
    web: `http://localhost:${webPort}`,
    cookies: { enabled: false },
    apiPort,
    webPort,
  }))
);

const Domain = Schema.String.check(
  Schema.isPattern(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/u)
);

export const productionOriginsConfig = Config.schema(
  Domain,
  "PRODUCTION_DOMAIN"
).pipe(
  Config.map((domain) => ({
    api: `https://api.${domain}`,
    web: `https://${domain}`,
    cookies: { domain, enabled: true },
    domain,
  }))
);

export type AuthOrigins =
  | Effect.Success<typeof localOriginsConfig>
  | Effect.Success<typeof productionOriginsConfig>;
