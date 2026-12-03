#!/usr/bin/env bash
# Local PostgreSQL harness for migrations + RLS tests (no Docker required).
# Usage: scripts/db/local.sh start|stop|reset|psql
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
[ -x "$PGBIN/psql" ] || PGBIN="$(dirname "$(command -v psql)")"
DATA="$ROOT/.local/pg"
PORT="${NF_DB_PORT:-54329}"
DB="${NF_DB_NAME:-nailflow_test}"
RUNAS=()
if [ "$(id -u)" = "0" ]; then RUNAS=(runuser -u postgres --); fi

pgctl() { "${RUNAS[@]}" "$PGBIN/pg_ctl" -D "$DATA" "$@"; }
psql_() { "$PGBIN/psql" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q "$@"; }

start() {
  # CI: an external PostgreSQL service is provided (NF_DB_EXTERNAL=1); nothing to start.
  if [ "${NF_DB_EXTERNAL:-0}" = "1" ]; then return 0; fi
  mkdir -p "$ROOT/.local"
  if [ ! -f "$DATA/PG_VERSION" ]; then
    mkdir -p "$DATA"; [ ${#RUNAS[@]} -gt 0 ] && chown -R postgres "$ROOT/.local"
    "${RUNAS[@]}" "$PGBIN/initdb" -D "$DATA" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null
  fi
  if ! "$PGBIN/pg_isready" -h 127.0.0.1 -p "$PORT" -q; then
    pgctl -o "-p $PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp -c timezone=UTC" -l "$DATA/server.log" -w start >/dev/null
  fi
}

reset() {
  start
  psql_ -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB"
  psql_ -d "$DB" -f "$ROOT/scripts/db/supabase-shim.sql"
  for f in "$ROOT"/supabase/migrations/*.sql; do
    psql_ -d "$DB" -f "$f" || { echo "Migration failed: $f" >&2; exit 1; }
  done
  if [ "${NF_SEED:-0}" = "1" ]; then psql_ -d "$DB" -f "$ROOT/supabase/seed.sql"; fi
  echo "Database $DB ready on port $PORT ($(ls "$ROOT"/supabase/migrations/*.sql | wc -l) migrations)"
}

case "${1:-start}" in
  start) start ;;
  stop) pgctl stop -m fast ;;
  reset) reset ;;
  psql) shift; psql_ -d "$DB" "$@" ;;
  *) echo "unknown command $1" >&2; exit 2 ;;
esac
