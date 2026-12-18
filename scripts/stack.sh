#!/usr/bin/env bash
# Use a separate database and free ports for HTTP smoke runs and UI checks.
#
#   scripts/stack.sh up <name>    create, migrate, start both Workers
#   scripts/stack.sh smoke <name> start and check the stack over HTTP
#   scripts/stack.sh down <name>  stop and drop the stack database
#
# Ignore inherited database, auth, telemetry and provider configuration.
# SUPERADMIN_EMAIL is the one optional override for verification flows.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
command="${1:-}"
name="${2:-}"
if [[ ! "$name" =~ ^[a-z0-9_]+$ ]] || [[ -z "$command" ]]; then
  echo "usage: scripts/stack.sh up|smoke|down <name: a-z 0-9 _> " >&2
  exit 2
fi
main_url="$(grep '^DATABASE_URL=' "$root/.env" | cut -d= -f2- || true)"
if [[ ! "$main_url" =~ ^postgres(ql)?://[^/@]+@(127\.0\.0\.1|localhost)(:[0-9]+)?/[a-z0-9_]+$ ]]; then
  echo "expected a loopback DATABASE_URL in .env with a simple database name" >&2
  exit 2
fi
main_db="${main_url##*/}"
db="${main_db}_${name}"
# Postgres truncates identifiers to 63 bytes: a longer name could address
# another database, the main one included.
if (($(printf %s "$db" | wc -c) > 63)); then
  echo "refusing: $db is longer than 63 bytes; use a shorter name" >&2
  exit 2
fi
url="${main_url%/*}/$db"
dir="$root/.scratchpad/stack-$name"
clean_env=(env -i "PATH=$PATH" "HOME=$HOME" "ALCHEMY_HOME=$dir/home" ALCHEMY_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1 WRANGLER_SEND_METRICS=false)

# Creates and drops through the server's `postgres` database with Bun's own
# client, so it works against any Postgres the .env points at. Arguments
# after the script reach it as `argv`.
sql() {
  "${clean_env[@]}" ADMIN_URL="${main_url%/*}/postgres" bun -e \
    "const sql = new Bun.SQL(process.env.ADMIN_URL); const argv = process.argv.slice(1); $1; await sql.close();" \
    "${@:2}"
}
db_exists() {
  sql 'const [row] = await sql`select count(*)::int as n from pg_database where datname = ${argv[0]}`; console.log(row.n)' "$db"
}
drop_db() {
  if [[ "$db" != "${main_db}_${name}" || "$db" == "$main_db" ]]; then
    echo "refusing to drop $db" >&2
    exit 1
  fi
  sql 'await sql.unsafe(`drop database if exists "${argv[0].replaceAll("\"", "\"\"")}" with (force)`)' "$db"
}
stop_processes() {
  local pid
  [[ -f "$dir/stack.pid" ]] || return 0
  pid="$(cat "$dir/stack.pid")"
  if [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null; then
    if ! ps -p "$pid" -o args= | grep -Fq -- "--stage stack_$name "; then
      echo "refusing to stop an unrelated process" >&2
      exit 1
    fi
    kill -TERM "$pid"
  fi
}

if [[ "$command" == "down" ]]; then
  if [[ ! -f "$dir/stack.env" ]] || ! grep -Fxq "DATABASE_URL=$url" "$dir/stack.env"; then
    echo "refusing to drop a database without its matching local stack" >&2
    exit 1
  fi
  stop_processes
  drop_db
  rm -rf "$dir"
  echo "down: $db"
  exit 0
fi
if [[ "$command" == "smoke" ]]; then
  SUPERADMIN_EMAIL=owner@example.com
elif [[ "$command" != "up" ]]; then
  echo "unknown command: $command" >&2
  exit 2
fi

if [[ -e "$dir/stack.env" ]] || [[ "$(db_exists)" != 0 ]]; then
  echo "refusing: stack $name exists; run scripts/stack.sh down $name first" >&2
  exit 1
fi

free_port() {
  local port
  while :; do
    port=$((RANDOM % 10000 + 40000))
    lsof -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1 || { echo "$port"; return; }
  done
}
api_port="$(free_port)"
web_port="$(free_port)"
api="http://localhost:$api_port"
while [[ "$web_port" == "$api_port" ]]; do web_port="$(free_port)"; done
web="http://localhost:$web_port"

umask 077
mkdir -p "$dir/home"
# Leave the isolated database and log in place for inspection on failure.
sql 'await sql.unsafe(`create database "${argv[0].replaceAll("\"", "\"\"")}"`)' "$db"

wait_for() {
  local deadline=$((SECONDS + 180))
  while ((SECONDS < deadline)) && kill -0 "$(cat "$dir/stack.pid")" 2>/dev/null; do
    # The first render can compile the entire SSR graph. Aborting that
    # request early also interrupts the module imports shared by later requests.
    curl -fs --max-time 120 -o /dev/null "$1" && return
    sleep 0.5
  done
  stop_processes
  echo "not up: $1 (logs in $dir)" >&2
  exit 1
}

cat >"$dir/stack.env" <<EOF
DATABASE_URL=$url
PORT=$api_port
WEB_PORT=$web_port
SUPERADMIN_EMAIL=${SUPERADMIN_EMAIL:-}
EOF
(cd "$root/packages/database" && "${clean_env[@]}" DATABASE_URL="$url" bunx drizzle-kit migrate >"$dir/migrate.log" 2>&1)
(cd "$root"; "${clean_env[@]}" DATABASE_URL="$url" PORT="$api_port" WEB_PORT="$web_port" \
  SUPERADMIN_EMAIL="${SUPERADMIN_EMAIL:-}" \
  nohup "$root/node_modules/.bin/alchemy" dev --no-input --stage "stack_$name" --env-file "$dir/stack.env" >"$dir/stack.log" 2>&1 & echo $! >"$dir/stack.pid")
wait_for "$api/health"
wait_for "$web/en"

echo "api: $api"
echo "web: $web"
echo "db:  $db"
echo "logs: $dir"
if [[ "$command" == "smoke" ]]; then
  (cd "$root"; "${clean_env[@]}" STACK_LOG="$dir/stack.log" bun --env-file="$dir/stack.env" apps/api/test/check-workers.ts)
fi
