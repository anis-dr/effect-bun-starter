import { StoresQuery, type StoresResponse } from "@effect-bun-starter/domain";
import { createServerFn } from "@tanstack/react-start";
import { Effect, Schema } from "effect";

import { runServerRequest } from "./request-context.server";
import { api } from "./server-api";

/** What the page shows: the stores the search found, or that the API
 * couldn't answer. */
type StoreListing =
  | { readonly status: "ok"; readonly stores: typeof StoresResponse.Type }
  | { readonly status: "unavailable" };

/**
 * The store list for this search, read on the server (ADR 0016: a public
 * page renders its content in the first HTML). An API that can't answer
 * reads as unavailable rather than breaking the page.
 */
export const getStores = createServerFn()
  .validator(Schema.decodeUnknownSync(StoresQuery))
  .handler(({ data }) =>
    runServerRequest(
      api.pipe(
        Effect.flatMap((client) => client.stores.list({ query: data })),
        Effect.map((stores): StoreListing => ({ status: "ok", stores })),
        Effect.orElseSucceed((): StoreListing => ({ status: "unavailable" }))
      )
    )
  );
