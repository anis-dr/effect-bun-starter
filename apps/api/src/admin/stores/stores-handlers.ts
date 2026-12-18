import {
  Database,
  type DatabaseQueryError,
  isUniqueViolation,
  stores,
} from "@effect-bun-starter/database";
import {
  allow,
  Api,
  StoreNameTaken,
  StoresUnavailable,
} from "@effect-bun-starter/domain";
import { Effect, Match, Option } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { unavailable } from "../../dependency-failure.js";

const failure = () => new StoresUnavailable({ message: "Stores unavailable" });

/** A failed insert: a taken name is 409, anything else is 503. */
const createFailure = (error: DatabaseQueryError) =>
  Match.value(error).pipe(
    Match.when(
      (conflict) => isUniqueViolation(conflict, "stores_name_key"),
      () =>
        Effect.fail(
          new StoreNameTaken({ message: "Another store has this name" })
        )
    ),
    Match.orElse(unavailable("AdminStores.create", failure))
  );

export const adminStoresLayer = HttpApiBuilder.group(
  Api,
  "adminStores",
  (handlers) =>
    handlers.handle("create", ({ payload }) =>
      Effect.gen(function* createStore() {
        yield* allow("store.create");
        const db = yield* Database;
        const [store] = yield* db
          .insert(stores)
          .values({ name: payload.name })
          .returning({ id: stores.id, name: stores.name })
          .pipe(Effect.catch(createFailure));
        return yield* Option.fromUndefinedOr(store).pipe(
          Effect.fromOption(failure)
        );
      }).pipe(Effect.withSpan("AdminStores.create"))
    )
);
