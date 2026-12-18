import { StoresQuery } from "@effect-bun-starter/domain";
import { flow, Option, Schema } from "effect";

/** Both a URL and an in-place search use the API's trimmed query. A blank
 * or invalid value shows all stores and leaves q out of the URL. */
export const storeSearch = flow(
  Schema.decodeUnknownOption(StoresQuery.fields.q),
  Option.flatMap(Option.fromUndefinedOr),
  Option.filter((text) => text !== "")
);
