#!/usr/bin/env bash
# Seeds the demo account into the PREVIEW Supabase project through the Management API.
# Usage: DEMO_EMAIL=… DEMO_PASSWORD=… SUPABASE_PROJECT_REF=… scripts/demo/seed-demo.sh
# Requires an access token for api.supabase.com (Authorization: Bearer). Never run against production.
set -euo pipefail
: "${DEMO_EMAIL:?}" "${DEMO_PASSWORD:?}" "${SUPABASE_PROJECT_REF:?}"
dir=$(cd "$(dirname "$0")" && pwd)
body=$(DEMO_EMAIL="$DEMO_EMAIL" DEMO_PASSWORD="$DEMO_PASSWORD" python3 -c '
import json, os, sys
sql = open(sys.argv[1]).read().replace("{{DEMO_EMAIL}}", os.environ["DEMO_EMAIL"]).replace("{{DEMO_PASSWORD}}", os.environ["DEMO_PASSWORD"].replace("'"'"'", "'"'"''"'"'"))
print(json.dumps({"query": sql, "read_only": False}))' "$dir/seed-demo.sql")
curl -sS --fail-with-body -X POST "https://api.supabase.com/v1/projects/$SUPABASE_PROJECT_REF/database/query" \
  ${SUPABASE_ACCESS_TOKEN:+-H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN"} -H "Content-Type: application/json" --data-binary "$body"
echo
