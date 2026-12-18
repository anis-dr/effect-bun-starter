import { defineConfig } from "@inlang/paraglide-js";

export default defineConfig({
  emitTsDeclarations: true,
  outdir: "./src/generated/paraglide",
  outputStructure: "locale-modules",
  // Router paths and the entry cookie already choose the locale.
  strategy: ["baseLocale"],
});
