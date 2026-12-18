import {
  Database,
  asc,
  matchesSearch,
  rankSearch,
  stores,
} from "@effect-bun-starter/database";
import { Api, StoresUnavailable } from "@effect-bun-starter/domain";
import { recordDetails } from "@effect-bun-starter/domain/request-event";
import { Effect, Option } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { captureDependency, measureQuery } from "../../dependency-failure.js";

export const storesLayer = HttpApiBuilder.group(Api, "stores", (handlers) =>
  handlers.handle("list", ({ query }) =>
    Effect.gen(function* listStores() {
      const db = yield* Database;
      const search = Option.fromUndefinedOr(query.q).pipe(
        Option.filter((text) => text.length > 0)
      );

      yield* recordDetails({ "search.active": Option.isSome(search) });
      return yield* db
        .select({
          id: stores.id,
          name: stores.name,
        })
        .from(stores)
        .where(
          Option.getOrUndefined(
            Option.map(search, (text) => matchesSearch(stores.name, text))
          )
        )
        .orderBy(
          ...Option.toArray(
            Option.map(search, (text) => rankSearch(stores.name, text))
          ),
          asc(stores.name)
        )
        .pipe(
          measureQuery,
          Effect.tapError(captureDependency),
          Effect.mapError(
            () => new StoresUnavailable({ message: "Stores unavailable" })
          ),
          Effect.tap((rows) => recordDetails({ "stores.count": rows.length }))
        );
    })
  )
);
