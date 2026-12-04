#!/usr/bin/env bash
# Pre-market smoke test (~09:10 IST). Alerts if the strategy cron endpoint is unhealthy.
set -euo pipefail

ENV_FILE="${ALGO_CRON_ENV:-/root/algo-cron.env}"
LOG_FILE="${ALGO_CRON_LOG:-/var/log/algo-strategy-cron.log}"
DIR="$(cd "$(dirname "$0")" && pwd)"
ALERT="$DIR/send-alert.sh"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) watchdog: missing $ENV_FILE" >>"$LOG_FILE"
  exit 1
fi

# shellcheck disable=SC1090
source "$ENV_FILE"

URL="${APP_URL%/}/api/cron/strategies"
START="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

HTTP=$(curl -sS -m 60 -w "%{http_code}" -o /tmp/algo-watchdog-body.json \
  -H "Authorization: Bearer ${CRON_SECRET}" \
  -H "Accept: application/json" \
  "${URL}" || echo "000")

BODY_PREVIEW=$(head -c 300 /tmp/algo-watchdog-body.json 2>/dev/null | tr '\n' ' ' || true)
echo "${START} WATCHDOG HTTP ${HTTP} ${BODY_PREVIEW}" >>"$LOG_FILE"

if [[ "$HTTP" == "200" ]]; then
  # Clear failure latch so next real failure alerts again
  rm -f /root/algo-cron/alert-latched
  exit 0
fi

bash "$ALERT" \
  "Algo pre-market check FAILED" \
  "Time (UTC): ${START}
HTTP: ${HTTP}
URL: ${URL}
Body: ${BODY_PREVIEW}

Fix before NSE open: check Contabo cron, /root/algo-cron.env CRON_SECRET, and Vercel." \
  "ops_alert"
