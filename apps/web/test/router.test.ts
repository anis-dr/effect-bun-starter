import { expect, it } from "@effect/vitest";
import { Option } from "effect";

import { getRouter } from "../src/app/router.js";
import { storeSearch } from "../src/features/stores/store-search.js";

it("keeps search params as the strings the URL holds", () => {
  const { parseSearch, stringifySearch } = getRouter().options;
  const search = { limit: "1", q: "2024", sort: "true" };

  expect(parseSearch("?q=2024&limit=1&sort=true")).toEqual(search);
  expect(parseSearch(stringifySearch(search))).toEqual(search);
});

it("keeps literal store searches and drops only blank or invalid values", () => {
  expect(storeSearch("  2024  ")).toEqual(Option.some("2024"));
  expect(storeSearch("false")).toEqual(Option.some("false"));
  expect(storeSearch("  ")).toEqual(Option.none());
  expect(storeSearch("x".repeat(100))).toEqual(Option.some("x".repeat(100)));
  expect(storeSearch("x".repeat(101))).toEqual(Option.none());
});
