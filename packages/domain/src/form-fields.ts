import { Schema } from "effect";

// A failed check carries a stable code. The API keeps Effect's ordinary
// diagnostics and the web form translates the same check in its own locale.
declare module "effect/Schema" {
  namespace Annotations {
    interface Filter {
      readonly validationCode?:
        | "accountNameRequired"
        | "authPasswordTooLong"
        | "currentPasswordRequired"
        | "emailInvalid"
        | "emailRequired"
        | "emailTooLong"
        | "passwordRequired"
        | "storeNameRequired"
        | "storeNameTooLong";
    }
  }
}

export const StoreName = Schema.Trim.check(
  Schema.isNonEmpty({ validationCode: "storeNameRequired" }),
  Schema.isMaxLength(80, { validationCode: "storeNameTooLong" })
);

export const AccountEmail = Schema.Trim.check(
  Schema.isNonEmpty({ validationCode: "emailRequired" }),
  Schema.isMaxLength(320, { validationCode: "emailTooLong" }),
  Schema.isPattern(/^[^\s@]+@[^\s@]+$/u, { validationCode: "emailInvalid" })
);
