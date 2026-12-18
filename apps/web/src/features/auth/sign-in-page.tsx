import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { useAtom, useAtomSubscribe } from "@effect/atom-react";
import { useForm } from "@tanstack/react-form";
import { useRouter } from "@tanstack/react-router";
import { Effect, Match, Option } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";

import { PasswordInput } from "#components/password-input";
import {
  focusedMessage,
  focusOnMount,
  touchTarget,
} from "#components/split-screen";
import { authCall, authClient, authFailureMessage } from "#lib/auth-client";
import {
  fieldStatusProps,
  inputAttributes,
  submitForm,
  useFormValidation,
} from "#lib/form";
import { type Locale, m } from "#lib/i18n";
import { siteOrigin } from "#lib/site-path";

import { emailAttributes, accountForms } from "./account-fields";

export type AuthenticationMode = keyof typeof accountForms;

type AuthenticationInput = typeof accountForms.signUp.Type & {
  readonly locale: Locale;
  readonly mode: AuthenticationMode;
};

const authenticateAtom = Atom.fn<AuthenticationInput>()(
  Effect.fn("Account.authenticate")(function* (input) {
    yield* Match.value(input.mode).pipe(
      Match.when("signUp", () =>
        authCall(() =>
          authClient.signUp.email({
            // The confirmation link lands on the home page in this language,
            // which says whether it worked.
            callbackURL: `${siteOrigin()}/${input.locale}?verified=1`,
            email: input.email,
            name: input.name,
            password: input.password,
          })
        )
      ),
      Match.orElse(() =>
        authCall(() =>
          authClient.signIn.email({
            email: input.email,
            password: input.password,
          })
        )
      )
    );
    return input;
  })
);

/** Copy for each authentication mode and the mode its switch leads to. */
export const authenticationModes = (locale: Locale) =>
  ({
    signIn: {
      action: m.signInAction({}, { locale }),
      description: m.signInDescription({}, { locale }),
      password: "current-password",
      // Signing in only needs the password; its rules are for new ones.
      passwordHint: {},
      passwordPlaceholder: m.currentPasswordPlaceholder({}, { locale }),
      search: { mode: "signUp" },
      switchLabel: m.createAccount({}, { locale }),
      switchPrompt: m.noAccount({}, { locale }),
      title: m.signIn({}, { locale }),
    },
    signUp: {
      action: m.createAccountAction({}, { locale }),
      description: m.createAccountDescription({}, { locale }),
      password: "new-password",
      passwordHint: { description: m.passwordDescription({}, { locale }) },
      passwordPlaceholder: m.newPasswordPlaceholder({}, { locale }),
      search: {},
      switchLabel: m.signIn({}, { locale }),
      switchPrompt: m.haveAccount({}, { locale }),
      title: m.createAccount({}, { locale }),
    },
  }) satisfies Record<
    AuthenticationMode,
    {
      readonly action: string;
      readonly description: string;
      readonly password: "current-password" | "new-password";
      readonly passwordHint: { readonly description?: string };
      readonly passwordPlaceholder: string;
      /** The search that opens the other mode. */
      readonly search: { readonly mode?: "signUp" };
      readonly switchLabel: string;
      readonly switchPrompt: string;
      readonly title: string;
    }
  >;

/** Signed up: the account is ready, and its confirmation link is on the
 * way. It replaces the form, so its heading takes focus and is read out. */
const SignedUp = ({
  locale,
  email,
  next,
}: {
  readonly locale: Locale;
  readonly email: string;
  readonly next: string;
}) => (
  <VStack gap={6}>
    <VStack gap={2}>
      <Heading
        level={1}
        ref={focusOnMount}
        tabIndex={-1}
        textWrap="balance"
        xstyle={focusedMessage.target}
      >
        {m.signUpSentTitle({}, { locale })}
      </Heading>
      <Text as="p" color="secondary" textWrap="pretty">
        {m.signUpSentDescription({}, { locale })}
      </Text>
      <Text as="p" dir="auto" weight="semibold">
        {email}
      </Text>
    </VStack>
    <Button
      href={next}
      label={m.continue({}, { locale })}
      size="lg"
      variant="primary"
      width="100%"
    />
  </VStack>
);

const emptyAccount = { email: "", name: "", password: "" };

/** Sign-in and sign-up. The mode lives in the URL (`?mode=signUp`), so it
 * survives a reload and can be linked to. */
