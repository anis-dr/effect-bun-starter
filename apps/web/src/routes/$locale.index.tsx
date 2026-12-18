import type { StoresQuery } from "@effect-bun-starter/domain";
import { createFileRoute } from "@tanstack/react-router";
import { Option, Schema } from "effect";

import { storeSearch } from "#/features/stores/store-search";
import { Home } from "#/features/stores/stores-page";
import { getStores } from "#/server/stores";

/** Where an email confirmation link lands: sign-up asks for `?verified=1`,
 * and Better Auth adds `error=` when the link was bad or expired. */
const VerificationSearch = Schema.Struct({
  error: Schema.optional(Schema.String),
  verified: Schema.optional(Schema.Literal("1")),
});
const decodeVerified = Schema.decodeUnknownOption(
  VerificationSearch.fields.verified
);
const decodeError = Schema.decodeUnknownOption(VerificationSearch.fields.error);

export const Route = createFileRoute("/$locale/")({
  component: Home,
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ deps }) => getStores({ data: deps }),
  validateSearch: (search: {
    readonly error?: unknown;
    readonly q?: unknown;
    readonly verified?: unknown;
  }): typeof StoresQuery.Type & typeof VerificationSearch.Type => ({
    error: Option.getOrUndefined(decodeError(search.error)),
    q: Option.getOrUndefined(storeSearch(search.q)),
    verified: Option.getOrUndefined(decodeVerified(search.verified)),
  }),
});
