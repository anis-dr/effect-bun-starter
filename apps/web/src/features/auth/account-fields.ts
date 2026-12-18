import { AccountEmail } from "@effect-bun-starter/domain";
import { Schema } from "effect";

// Better Auth expects a dotted domain. Admin lookup accepts local addresses.
const email = AccountEmail.check(
  Schema.isPattern(/@.+\..+$/u, { validationCode: "emailInvalid" })
);

// Better Auth checks the maximum on sign-in too. Only new passwords
// need the current minimum. Whitespace is part of the password.
const passwordInput = Schema.String.check(
  Schema.isMaxLength(128, { validationCode: "authPasswordTooLong" })
);
const password = passwordInput.check(
  Schema.isMinLength(8, { validationCode: "passwordRequired" })
);

export const ForgotPasswordRequest = Schema.Struct({ email });
export const ResetPasswordRequest = Schema.Struct({ password });

export const accountForms = {
  signIn: Schema.Struct({
    email,
    // Kept while switching modes, never sent on sign-in.
    name: Schema.String,
    password: passwordInput.check(
      Schema.isNonEmpty({ validationCode: "currentPasswordRequired" })
    ),
  }),
  signUp: Schema.Struct({
    email,
    name: Schema.Trim.check(
      Schema.isNonEmpty({ validationCode: "accountNameRequired" })
    ),
    password,
  }),
};

/** Attributes for an account email input (see `inputAttributes`): typed left
 * to right in every language, never spell-checked or capitalised. */
export const emailAttributes = (enterkeyhint: "next" | "send") => ({
  autocapitalize: "none",
  autocomplete: "username",
  autocorrect: "off",
  dir: "ltr",
  enterkeyhint,
  required: "",
  spellcheck: "false",
});
