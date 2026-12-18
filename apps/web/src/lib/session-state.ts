import { Role } from "@effect-bun-starter/domain";
import { redirect } from "@tanstack/react-router";
import { Option, Schema } from "effect";

import type { Locale } from "#lib/i18n";

/** The signed-in account as Better Auth's get-session returns it; `image`
 * is the avatar's URL, or null without one; `emailVerified` turns true once
 * the account opens its confirmation link. */
export const User = Schema.Struct({
  email: Schema.String,
  emailVerified: Schema.Boolean,
  id: Schema.String,
  image: Schema.optional(Schema.NullOr(Schema.String)),
  name: Schema.String,
});

export const Session = Schema.Union([
  Schema.Struct({ signedIn: Schema.Literal(false) }),
  Schema.Struct({ role: Role, signedIn: Schema.Literal(true), user: User }),
]);
export type Session = typeof Session.Type;
export type SignedIn = Extract<Session, { readonly signedIn: true }>;

/** A signed-in page's loader: the session from `/$locale`, or, signed out,
 * off to sign-in, which brings the visitor back to `href`. */
export const signedInOrSignIn = (
  session: Option.Option<Session>,
  locale: Locale,
  href: string
): SignedIn =>
  Option.getOrThrowWith(
    Option.filter(session, (read): read is SignedIn => read.signedIn),
    () =>
      redirect({
        params: { locale },
        search: { redirect: href },
        to: "/$locale/sign-in",
      })
  );
