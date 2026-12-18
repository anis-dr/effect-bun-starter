import { Array as Arr, Boolean, Option, Order } from "effect";

import { m } from "../generated/paraglide/messages.js";
import {
  baseLocale as defaultLocale,
  isLocale,
  type Locale,
  locales,
} from "../generated/paraglide/runtime.js";

// Route context owns the locale. Always pass it to Paraglide, including in
// loaders and document metadata, so concurrent server renders are independent.
export { defaultLocale, isLocale, type Locale, locales, m };

/** Cookie keeping the language the visitor picked (or was given) last.
 * Over HTTPS it takes the `__Host-` prefix, which binds it to this host and
 * requires `Secure`; browsers refuse that prefix on `http://localhost`, so
 * plain-http dev keeps the bare name. */
export const localeCookieName = (isHttps: boolean) =>
  Boolean.match(isHttps, {
    onFalse: () => "locale",
    onTrue: () => "__Host-locale",
  });

/** One `Accept-Language` range as a supported locale and its weight. */
const weightedLocale = (range: string) => {
  const [tag = "", ...params] = range.split(";");
  const [family = ""] = tag.trim().toLowerCase().split("-");
  const quality = Option.getOrElse(
    Option.map(
      Arr.findFirst(params, (param) => param.trim().startsWith("q=")),
      (param) => Number(param.trim().slice(2))
    ),
    () => 1
  );
  return Option.filter(
    Option.map(
      Option.liftPredicate(family, isLocale),
      (locale) => [locale, quality] satisfies readonly [Locale, number]
    ),
    ([, weight]) => weight > 0
  );
};

/**
 * The locale for the locale-less entry `/`: a valid saved choice, else the
 * best-weighted supported language family in `Accept-Language` (ties keep
 * header order), else the default.
 */
export const negotiateLocale = (
  preference: Option.Option<string>,
  acceptLanguage: Option.Option<string>
): Locale =>
  Option.getOrElse(
    Option.orElse(Option.filter(preference, isLocale), () =>
      Option.flatMap(acceptLanguage, (header) =>
        Option.map(
          Arr.head(
            Arr.sortWith(
              Arr.getSomes(header.split(",").map(weightedLocale)),
              ([, weight]) => weight,
              Order.flip(Order.Number)
            )
          ),
          ([locale]) => locale
        )
      )
    ),
    () => defaultLocale
  );

const localePrefix = new RegExp(`^/(${locales.join("|")})(?=[/?#]|$)`);

/**
 * `path` (pathname and search) in another language: the first segment
 * becomes `to`, and so does the first segment of a `?redirect=` path, since
 * the visitor chose the language for where they go next too.
 */
export const switchLocale = (path: string, to: Locale): string => {
  // ponytail: any fixed origin; only the path and search come back out.
  const url = new URL(path, "https://app.invalid");
  const rest = url.pathname.split("/").slice(2).join("/");
  Option.map(Option.fromNullOr(url.searchParams.get("redirect")), (target) =>
    url.searchParams.set("redirect", target.replace(localePrefix, `/${to}`))
  );
  return `/${to}/${rest}${url.search}`;
};

/** Native language names for the language menu; never translated. */
export const localeNames = {
  en: "English",
  fr: "Français",
} satisfies Record<Locale, string>;

/** The page title and the app name, in the same language. */
export const documentTitle = (
  locale: Locale,
  pick: (locale: Locale) => string
) => ({
  meta: [{ title: `${pick(locale)} · ${m.appName({}, { locale })}` }],
});
