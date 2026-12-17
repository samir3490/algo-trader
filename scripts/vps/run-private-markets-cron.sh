#!/usr/bin/env bash
# Daily IPO / unlisted / INC42 snapshot refresh → Vercel cron route.
set -euo pipefail
ENV_FILE="${ALGO_CRON_ENV:-/root/algo-cron.env}"
# shellcheck disable=SC1090
source "$ENV_FILE"
LOG="${ALGO_PRIVATE_MARKETS_LOG:-/var/log/algo-private-markets-cron.log}"
URL="${APP_URL%/}/api/cron/private-markets"
ts() { date -u +"%Y-%m-%dT%H:%M:%SZ"; }
{
  echo "$(ts) GET $URL"
  code=$(curl -sS -o /tmp/algo-pm-cron.json -w "%{http_code}" \
    -H "Authorization: Bearer ${CRON_SECRET}" \
    -H "Accept: application/json" \
    "$URL" || echo "000")
  echo "$(ts) HTTP $code"
  head -c 800 /tmp/algo-pm-cron.json 2>/dev/null || true
  echo
} >>"$LOG" 2>&1
