import type { TextInputStatus } from "@astryxdesign/core/TextInput";
import { colorVars } from "@astryxdesign/core/theme/tokens.stylex";
import * as stylex from "@stylexjs/stylex";
import type { StyleXStyles } from "@stylexjs/stylex";
import { createErrorVisibility, createValidator } from "@tanstack/react-form";
import { Effect, Option, Schema, SchemaIssue } from "effect";
import { type RefCallback, type SubmitEvent, useMemo } from "react";

import { type Locale, m } from "#lib/i18n";

// Report errors after leaving a field or attempting submission, then
// validate on change so a correction clears the message immediately.
const errorVisibility = createErrorVisibility(
  ({ state, fieldState }) =>
    fieldState.meta.isBlurred || state.submissionAttempts > 0
);

/** The same codec decodes the form's schemaOutputs[0] and validates the API
 * payload. Translate only failed checks, leaving the decoded value intact. */
const formSchema = <S extends Schema.Decoder<unknown>>(
  schema: S,
  locale: Locale
) =>
  Schema.toStandardSchemaV1(schema, {
    checkHook: (issue) =>
      Option.match(
        Option.fromUndefinedOr(issue.filter.annotations?.validationCode),
        {
          onNone: () => SchemaIssue.defaultCheckHook(issue),
          onSome: (code) => m[code]({}, { locale }),
        }
      ),
  });

export const useFormValidation = <S extends Schema.Decoder<unknown>>(
  schema: S,
  locale: Locale
) =>
  useMemo(
    () => ({
      errorVisibility,
      validators: [
        createValidator({ triggers: ["change", "blur"] })(
          formSchema(schema, locale)
        ),
      ],
    }),
    [schema, locale]
  );

/** Both local validation and an API field refusal update aria-invalid.
 * Wait for React to render those errors before moving focus, in page order. */
export const submitForm = <A>(
  event: SubmitEvent<HTMLFormElement>,
  submit: () => Promise<A>
) => {
  event.preventDefault();
  event.stopPropagation();
  const element = event.currentTarget;
  void Effect.promise(submit).pipe(
    Effect.map(() => {
      requestAnimationFrame(() => {
        element.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      });
    }),
    Effect.runPromise
  );
};

// Astryx's error status swaps the control's shadow for `none`, so a focused
// control in error loses the inner focus ring every other control has. Put it
// back in the error colour (ADR 0015 step 4). This keys the same property as
// Astryx, replacing its grey error hover ring too: StyleX ranks `:hover`
// above `:focus-within`, so keeping it would turn the focus ring grey under
// the pointer. The red border already marks the field.
const statusStyles = stylex.create({
  error: {
    boxShadow: {
      ":focus-within": `inset 0 0 0 0.125rem ${colorVars["--color-error-muted"]}`,
      default: "none",
    },
  },
});

/** Astryx `status` for a control's first error; the message sits under it. */
export const fieldStatusProps = (
  errors: ReadonlyArray<{ readonly message: string }>
): { readonly status?: TextInputStatus; readonly xstyle?: StyleXStyles } =>
  Option.match(Option.fromUndefinedOr(errors[0]), {
    onNone: () => ({}),
    onSome: ({ message }) => ({
      status: { message, type: "error" },
      xstyle: statusStyles.error,
    }),
  });

// ponytail: Astryx TextInput has no `autoComplete` or `enterKeyHint` prop, so
// set them on the input it renders; password managers and phone keyboards
// read them. `required` goes here too: Astryx's `isRequired` prints a
// hard-coded English "Required" beside the label. Forms set `noValidate`, so
// it only tells assistive tech; the schema owns the messages.
export const inputAttributes =
  (
    attributes: Readonly<Record<string, string>>
  ): RefCallback<HTMLInputElement | HTMLTextAreaElement> =>
  (input) => {
    for (const [name, value] of Object.entries(attributes)) {
      input?.setAttribute(name, value);
    }
  };
