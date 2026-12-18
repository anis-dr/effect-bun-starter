// Exercise Alchemy's production Vite adapter without evaluating a stack,
// looking up credentials, planning, or selecting a state backend.
import { getToolingCompatibility } from "@alchemy.run/cloudflare/Workers/Compatibility";
import { viteBuild } from "@alchemy.run/cloudflare/Workers/Sources/Vite";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, FileSystem, Path, Match, Predicate } from "effect";

import { workerDefaults } from "../apps/api/src/worker-defaults.ts";

const check = Effect.gen(function* checkWebWorker() {
  const compatibility = getToolingCompatibility(
    { ...workerDefaults.compatibility, flags: [] },
    "src/server.ts"
  );
  const build = yield* viteBuild(
    "apps/web",
    { VITE_API_URL: "https://api.example.com" },
    {
      compatibilityDate: compatibility.date,
      compatibilityFlags: compatibility.flags,
    },
    "Web"
  );
  const bundle = yield* build.serverBundle;
  if (!bundle || !build.clientDirectory)
    return yield* Effect.fail("Missing Start Worker or browser assets");

  // StyleX rehashes the stylesheet after adding the app's rules. The
  // server manifest and static asset directory must agree on its name.
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const styles = new Set<string>();
  for (const file of bundle.files) {
    if (!file.path.endsWith(".js")) continue;
    const code = Match.value(file.content).pipe(
      Match.when(Predicate.isString, (text) => text),
      Match.orElse((bytes) => new TextDecoder().decode(bytes))
    );
    for (const match of code.matchAll(/assets\/[\w-]+\.css/gu))
      styles.add(match[0]);
  }
  if (!styles.size)
    return yield* Effect.fail("Missing stylesheet in the server manifest");
  const directory = build.clientDirectory;
  const sheets = yield* Effect.forEach(styles, (style) =>
    fs.readFileString(path.join(directory, style))
  );
  if (
    !sheets.some(
      (css) =>
        css.includes("--color-background-body") && css.includes("@layer app")
    )
  )
    return yield* Effect.fail(
      "Missing Astryx or StyleX rules in the bundled stylesheets"
    );
  yield* Effect.logInfo("Start Worker and styles verified");
});

NodeRuntime.runMain(check.pipe(Effect.provide(NodeServices.layer)));
