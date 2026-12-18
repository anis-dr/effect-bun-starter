import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Link } from "@astryxdesign/core/Link";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { useAtom } from "@effect/atom-react";
import { useForm } from "@tanstack/react-form";
import { Boolean, Effect, Option } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";

import { PasswordInput } from "#components/password-input";
import {
  focusedMessage,
  focusOnMount,
  touchTarget,
} from "#components/split-screen";
import { authCall, authClient, authFailureMessage } from "#lib/auth-client";
import { submitForm, useFormValidation } from "#lib/form";
import { type Locale, m } from "#lib/i18n";

import { ResetPasswordRequest } from "./account-fields";

const resetPasswordAtom = Atom.fn<{
  readonly newPassword: string;
  readonly token: string;
}>()(
  Effect.fn("Account.resetPassword")(function* ({ newPassword, token }) {
    yield* authCall(() => authClient.resetPassword({ newPassword, token }));
  })
);

type OutcomeLink = { readonly href: string; readonly label: string };

/** A heading, a line under it, and one action: the page's end states. When
 * one replaces the submitted form, its heading takes focus so the change is
 * announced and keyboard focus is not lost. */
const Outcome = ({
  action,
  description,
  replacesForm,
  secondary,
  title,
}: {
  readonly action: OutcomeLink;
  readonly description: string;
  readonly replacesForm: boolean;
  readonly secondary: Option.Option<OutcomeLink>;
  readonly title: string;
}) => (
  <VStack gap={6}>
    <VStack gap={2}>
      <Heading
        level={1}
        textWrap="balance"
        {...Boolean.match(replacesForm, {
          onFalse: () => ({}),
          onTrue: () => ({
            ref: focusOnMount,
            tabIndex: -1,
            xstyle: focusedMessage.target,
          }),
        })}
      >
        {title}
      </Heading>
      <Text as="p" color="secondary" textWrap="pretty">
        {description}
      </Text>
    </VStack>
    <Button
      href={action.href}
      label={action.label}
      size="lg"
      variant="primary"
      width="100%"
    />
    {Option.getOrNull(
      Option.map(secondary, (link) => (
        <HStack justify="center">
          <Link href={link.href} type="supporting" xstyle={touchTarget.link}>
            {link.label}
          </Link>
        </HStack>
      ))
    )}
  </VStack>
);

/** "This link no longer works", with a new link and the way back. */
export const InvalidLink = ({
  locale,
  replacesForm,
}: {
  readonly locale: Locale;
  readonly replacesForm: boolean;
}) => (
  <Outcome
    action={{
      href: `/${locale}/forgot-password`,
      label: m.requestNewLink({}, { locale }),
    }}
    description={m.resetLinkInvalidDescription({}, { locale })}
    replacesForm={replacesForm}
    secondary={Option.some({
      href: `/${locale}/sign-in`,
      label: m.backToSignIn({}, { locale }),
    })}
    title={m.resetLinkInvalidTitle({}, { locale })}
  />
);

/** A new password: one field with its eye button, no confirmation field (the
 * web.dev guide: show the password instead of asking for it twice). */
export const NewPasswordForm = ({
  locale,
  token,
}: {
  readonly locale: Locale;
  readonly token: string;
}) => {
  const [result, resetPassword] = useAtom(resetPasswordAtom);
  const { errorVisibility, validators } = useFormValidation(
    ResetPasswordRequest,
    locale
  );
  const form = useForm({
    defaultValues: { password: "" },
    errorVisibility,
    validators,
    onSubmit: ({ schemaOutputs: [values] }) =>
      resetPassword({ newPassword: values.password, token }),
  });
  // Better Auth's reasons are English; the page says it in its own language.
  const failureView = AsyncResult.builder(result)
    .onFailure((cause) => (
      <Banner
        ref={focusOnMount}
        status="error"
        tabIndex={-1}
        title={authFailureMessage(
          locale,
          cause,
          m.resetPasswordFailed({}, { locale })
        )}
        xstyle={focusedMessage.target}
      />
    ))
    .orNull();

  return (
    AsyncResult.builder(result)
      .onSuccess(() => (
        <Outcome
          action={{
            href: `/${locale}/sign-in`,
            label: m.signInAction({}, { locale }),
          }}
          description={m.passwordResetDoneDescription({}, { locale })}
          replacesForm
          secondary={Option.none()}
          title={m.passwordResetDoneTitle({}, { locale })}
        />
      ))
      // A used or expired link cannot succeed on retry: offer a new one.
      .onErrorIf(
        (failure) => Option.contains(failure.code, "INVALID_TOKEN"),
        () => <InvalidLink locale={locale} replacesForm />
      )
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
                {m.newPasswordTitle({}, { locale })}
              </Heading>
              <Text as="p" color="secondary" textWrap="pretty">
                {m.newPasswordDescription({}, { locale })}
              </Text>
            </VStack>
            {failureView}
            <form.Field name="password">
              {(field) => (
                <PasswordInput
                  autoComplete="new-password"
                  description={m.passwordDescription({}, { locale })}
                  errors={field.errors}
                  hideLabel={m.hidePassword({}, { locale })}
                  label={m.newPassword({}, { locale })}
                  name={field.name}
                  onBlur={field.handleBlur}
                  onChange={(value) => field.handleChange(value)}
                  placeholder={m.newPasswordPlaceholder({}, { locale })}
                  showLabel={m.showPassword({}, { locale })}
                  value={field.value}
                />
              )}
            </form.Field>
            <Button
              isLoading={result.waiting}
              label={m.saveNewPassword({}, { locale })}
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
      ))
  );
};
