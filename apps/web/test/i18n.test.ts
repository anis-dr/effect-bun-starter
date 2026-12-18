import { expect, it } from "@effect/vitest";
import { Option } from "effect";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { InvalidLink } from "../src/features/auth/reset-password-page.js";
import { storeCount } from "../src/features/stores/store-count.js";
import {
  type Locale,
  localeCookieName,
  negotiateLocale,
  switchLocale,
} from "../src/lib/i18n.js";

const entryCases = [
  ["a saved French choice", Option.some("fr"), Option.some("en-GB"), "fr"],
  ["no choice, fr-CA", Option.none(), Option.some("fr-CA,fr;q=0.9"), "fr"],
  ["neither", Option.none(), Option.none(), "en"],
  ["a tampered cookie", Option.some("de"), Option.some("fr-FR"), "fr"],
  ["weights", Option.none(), Option.some("en;q=0.5, fr-BE;q=0.8, de"), "fr"],
  ["a refused language", Option.none(), Option.some("fr;q=0, *"), "en"],
  ["no supported family", Option.none(), Option.some("de-DE,es;q=0.9"), "en"],
] satisfies ReadonlyArray<
  readonly [string, Option.Option<string>, Option.Option<string>, string]
>;

it.each(entryCases)(
  "sends the locale-less entry to the right locale given %s",
  (_, preference, acceptLanguage, expected) => {
    expect(negotiateLocale(preference, acceptLanguage)).toBe(expected);
  }
);

it("names the locale cookie __Host- only over HTTPS", () => {
  expect(localeCookieName(true)).toBe("__Host-locale");
  expect(localeCookieName(false)).toBe("locale");
});

it("switches the path and its ?redirect= into the chosen locale", () => {
  expect(switchLocale("/en", "fr")).toBe("/fr/");
  expect(
    switchLocale("/en/sign-in?redirect=%2Fen%2Faccount%3Ftab%3D2", "fr")
  ).toBe("/fr/sign-in?redirect=%2Ffr%2Faccount%3Ftab%3D2");
  // A redirect that merely starts with a locale's letters keeps them.
  expect(switchLocale("/fr/sign-in?redirect=%2Fentries", "en")).toBe(
    "/en/sign-in?redirect=%2Fentries"
  );
});

const storesFound = (locale: Locale, count: number) =>
  storeCount(locale, count, Option.some("caf"));

it("counts in the locale's plural form and digit grouping", () => {
  expect(storesFound("en", 1)).toBe("1 store matches “caf”");
  expect(storesFound("en", 1234)).toBe("1,234 stores match “caf”");
  expect(storesFound("fr", 0)).toBe(
    "0 boutique correspond à «\u00a0caf\u00a0»"
  );
  expect(storesFound("fr", 1234)).toBe(
    "1\u202f234 boutiques correspondent à «\u00a0caf\u00a0»"
  );
});

it("uses the requested locale for server markup even when renders alternate", () => {
  const render = (locale: Locale) =>
    renderToStaticMarkup(
      createElement(InvalidLink, { locale, replacesForm: false })
    );
  expect(render("fr")).toContain("Ce lien ne fonctionne plus");
  expect(render("en")).toContain("This link no longer works");
  expect(render("fr")).toContain('href="/fr/forgot-password"');
});
