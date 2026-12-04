#!/usr/bin/env bash
# Email ops alert via Vercel (uses EMAIL_* already configured there).
# Usage: send-alert.sh "subject" "body" [kind]
# kind: ops_alert | ops_recovered | cron_failed
set -euo pipefail

SUBJECT="${1:-Algo cron alert}"
BODY="${2:-}"
KIND="${3:-ops_alert}"
ENV_FILE="${ALGO_CRON_ENV:-/root/algo-cron.env}"

if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  source "$ENV_FILE"
fi

if [[ -z "${CRON_SECRET:-}" || -z "${APP_URL:-}" ]]; then
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) alert skipped: CRON_SECRET or APP_URL missing" >&2
  exit 0
fi

URL="${APP_URL%/}/api/cron/ops-alert"
# JSON-escape via python (always on Contabo)
PAYLOAD=$(SUBJECT="$SUBJECT" BODY="$BODY" KIND="$KIND" python3 - <<'PY'
import json, os
print(json.dumps({
  "title": os.environ.get("SUBJECT", "Algo cron alert"),
  "message": os.environ.get("BODY", ""),
  "kind": os.environ.get("KIND", "ops_alert"),
}))
PY
)

HTTP=$(curl -sS -m 30 -w "%{http_code}" -o /tmp/algo-alert-body.json \
  -X POST "$URL" \
  -H "Authorization: Bearer ${CRON_SECRET}" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json" \
  -d "$PAYLOAD" || echo "000")

if [[ "$HTTP" != "200" ]]; then
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) email alert HTTP ${HTTP}: $(head -c 200 /tmp/algo-alert-body.json 2>/dev/null)" >&2
  exit 0
fi
