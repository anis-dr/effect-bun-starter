import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { useAtom } from "@effect/atom-react";
import { useForm } from "@tanstack/react-form";
import { getRouteApi } from "@tanstack/react-router";
import { Effect } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";

import {
  focusedMessage,
  focusOnMount,
  SplitScreen,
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

import { emailAttributes, ForgotPasswordRequest } from "./account-fields";

const route = getRouteApi("/$locale/forgot-password");

/** Asks the API to email a reset link (Better Auth answers `{ status: true }`
 * whether or not the address has an account, so the page never reveals
 * which emails exist). The link lands on `redirectTo` with `?token=`, or
 * `?error=INVALID_TOKEN`; the API only accepts its trusted origins there. */
const requestResetAtom = Atom.fn<{
  readonly email: string;
  readonly redirectTo: string;
}>()(
  Effect.fn("Account.requestPasswordReset")(function* ({ email, redirectTo }) {
    yield* authCall(() =>
      authClient.requestPasswordReset({ email, redirectTo })
    );
    return email;
  })
);

/** Sent: the address it went to, and the way back. It replaces the form, so
 * its heading takes focus and is read out. */
const LinkSent = ({
  email,
  locale,
}: {
  readonly email: string;
  readonly locale: Locale;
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
        {m.resetLinkSentTitle({}, { locale })}
      </Heading>
      <Text as="p" color="secondary" textWrap="pretty">
        {m.resetLinkSentDescription({}, { locale })}
      </Text>
      <Text as="p" weight="semibold">
        {email}
      </Text>
    </VStack>
    <Button
      href={`/${locale}/sign-in`}
      label={m.backToSignIn({}, { locale })}
      size="lg"
      variant="secondary"
      width="100%"
    />
  </VStack>
);

/** One email field, then a "check your email" state. */
const ForgotPasswordForm = ({ locale }: { readonly locale: Locale }) => {
  const [result, requestReset] = useAtom(requestResetAtom);
  const { errorVisibility, validators } = useFormValidation(
    ForgotPasswordRequest,
    locale
  );
  const form = useForm({
    defaultValues: { email: "" },
    errorVisibility,
    validators,
    onSubmit: ({ schemaOutputs: [request] }) =>
      requestReset({
        email: request.email,
        redirectTo: `${siteOrigin()}/${locale}/reset-password`,
      }),
  });
  const failureView = AsyncResult.builder(result)
    .onFailure((cause) => (
      <Banner
        ref={focusOnMount}
        status="error"
        tabIndex={-1}
        title={authFailureMessage(
          locale,
          cause,
          m.resetRequestFailed({}, { locale })
        )}
        xstyle={focusedMessage.target}
      />
    ))
    .orNull();

  return AsyncResult.builder(result)
    .onSuccess((email) => <LinkSent email={email} locale={locale} />)
    .orElse(() => (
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
              {m.forgotPasswordTitle({}, { locale })}
            </Heading>
            <Text as="p" color="secondary" textWrap="pretty">
              {m.forgotPasswordDescription({}, { locale })}
            </Text>
          </VStack>
          {failureView}
          <form.Field name="email">
            {(field) => (
              <TextInput
                htmlName={field.name}
                label={m.email({}, { locale })}
                onBlur={field.handleBlur}
                onChange={(value) => field.handleChange(value)}
                placeholder={m.emailPlaceholder({}, { locale })}
                ref={inputAttributes(emailAttributes("send"))}
                size="lg"
                {...fieldStatusProps(field.errors)}
                type="email"
                value={field.value}
                width="100%"
              />
            )}
          </form.Field>
          <Button
            isLoading={result.waiting}
            label={m.sendResetLink({}, { locale })}
            size="lg"
            type="submit"
            variant="primary"
            width="100%"
          />
          <HStack justify="center">
            <Link
              href={`/${locale}/sign-in`}
              type="supporting"
              xstyle={touchTarget.link}
            >
              {m.backToSignIn({}, { locale })}
            </Link>
          </HStack>
        </VStack>
      </form>
    ));
};

export const ForgotPassword = () => {
  const { locale } = route.useRouteContext();
  return (
    <SplitScreen locale={locale}>
      <ForgotPasswordForm locale={locale} />
    </SplitScreen>
  );
};
