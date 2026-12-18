import { createFileRoute } from "@tanstack/react-router";

import { ForgotPassword } from "#/features/auth/forgot-password-page";
import { documentTitle, m } from "#lib/i18n";

export const Route = createFileRoute("/$locale/forgot-password")({
  component: ForgotPassword,
  head: ({ match }) =>
    documentTitle(match.context.locale, (locale) =>
      m.forgotPasswordTitle({}, { locale })
    ),
  staticData: { isPrivate: true },
});
