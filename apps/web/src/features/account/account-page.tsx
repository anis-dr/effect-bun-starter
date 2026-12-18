import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { useAtom } from "@effect/atom-react";
import { getRouteApi } from "@tanstack/react-router";
import { Effect, Option } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";

import { SiteShell } from "#components/site-shell";
import {
  authCall,
  authClient,
  authFailureMessage,
  signOutAtom,
} from "#lib/auth-client";
import { type Locale, m } from "#lib/i18n";
import { siteOrigin } from "#lib/site-path";

import { AvatarPicker } from "./avatar-picker";

const route = getRouteApi("/$locale/account");

/** Mails the account a new confirmation link, landing in `locale`. */
const resendVerificationAtom = Atom.fn(
  Effect.fn("Account.resendVerification")(function* (input: {
    readonly email: string;
    readonly locale: Locale;
  }) {
    yield* authCall(() =>
      authClient.sendVerificationEmail({
        callbackURL: `${siteOrigin()}/${input.locale}?verified=1`,
        email: input.email,
      })
    );
  })
);

/** An unconfirmed email: what it holds back, and a new link. */
const EmailVerification = ({
  email,
  locale,
}: {
  readonly email: string;
  readonly locale: Locale;
}) => {
  const [result, resend] = useAtom(resendVerificationAtom);
  return (
    <VStack gap={3}>
      {AsyncResult.builder(result)
        .onSuccess(() => (
          <Banner
            status="success"
            title={m.verificationSent({ email }, { locale })}
          />
        ))
        .orElse(() => (
          <Banner
            description={m.emailUnverifiedDescription({ email }, { locale })}
            endContent={
              <Button
                isLoading={result.waiting}
                label={m.requestNewLink({}, { locale })}
                onClick={() => resend({ email, locale })}
                variant="secondary"
              />
            }
            status="info"
            title={m.emailUnverified({}, { locale })}
          />
        ))}
      {AsyncResult.builder(result)
        .onFailure((cause) => (
          <Banner
            status="error"
            title={authFailureMessage(
              locale,
              cause,
              m.verificationSendFailed({}, { locale })
            )}
          />
        ))
        .orNull()}
    </VStack>
  );
};

export const Account = () => {
  const { locale } = route.useRouteContext();
  const { user } = route.useLoaderData();
  const [signOutResult, signOut] = useAtom(signOutAtom);

  return (
    <SiteShell locale={locale}>
      <VStack gap={8} maxWidth="40rem">
        <VStack gap={2}>
          <Heading level={1}>{m.account({}, { locale })}</Heading>
          <Text as="p" color="secondary" dir="auto">
            {user.email}
          </Text>
        </VStack>
        {Option.getOrNull(
          Option.liftPredicate(
            <EmailVerification email={user.email} locale={locale} />,
            () => !user.emailVerified
          )
        )}
        <AvatarPicker locale={locale} user={user} />
        <VStack align="start" gap={4}>
          <Heading level={2}>{m.signOut({}, { locale })}</Heading>
          <Text as="p" color="secondary">
            {m.signOutDescription({}, { locale })}
          </Text>
          <Button
            isLoading={signOutResult.waiting}
            label={m.signOut({}, { locale })}
            onClick={() => signOut()}
            variant="secondary"
          />
          {AsyncResult.builder(signOutResult)
            .onFailure((cause) => (
              <Banner
                status="error"
                title={authFailureMessage(
                  locale,
                  cause,
                  m.authenticationFailed({}, { locale })
                )}
              />
            ))
            .orNull()}
        </VStack>
      </VStack>
    </SiteShell>
  );
};
