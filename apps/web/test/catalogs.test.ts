/// <reference types="vite/client" />
import { expect, it } from "@effect/vitest";
import { Schema } from "effect";

import { defaultLocale, locales, m } from "../src/lib/i18n.js";

// Read the source catalogs before Paraglide can fall back to another language.
const catalogs = import.meta.glob("../messages/*.json", {
  eager: true,
  import: "default",
});
const catalog = Schema.decodeUnknownSync(
  Schema.Record(Schema.String, Schema.NonEmptyString)
);
const read = (locale: string) =>
  catalog(catalogs[`../messages/${locale}.json`]);
const base = read(defaultLocale);

// ponytail: the starter uses flat strings and simple named placeholders.
const placeholders = (message: string) =>
  message.match(/\{\w+\}/gu)?.sort() ?? [];

it("compiles every configured language and message", () => {
  expect(Object.keys(catalogs).sort()).toEqual(
    locales.map((locale) => `../messages/${locale}.json`).sort()
  );
  expect(Object.keys(m).sort()).toEqual(Object.keys(base).sort());
});

it.each(locales)("keeps the same messages and placeholders in %s", (locale) => {
  const translated = read(locale);
  expect(Object.keys(translated).sort()).toEqual(Object.keys(base).sort());
  for (const [key, message] of Object.entries(translated)) {
    expect(message.replace(/\{\w+\}/gu, ""), key).not.toMatch(/[{}]/u);
    expect(placeholders(message), key).toEqual(placeholders(base[key]));
  }
});