export const Authentication = ({
  locale,
  mode,
  next,
  onSwitchMode,
}: {
  readonly locale: Locale;
  readonly mode: AuthenticationMode;
  readonly next: string;
  readonly onSwitchMode: (search: { readonly mode?: "signUp" }) => void;
}) => {
  const [authenticationResult, authenticate] = useAtom(authenticateAtom);
  const router = useRouter();
  // Signed in: read the header's account again, then go on. The page
  // navigates itself: a redirect from its loader during the reload would cut
  // the account read short, and the header would stay signed out. Signed up:
  // the header reads the new account too, but the page stays to say that a
  // confirmation link was sent (`SignedUp`).
  useAtomSubscribe(authenticateAtom, (result) => {
    if (AsyncResult.isSuccess(result) && result.value.mode === "signUp") {
      void router.invalidate({
        filter: (match) => match.routeId === "/$locale",
      });
    } else if (AsyncResult.isSuccess(result)) {
      void Effect.runPromise(
        Effect.promise(() =>
          // `sync`: wait for the new account, not revalidate in the
          // background while the next page shows the old one.
          router.invalidate({
            filter: (match) => match.routeId === "/$locale",
            sync: true,
          })
        ).pipe(
          Effect.andThen(() =>
            Effect.promise(() =>
              router.navigate({
                href: next,
                replace: true,
              })
            )
          )
        )
      );
    }
  });
  const { errorVisibility, validators } = useFormValidation(
    accountForms[mode],
    locale
  );
  const form = useForm({
    defaultValues: emptyAccount,
    errorVisibility,
    validators,
    onSubmit: ({ schemaOutputs: [account] }) =>
      authenticate({ ...account, locale, mode }),
  });
  const modeCopy = authenticationModes(locale)[mode];
  const failureView = AsyncResult.builder(authenticationResult)
    .onFailure((cause) => (
      <Banner
        ref={focusOnMount}
        status="error"
        tabIndex={-1}
        title={authFailureMessage(
          locale,
          cause,
          m.authenticationFailed({}, { locale })
        )}
        xstyle={focusedMessage.target}
      />
    ))
    .orNull();

  return Option.match(
    Option.filter(
      AsyncResult.value(authenticationResult),
      (input) => input.mode === "signUp"
    ),
    {
      onSome: (input) => (
        <SignedUp locale={locale} email={input.email} next={next} />
      ),
      onNone: () => (
        <form
          method="post"
          noValidate
          onSubmit={(event) => {
            submitForm(event, () => form.handleSubmit());
          }}
        >
          <VStack gap={6}>
            <VStack gap={2}>
              <Heading level={1} textWrap="balance">
                {modeCopy.title}
              </Heading>
              <Text as="p" color="secondary" textWrap="pretty">
                {modeCopy.description}
              </Text>
            </VStack>
            {failureView}
            <FormLayout>
              {Option.getOrNull(
                Option.liftPredicate(
                  <form.Field name="name">
                    {(field) => (
                      <TextInput
                        htmlName={field.name}
                        label={m.accountName({}, { locale })}
                        onBlur={field.handleBlur}
                        onChange={(value) => field.handleChange(value)}
                        placeholder={m.accountNamePlaceholder({}, { locale })}
                        ref={inputAttributes({
                          autocomplete: "name",
                          enterkeyhint: "next",
                          required: "",
                        })}
                        size="lg"
                        {...fieldStatusProps(field.errors)}
                        value={field.value}
                        width="100%"
                      />
                    )}
                  </form.Field>,
                  () => mode === "signUp"
                )
              )}
              <form.Field name="email">
                {(field) => (
                  <TextInput
                    htmlName={field.name}
                    label={m.email({}, { locale })}
                    onBlur={field.handleBlur}
                    onChange={(value) => field.handleChange(value)}
                    placeholder={m.emailPlaceholder({}, { locale })}
                    ref={inputAttributes(emailAttributes("next"))}
                    size="lg"
                    {...fieldStatusProps(field.errors)}
                    type="email"
                    value={field.value}
                    width="100%"
                  />
                )}
              </form.Field>
              <form.Field name="password">
                {(field) => (
                  <PasswordInput
                    autoComplete={modeCopy.password}
                    {...modeCopy.passwordHint}
                    errors={field.errors}
                    hideLabel={m.hidePassword({}, { locale })}
                    label={m.password({}, { locale })}
                    name={field.name}
                    onBlur={field.handleBlur}
                    onChange={(value) => field.handleChange(value)}
                    placeholder={modeCopy.passwordPlaceholder}
                    showLabel={m.showPassword({}, { locale })}
                    value={field.value}
                  />
                )}
              </form.Field>
              {Option.getOrNull(
                Option.liftPredicate(
                  <HStack justify="end">
                    <Link
                      href={`/${locale}/forgot-password`}
                      type="supporting"
                      xstyle={touchTarget.link}
                    >
                      {m.forgotPassword({}, { locale })}
                    </Link>
                  </HStack>,
                  () => mode === "signIn"
                )
              )}
            </FormLayout>
            <Button
              isLoading={authenticationResult.waiting}
              label={modeCopy.action}
              size="lg"
              type="submit"
              variant="primary"
              width="100%"
            />
            <HStack align="center" gap={1} justify="center" wrap="wrap">
              <Text color="secondary" type="supporting">
                {modeCopy.switchPrompt}
              </Text>
              <Button
                label={modeCopy.switchLabel}
                // A fresh start in the other mode: keep what was typed, drop
                // errors and the last attempt's message.
                onClick={() => {
                  authenticate(Atom.Reset);
                  form.reset(form.state.values);
                  onSwitchMode(modeCopy.search);
                }}
                variant="ghost"
              />
            </HStack>
          </VStack>
        </form>
      ),
    }
  );
};
