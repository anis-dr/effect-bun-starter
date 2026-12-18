#!/usr/bin/env bash
# Exercise the real CLI configs without introducing failing source files in the workspaces.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .scratchpad
fixture=$(mktemp -d .scratchpad/quality-test.XXXXXX)
trap 'rm -rf "$fixture"' EXIT

# Require a finding (1), not a configuration or tool failure (2).
reject() {
  local status=0
  "$@" >"$fixture/report.json" 2>"$fixture/diagnostics" || status=$?
  if [[ $status != 1 ]]; then
    cat "$fixture/diagnostics" "$fixture/report.json" >&2
    echo "expected a failed gate, got $status from $*" >&2
    exit 1
  fi
}

tsc --ignoreConfig --noEmit --target es2023 --module nodenext --skipLibCheck \
  tools/oxlint/anti-slop/rules/real-database-errors.ts

cp .fallowrc.jsonc "$fixture/"
mkdir -p "$fixture"/{packages/{auth,database,domain}/src,apps/web/src/{app,server,features,lib}}
echo '{"private":true,"workspaces":["apps/*","packages/*"]}' >"$fixture/package.json"
echo '{"name":"@effect-bun-starter/web","private":true}' >"$fixture/apps/web/package.json"
for package in auth database domain; do
  printf '{"name":"@effect-bun-starter/%s","exports":"./src/index.ts"}\n' "$package" >"$fixture/packages/$package/package.json"
done
echo 'export const user = "user"' >"$fixture/packages/database/src/index.ts"
echo 'export const role = "member"' >"$fixture/packages/domain/src/index.ts"
echo 'export { user } from "../../database/src/index"' >"$fixture/packages/auth/src/index.ts"
echo 'export { role } from "@effect-bun-starter/domain"' >"$fixture/apps/web/src/app/client.ts"
echo 'export const language = "en"' >"$fixture/apps/web/src/lib/i18n.ts"
echo 'export { language } from "../lib/i18n"' >"$fixture/apps/web/src/features/page.ts"
echo 'export { role } from "@effect-bun-starter/domain"' >"$fixture/apps/web/src/server/session.ts"
echo 'import "../features/page"; import "../server/session"' >>"$fixture/apps/web/src/app/client.ts"
check=(fallow architecture --root "$fixture" --fail-on-issues --format json --quiet)
"${check[@]}" >"$fixture/pass.json"
echo 'import "../../auth/src/index"' >>"$fixture/packages/database/src/index.ts"
echo 'import "@effect-bun-starter/database"' >>"$fixture/apps/web/src/app/client.ts"
echo 'import "../features/page"' >>"$fixture/apps/web/src/lib/i18n.ts"
echo 'import "../server/session"' >>"$fixture/apps/web/src/features/page.ts"
echo 'import "@effect-bun-starter/auth"' >>"$fixture/apps/web/src/server/session.ts"
reject "${check[@]}"
bun -e '
  const report = await Bun.file(process.argv[1]).json()
  for (const from of ["database", "web", "features", "server", "lib"]) {
    if (!report.boundary_violations.some(v => v.from_zone === from)) throw Error("Missing boundary for " + from)
  }
  if (!report.circular_dependencies.length) throw Error("Missed the database/auth cycle")
' "$fixture/report.json"

cat >"$fixture/query.test.ts" <<'TS'
import { SqlError as Errors } from "effect/sql"
import { EffectDrizzleQueryError as QueryError } from "drizzle-orm/effect-core/errors"
import * as DatabaseErrors from "effect/sql/SqlError"

export const reason = new Errors.ConnectionError({})
export const query = new QueryError({})
export const violation = new DatabaseErrors.UniqueViolation({})
export const fromFactory = Errors.SqlError.make({})
export const shadow = (QueryError: ErrorConstructor) => new QueryError()
export const unsafe = "value" as string
export const accepted = new Error("ordinary application error")
TS
reject oxlint --disable-nested-config --no-ignore --format json "$fixture/query.test.ts"
bun -e '
  const { diagnostics } = await Bun.file(process.argv[1]).json()
  const lines = name => diagnostics.filter(d => d.code.includes(name))
    .map(d => d.labels[0].span.line).sort().join(",")
  if (lines("real-database-errors") !== "5,6,7,8" || lines("require-safety-comment") !== "10") {
    console.error(diagnostics)
    process.exit(1)
  }
' "$fixture/report.json"
