// @vitest-environment jsdom
import {
  AppointAdminRequest,
  CreateStoreRequest,
} from "@effect-bun-starter/domain";
import { assert, it } from "@effect/vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Effect, Function, Option, Schema } from "effect";
import { createElement } from "react";

import {
  accountForms,
  ForgotPasswordRequest,
  ResetPasswordRequest,
} from "../src/features/auth/account-fields.js";
import { NewPasswordForm } from "../src/features/auth/reset-password-page.js";
import { Authentication } from "../src/features/auth/sign-in-page.js";
import { describedAs, renderPage } from "./render.js";

it("trims names and emails but preserves password whitespace", () => {
  const email = "  ada@example.com  ";
  const name = "  Ada  ";
  const password = "  secret  ";
  assert.deepStrictEqual(Schema.decodeSync(CreateStoreRequest)({ name }), {
    name: "Ada",
  });
  assert.deepStrictEqual(Schema.decodeSync(AppointAdminRequest)({ email }), {
    email: "ada@example.com",
  });
  assert.deepStrictEqual(Schema.decodeSync(ForgotPasswordRequest)({ email }), {
    email: "ada@example.com",
  });
  assert.deepStrictEqual(
    Schema.decodeSync(accountForms.signUp)({ email, name, password }),
    {
      email: "ada@example.com",
      name: "Ada",
      password: "  secret  ",
    }
  );
});

it("accepts a local domain for admin lookup and requires a dotted domain for auth", () => {
  const email = "ada@local";
  const account = { email, name: "Ada", password: "test password" };
  assert.deepStrictEqual(Schema.decodeSync(AppointAdminRequest)({ email }), {
    email,
  });
  for (const schema of [accountForms.signIn, accountForms.signUp]) {
    assert.deepStrictEqual(Schema.decodeOption(schema)(account), Option.none());
  }
  assert.deepStrictEqual(
    Schema.decodeOption(ForgotPasswordRequest)({ email }),
    Option.none()
  );
});

it.each([
  ["", false, false],
  ["short", true, false],
  ["p".repeat(8), true, true],
  ["p".repeat(128), true, true],
  ["p".repeat(129), false, false],
] satisfies ReadonlyArray<readonly [string, boolean, boolean]>)(
  "checks password lengths for sign-in and new passwords (case %#)",
  (password, existing, fresh) => {
    const account = { email: "ada@example.com", name: "Ada", password };
    assert.strictEqual(
      Option.isSome(Schema.decodeOption(accountForms.signIn)(account)),
      existing
    );
    assert.strictEqual(
      Option.isSome(Schema.decodeOption(accountForms.signUp)(account)),
      fresh
    );
    assert.strictEqual(
      Option.isSome(Schema.decodeOption(ResetPasswordRequest)({ password })),
      fresh
    );
  }
);

it.effect(
  "focuses the first invalid sign-up field and explains every failure in French",
  () =>
    Effect.gen(function* () {
      yield* renderPage(
        createElement(Authentication, {
          locale: "fr",
          mode: "signUp",
          next: "/fr",
          onSwitchMode: Function.constVoid,
        }),
        {}
      );
      const name = yield* Effect.promise(() => screen.findByLabelText("Nom"));
      fireEvent.submit(name.closest("form") ?? name);
      yield* Effect.promise(() =>
        waitFor(() => {
          assert.strictEqual(document.activeElement, name);
          assert.strictEqual(describedAs(name), "Saisissez votre nom.");
          assert.strictEqual(
            describedAs(screen.getByLabelText("E-mail")),
            "Saisissez votre e-mail."
          );
          assert.include(
            describedAs(screen.getByLabelText("Mot de passe")),
            "Saisissez au moins 8\u00a0caractères."
          );
        })
      );
    })
);

it.effect(
  "explains the password limit on the reset form before calling the API",
  () =>
    Effect.gen(function* () {
      yield* renderPage(
        createElement(NewPasswordForm, { locale: "en", token: "example" }),
        {}
      );
      const field = yield* Effect.promise(() =>
        screen.findByLabelText("New password")
      );
      fireEvent.change(field, { target: { value: "p".repeat(129) } });
      fireEvent.submit(field.closest("form") ?? field);
      yield* Effect.promise(() =>
        waitFor(() => {
          assert.strictEqual(document.activeElement, field);
          assert.include(describedAs(field), "Use at most 128 characters.");
        })
      );
    })
);
