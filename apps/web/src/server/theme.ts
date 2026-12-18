import { createServerFn } from "@tanstack/react-start";
import {
  deleteCookie,
  getCookie,
  setCookie,
} from "@tanstack/react-start/server";
import { Option, Schema } from "effect";

import { pinnedScheme, ThemeMode } from "#lib/theme-mode";

const cookie = "theme";
const decodeMode = Schema.decodeUnknownOption(ThemeMode);

export const getThemeMode = createServerFn().handler(() =>
  Option.getOrElse(
    Option.flatMap(Option.fromUndefinedOr(getCookie(cookie)), decodeMode),
    (): ThemeMode => "system"
  )
);

export const setThemeMode = createServerFn({ method: "POST" })
  .validator(Schema.decodeUnknownSync(ThemeMode))
  .handler(({ data }) =>
    Option.match(pinnedScheme(data), {
      onNone: () => deleteCookie(cookie, { path: "/" }),
      onSome: (scheme) =>
        setCookie(cookie, scheme, {
          maxAge: 60 * 60 * 24 * 365,
          path: "/",
          sameSite: "lax",
        }),
    })
  );
