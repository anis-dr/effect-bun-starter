import { createFileRoute } from "@tanstack/react-router";
import { Effect, Option } from "effect";

import { Account } from "#/features/account/account-page";
import { PendingPage } from "#components/site-shell";
import { documentTitle, m } from "#lib/i18n";
import { signedInOrSignIn } from "#lib/session-state";

/** One account's own page: rendered in the browser (ADR 0016), signed-out
 * visitors go to sign-in first. */
export const Route = createFileRoute("/$locale/account")({
  component: Account,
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
  head: ({ match }) =>
    documentTitle(match.context.locale, (locale) => m.account({}, { locale })),
  pendingComponent: PendingPage,
  ssr: false,
  staticData: { isPrivate: true },
});
