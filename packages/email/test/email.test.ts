import { assert, it } from "@effect/vitest";
import { Effect } from "effect";

import { renderResetPasswordEmail, renderVerifyEmail } from "../src/index.js";

const url = "http://localhost:3002/api/auth/reset-password/token-123";

it.effect("renders the reset email in the account's language", () =>
  Effect.gen(function* () {
    const french = yield* renderResetPasswordEmail({
      appName: "Acme",
      locale: "fr",
      name: "Alex",
      url,
    });
    assert.strictEqual(french.subject, "Réinitialisez votre mot de passe");
    assert.include(french.html, 'lang="fr"');
    assert.include(french.html, "Bonjour Alex");
    assert.include(french.html, "votre compte Acme");
    // Clients that block HTML still get a working link.
    assert.include(french.html, `href="${url}"`);
    assert.include(french.text, url);

    const english = yield* renderResetPasswordEmail({
      appName: "Acme",
      locale: "en",
      name: "Alex",
      url,
    });
    assert.strictEqual(english.subject, "Reset your password");
    assert.include(english.html, 'lang="en"');
    assert.include(english.text, "your Acme account");
  })
);

it.effect(
  "renders the address confirmation in the sign-up page's language",
  () =>
    Effect.gen(function* () {
      const link =
        "http://localhost:3002/api/auth/verify-email?token=verify-123&callbackURL=%2Ffr";
      const french = yield* renderVerifyEmail({
        appName: "Acme",
        locale: "fr",
        name: "Alex",
        url: link,
      });
      assert.strictEqual(french.subject, "Confirmez votre adresse e-mail");
      assert.include(french.html, 'lang="fr"');
      assert.include(french.html, "Confirmer mon adresse");
      assert.include(french.html, "votre compte Acme");
      assert.include(french.text, link);

      const english = yield* renderVerifyEmail({
        appName: "Acme",
        locale: "en",
        name: "Alex",
        url: link,
      });
      assert.strictEqual(english.subject, "Confirm your email");
      assert.include(english.text, "your Acme account");
    })
);
