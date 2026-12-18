import { paraglideVitePlugin } from "@inlang/paraglide-js";
import babel from "@rolldown/plugin-babel";
import stylex from "@stylexjs/unplugin";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const config = defineConfig({
  // Alchemy injects the Cloudflare Vite plugin during dev and deployment.
  build: { rolldownOptions: { external: [/^cloudflare:/u] } },
  optimizeDeps: { exclude: ["@opentelemetry/instrumentation-fetch"] },
  plugins: [
    paraglideVitePlugin({ project: "./project.inlang" }),
    devtools(),
    tanstackStart({
      client: { entry: "app/client.tsx" },
      router: {
        entry: "app/router.tsx",
        generatedRouteTree: "app/routeTree.gen.ts",
      },
      start: { entry: "app/start.ts" },
    }),
    // Compiles the app's own `stylex.create` (ADR 0015, step 4). Astryx ships
    // precompiled with the default `x` class prefix, so ours use `p` (as
    // Astryx's example-nextjs-stylex does), and our rules sit in layers after
    // Astryx's so an `xstyle` override wins over the theme.
    // SAFETY: StyleX declares its Vite adapter as any. The web build exercises the plugin.
    stylex.vite({
      classNamePrefix: "p",
      devMode: "css-only",
      useCSSLayers: {
        before: ["reset", "astryx-base", "astryx-theme"],
        prefix: "app",
      },
    }) as Plugin,
    viteReact(),
    babel({
      include: /\.[jt]sx?$/,
      presets: [reactCompilerPreset()],
    }),
  ],
  resolve: { tsconfigPaths: true },
  ssr: { noExternal: ["@astryxdesign/theme-neutral"] },
});

export default config;
