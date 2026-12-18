import { Option, Schema } from "effect";

/**
 * The visitor's colour-scheme choice. `system` follows the OS; `light` and
 * `dark` pin one. Kept in a cookie so the server renders the pinned scheme
 * on `<html data-theme>` and the first paint never flashes the other one
 * (Astryx: "For RSC / SSR, set data-theme on <html>").
 */
export const ThemeMode = Schema.Literals(["system", "light", "dark"]);
export type ThemeMode = typeof ThemeMode.Type;
export type PinnedScheme = Exclude<ThemeMode, "system">;

/** The pinned scheme, or none when the choice follows the system. */
export const pinnedScheme = (mode: ThemeMode) =>
  Option.liftPredicate(mode, (m): m is PinnedScheme => m !== "system");
