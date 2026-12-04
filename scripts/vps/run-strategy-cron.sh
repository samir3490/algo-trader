#!/usr/bin/env bash
# Hits the Vercel strategy cron API. Intended for Contabo/Ubuntu crontab.
set -euo pipefail

ENV_FILE="${ALGO_CRON_ENV:-/root/algo-cron.env}"
LOG_FILE="${ALGO_CRON_LOG:-/var/log/algo-strategy-cron.log}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) missing env file: $ENV_FILE" >>"$LOG_FILE"
  exit 1
fi

# shellcheck disable=SC1090
source "$ENV_FILE"

if [[ -z "${CRON_SECRET:-}" || -z "${APP_URL:-}" ]]; then
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) CRON_SECRET or APP_URL empty" >>"$LOG_FILE"
  exit 1
fi

URL="${APP_URL%/}/api/cron/strategies"
START="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

HTTP=$(curl -sS -m 290 -w "%{http_code}" -o /tmp/algo-cron-body.json \
  -H "Authorization: Bearer ${CRON_SECRET}" \
  -H "Accept: application/json" \
  "${URL}" || echo "000")

BODY_PREVIEW=$(head -c 500 /tmp/algo-cron-body.json 2>/dev/null | tr '\n' ' ' || true)
echo "${START} HTTP ${HTTP} ${BODY_PREVIEW}" >>"$LOG_FILE"

# Keep log from growing forever (~last ~2000 lines)
if [[ -f "$LOG_FILE" ]] && [[ $(wc -l <"$LOG_FILE") -gt 2500 ]]; then
  tail -n 1500 "$LOG_FILE" >"${LOG_FILE}.tmp" && mv "${LOG_FILE}.tmp" "$LOG_FILE"
fi

if [[ "$HTTP" != "200" ]]; then
  exit 1
fi
