import { createFileRoute } from "@tanstack/react-router";
import { Option, Schema } from "effect";

import {
  InvalidLink,
  NewPasswordForm,
} from "#/features/auth/reset-password-page";
import { SplitScreen } from "#components/split-screen";
import { documentTitle, m } from "#lib/i18n";

const ResetPasswordSearch = Schema.Struct({
  error: Schema.optional(Schema.String),
  token: Schema.optional(Schema.String),
});

/** The link's token, unless Better Auth marked the link bad. */
const linkToken = (search: typeof ResetPasswordSearch.Type) =>
  Option.fromUndefinedOr(search.token).pipe(
    Option.filter(() => Option.isNone(Option.fromUndefinedOr(search.error)))
  );

/** Where the emailed link lands: Better Auth adds `?token=` when the link is
 * good and `?error=INVALID_TOKEN` when it is used or expired. */
const ResetPassword = () => {
  const { locale } = Route.useRouteContext();
  const token = linkToken(Route.useSearch());
  return (
    <SplitScreen locale={locale}>
      {Option.getOrNull(
        Option.map(token, (value) => (
          <NewPasswordForm locale={locale} token={value} />
        ))
      )}
      {Option.getOrNull(
        Option.liftPredicate(
          <InvalidLink locale={locale} replacesForm={false} />,
          () => Option.isNone(token)
        )
      )}
    </SplitScreen>
  );
};

// Each field is read on its own, so a bad one keeps the other.
const decodeText = Schema.decodeUnknownOption(Schema.String);

export const Route = createFileRoute("/$locale/reset-password")({
  component: ResetPassword,
  // A bad link's page is titled for what it says.
  head: ({ match }) =>
    documentTitle(match.context.locale, (locale) =>
      Option.match(linkToken(match.search), {
        onNone: () => m.resetLinkInvalidTitle({}, { locale }),
        onSome: () => m.newPasswordTitle({}, { locale }),
      })
    ),
  staticData: { isPrivate: true },
  validateSearch: (search: {
    readonly error?: unknown;
    readonly token?: unknown;
  }): typeof ResetPasswordSearch.Type => ({
    error: Option.getOrUndefined(decodeText(search.error)),
    token: Option.getOrUndefined(decodeText(search.token)),
  }),
});
