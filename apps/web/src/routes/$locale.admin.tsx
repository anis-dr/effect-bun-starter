import type { Role } from "@effect-bun-starter/domain";
import { createFileRoute } from "@tanstack/react-router";
import { Effect, Match, Option } from "effect";

import { AdminPage } from "#/features/admin/admin-page";
import { PendingPage } from "#components/site-shell";
import { documentTitle, m } from "#lib/i18n";
import { signedInOrSignIn } from "#lib/session-state";

/** The admin area: rendered in the browser (ADR 0016). The role comes from
 * `GET /admin/session`, read with the session; signed-out visitors go to
 * sign-in first and members get the refusal. The API checks every action
 * again. */
export const Route = createFileRoute("/$locale/admin")({
  component: AdminPage,
  loader: ({ context, location, parentMatchPromise }) =>
    Effect.runPromise(
      Effect.promise(() => parentMatchPromise).pipe(
        Effect.map((parent) =>
          signedInOrSignIn(
            Option.fromUndefinedOr(parent.loaderData),
            context.locale,
            location.href
          )
        )
      )
    ),
  head: ({ loaderData, match }) =>
    documentTitle(match.context.locale, (locale) =>
      Match.value(
        Option.getOrElse(
          Option.map(Option.fromUndefinedOr(loaderData), (data) => data.role),
          (): Role => "admin"
        )
      ).pipe(
        Match.when("member", () => m.accessDenied({}, { locale })),
        Match.orElse(() => m.admin({}, { locale }))
      )
    ),
  pendingComponent: PendingPage,
  ssr: false,
  staticData: { isPrivate: true },
});
