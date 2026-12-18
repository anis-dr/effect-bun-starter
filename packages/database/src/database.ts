import { SqlState } from "@effect-bun-starter/domain/request-event";
import { PgClient } from "@effect/sql-pg";
import * as PgDrizzle from "drizzle-orm/effect-postgres";
import { Cause, Config, Context, Effect, Layer, Option, Schema } from "effect";
import { SqlError } from "effect/sql";

export type DatabaseClient = PgDrizzle.EffectPgDatabase & {
  readonly $client: PgClient.PgClient;
};

const pgClientLayer = Layer.unwrap(
  Effect.gen(function* makePgClientLayer() {
    const url = yield* Config.Redacted("DATABASE_URL");

    return PgClient.layer({
      applicationName: "effect-bun-starter-api",
      url,
    });
  })
);

export class Database extends Context.Service<Database, DatabaseClient>()(
  "@effect-bun-starter/database/Database"
) {
  /** Drizzle over the Postgres client supplied by the host. */
  static readonly layerClient = Layer.effect(
    Database,
    PgDrizzle.make().pipe(Effect.provide(PgDrizzle.DefaultServices))
  );

  /** Direct connections for scripts and tests. */
  static readonly layer = Database.layerClient.pipe(
    Layer.provide(pgClientLayer)
  );
}

type QueryFailure = { readonly cause?: unknown };

const sqlErrorOf = (error: QueryFailure) => {
  if (SqlError.isSqlError(error)) return Option.some(error);
  const { cause } = error;
  if (!Cause.isCause(cause)) return Option.none<SqlError.SqlError>();
  return Cause.findErrorOption(cause).pipe(Option.filter(SqlError.isSqlError));
};

const hasSqlState = Schema.is(
  Schema.Struct({
    code: SqlState,
  })
);

/** Only a PostgreSQL SQLSTATE is safe to copy from a driver error. */
export const databaseErrorMetadata = (error: QueryFailure) =>
  Option.match(sqlErrorOf(error), {
    onNone: () => ({}),
    onSome: ({ reason, isRetryable }) => ({
      reason: reason._tag,
      retryable: isRetryable,
      ...(hasSqlState(reason.cause) && { sqlState: reason.cause.code }),
    }),
  });

/** True when a query failed on the named unique constraint. */
export const isUniqueViolation = (error: QueryFailure, constraint: string) =>
  Option.exists(
    sqlErrorOf(error),
    ({ reason }) =>
      reason._tag === "UniqueViolation" && reason.constraint === constraint
  );
