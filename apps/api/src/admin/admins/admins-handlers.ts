import { admins, Database, eq, user } from "@effect-bun-starter/database";
import {
  AccountNotFound,
  AccountNotVerified,
  AdminUnavailable,
  allow,
  Api,
  CurrentAccount,
  Forbidden,
} from "@effect-bun-starter/domain";
import { Effect, Option } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import {
  captureDependency,
  measureQuery,
  translateDependency,
} from "../../dependency-failure.js";

const failure = () => new AdminUnavailable({ message: "Admin unavailable" });

const adminFields = { email: user.email, name: user.name, userId: user.id };

export const adminAdminsLayer = HttpApiBuilder.group(
  Api,
  "adminAdmins",
  (handlers) =>
    handlers
      .handle("list", () =>
        Effect.gen(function* listAdmins() {
          yield* allow("admin.list");
          const db = yield* Database;
          return yield* db
            .select(adminFields)
            .from(admins)
            .innerJoin(user, eq(user.id, admins.userId))
            .orderBy(admins.appointedAt, admins.userId)
            .pipe(
              measureQuery,
              Effect.tapError(captureDependency),
              Effect.mapError(failure)
            );
        })
      )
      .handle("appoint", ({ payload }) =>
        Effect.gen(function* appointAdmin() {
          yield* allow("admin.appoint");
          const db = yield* Database;
          const actor = yield* CurrentAccount;
          // Lock the account until the appointment commits so its address
          // and verification state cannot change between the check and insert.
          return yield* db.$client
            .withTransaction(
              Effect.gen(function* appointVerified() {
                const [candidate] = yield* db
                  .select({ ...adminFields, emailVerified: user.emailVerified })
                  .from(user)
                  .where(eq(user.email, payload.email.toLowerCase()))
                  .for("update")
                  .pipe(measureQuery);
                const found = yield* Option.fromUndefinedOr(candidate).pipe(
                  Effect.fromOption(
                    () =>
                      new AccountNotFound({
                        message: "No account has this email",
                      })
                  )
                );
                // The configured owner must not retain an appointment after rotation.
                if (found.userId === actor.userId)
                  return yield* new Forbidden({
                    message: "Cannot appoint yourself",
                  });
                if (!found.emailVerified) {
                  return yield* new AccountNotVerified({
                    message: "This account has not verified its email",
                  });
                }
                yield* db
                  .insert(admins)
                  .values({ userId: found.userId })
                  .onConflictDoNothing()
                  .pipe(measureQuery);
                return {
                  email: found.email,
                  name: found.name,
                  userId: found.userId,
                };
              })
            )
            .pipe(
              Effect.catchTag(
                ["EffectDrizzleQueryError", "SqlError"],
                translateDependency(failure)
              )
            );
        })
      )
      .handle("remove", ({ params }) =>
        Effect.gen(function* removeAdmin() {
          yield* allow("admin.remove");
          const db = yield* Database;
          yield* db
            .delete(admins)
            .where(eq(admins.userId, params.userId))
            .pipe(
              measureQuery,
              Effect.tapError(captureDependency),
              Effect.mapError(failure)
            );
        })
      )
);
