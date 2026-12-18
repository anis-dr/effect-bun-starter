// @vitest-environment jsdom
import { StoreNameTaken } from "@effect-bun-starter/domain";
import { assert, it } from "@effect/vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Effect } from "effect";
import { createElement } from "react";

import { Admins, CreateStore } from "../src/features/admin/admin-sections.js";
import { describedAs, renderPage } from "./render.js";

/** Types `value` into the field labelled `label`, submits its form and
 * resolves with what the field then says after its name. */
const submitted = Effect.fn("AdminSectionsTest.submitted")(function* (
  label: string,
  value: string,
  expected: string
) {
  const field = yield* Effect.promise(() => screen.findByLabelText(label));
  fireEvent.change(field, { target: { value } });
  fireEvent.submit(field.closest("form") ?? field);
  yield* Effect.promise(() =>
    waitFor(() => {
      assert.strictEqual(field.getAttribute("aria-invalid"), "true");
      assert.strictEqual(document.activeElement, field);
    })
  );
  assert.strictEqual(describedAs(field), expected);
});

it.effect("says on the name field that a store already has the name", () =>
  Effect.gen(function* () {
    yield* renderPage(createElement(CreateStore, { locale: "fr" }), {
      "POST /stores": () =>
        Response.json(new StoreNameTaken({ message: "Store name taken" }), {
          status: 409,
        }),
    });

    yield* submitted("Nom", "Café", "Une boutique porte déjà ce nom.");
  })
);

it.effect.each([
  [
    "no account uses the email",
    "ada@local",
    404,
    "AccountNotFound",
    "Aucun compte n’utilise cet e-mail.",
  ],
  [
    "the account's email is unconfirmed",
    "ada@example.com",
    409,
    "AccountNotVerified",
    "Ce compte n’a pas encore confirmé son e-mail. Demandez à la personne d’ouvrir le lien reçu.",
  ],
] satisfies ReadonlyArray<readonly [string, string, number, string, string]>)(
  "says on the email field when %s",
  ([, email, status, tag, refusal]) =>
    Effect.gen(function* () {
      yield* renderPage(createElement(Admins, { locale: "fr" }), {
        "GET /admin/admins": () => Response.json([]),
        "POST /admin/admins": () =>
          Response.json({ _tag: tag, message: tag }, { status }),
      });

      yield* submitted(
        "E-mail du compte",
        email,
        `La personne doit d’abord avoir un compte à l’e-mail confirmé. ${refusal}`
      );
    })
);

it.effect(
  "shows the localized name error only after blur and clears it on correction",
  () =>
    Effect.gen(function* () {
      yield* renderPage(createElement(CreateStore, { locale: "fr" }), {});
      const name = yield* Effect.promise(() => screen.findByLabelText("Nom"));
      fireEvent.change(name, { target: { value: "  " } });
      assert.strictEqual(describedAs(name), "");
      fireEvent.blur(name);
      yield* Effect.promise(() =>
        waitFor(() => {
          assert.strictEqual(describedAs(name), "Saisissez un nom.");
        })
      );
      fireEvent.change(name, { target: { value: "Café" } });
      yield* Effect.promise(() =>
        waitFor(() => {
          assert.strictEqual(describedAs(name), "");
          assert.notStrictEqual(name.getAttribute("aria-invalid"), "true");
        })
      );
      yield* submitted("Nom", "s".repeat(81), "80\u00a0caractères au maximum.");
    })
);

it.effect("rejects an address beyond the API limit on the email field", () =>
  Effect.gen(function* () {
    yield* renderPage(createElement(Admins, { locale: "en" }), {
      "GET /admin/admins": () => Response.json([]),
    });
    yield* submitted(
      "Account email",
      `${"a".repeat(309)}@example.com`,
      "The person needs an account with a confirmed email. Use an email address of 320\u00a0characters or fewer."
    );
  })
);
