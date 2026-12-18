import { createFileRoute, redirect } from "@tanstack/react-router";
import { Effect, Match, Option, Schema } from "effect";

import {
  Authentication,
  authenticationModes,
  type AuthenticationMode,
} from "#/features/auth/sign-in-page";
import { getSession } from "#/server/session";
import { SplitScreen } from "#components/split-screen";
import { documentTitle, type Locale } from "#lib/i18n";
import type { Session } from "#lib/session-state";
import { encodedSitePath, SitePath } from "#lib/site-path";

/** `redirect` must stay on this site (see `SitePath`); `mode=signUp` opens
 * account creation. Each is read on its own, so a bad one keeps the other. */
const SignInSearch = Schema.Struct({
  mode: Schema.optional(Schema.Literal("signUp")),
  redirect: Schema.optional(SitePath),
});
const decodeMode = Schema.decodeUnknownOption(SignInSearch.fields.mode);
const decodeRedirect = Schema.decodeUnknownOption(SignInSearch.fields.redirect);

/** Where a signed-in account goes from here: `redirect`, else home. */
const afterSignIn = (
  locale: Locale,
  next: (typeof SignInSearch.Type)["redirect"]
) =>
  Option.match(Option.fromUndefinedOr(next), {
    onNone: () => `/${locale}`,
    onSome: encodedSitePath,
  });

/** Already signed in: go on to `href` instead. */
const leaveWhenSignedIn = (href: string) => (session: Session) =>
  Match.value(session).pipe(
    Match.when({ signedIn: true }, () => redirect({ href, throw: true })),
    Match.orElse(() => session)
  );

const modeOf = (search: typeof SignInSearch.Type): AuthenticationMode =>
  Option.getOrElse(
    Option.fromUndefinedOr(search.mode),
    (): AuthenticationMode => "signIn"
  );

const SignIn = () => {
  const { locale } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <SplitScreen locale={locale}>
      <Authentication
        locale={locale}
        next={afterSignIn(locale, search.redirect)}
        mode={modeOf(search)}
        onSwitchMode={(next) =>
          void navigate({ search: { redirect: search.redirect, ...next } })
        }
      />
    </SplitScreen>
  );
};

/** A visitor who is already signed in is sent on at once; one who signs in
 * here is sent on by the form. */
export const Route = createFileRoute("/$locale/sign-in")({
  component: SignIn,
  loaderDeps: ({ search }) => ({ redirect: search.redirect }),
  // Only on arrival: the form's own reload after signing in must not
  // redirect under it.
  shouldReload: ({ cause }) => cause === "enter",
  loader: ({ context, deps }) =>
    Effect.runPromise(
      Effect.promise(() => getSession()).pipe(
        Effect.map(
          leaveWhenSignedIn(afterSignIn(context.locale, deps.redirect))
        )
      )
    ),
  head: ({ match }) =>
    documentTitle(
      match.context.locale,
      (locale) => authenticationModes(locale)[modeOf(match.search)].title
    ),
  staticData: { isPrivate: true },
  validateSearch: (search: {
    readonly mode?: unknown;
    readonly redirect?: unknown;
  }): typeof SignInSearch.Type => ({
    mode: Option.getOrUndefined(decodeMode(search.mode)),
    redirect: Option.getOrUndefined(decodeRedirect(search.redirect)),
  }),
});
