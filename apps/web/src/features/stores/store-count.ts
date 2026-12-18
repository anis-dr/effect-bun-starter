import { Boolean, Option } from "effect";

import { type Locale, m } from "#lib/i18n";

/** Group the digits after choosing the plural form from the original count. */
export const storeCount = (
  locale: Locale,
  total: number,
  query: Option.Option<string>
) => {
  const count = new Intl.NumberFormat(locale).format(total);
  const one = new Intl.PluralRules(locale).select(total) === "one";
  return Option.match(query, {
    onNone: () =>
      Boolean.match(one, {
        onTrue: () => m.storesListedOne({ count }, { locale }),
        onFalse: () => m.storesListedOther({ count }, { locale }),
      }),
    onSome: (q) =>
      Boolean.match(one, {
        onTrue: () => m.storesMatchOne({ count, q }, { locale }),
        onFalse: () => m.storesMatchOther({ count, q }, { locale }),
      }),
  });
};
