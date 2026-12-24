#!/usr/bin/env bash
# Refresh Zerodha access token with saved TOTP login. Contabo crontab.
set -euo pipefail

ENV_FILE="${ALGO_CRON_ENV:-/root/algo-cron.env}"
LOG_FILE="${ALGO_CRON_LOG:-/var/log/algo-zerodha-login.log}"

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

URL="${APP_URL%/}/api/cron/zerodha-login"
START="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

HTTP=$(curl -sS -m 55 -w "%{http_code}" -o /tmp/algo-zerodha-login-body.json \
  -H "Authorization: Bearer ${CRON_SECRET}" \
  -H "Accept: application/json" \
  "${URL}" || echo "000")

BODY_PREVIEW=$(head -c 400 /tmp/algo-zerodha-login-body.json 2>/dev/null | tr '\n' ' ' || true)
echo "${START} HTTP ${HTTP} ${BODY_PREVIEW}" >>"$LOG_FILE"

if [[ -f "$LOG_FILE" ]] && [[ $(wc -l <"$LOG_FILE") -gt 800 ]]; then
  tail -n 400 "$LOG_FILE" >"${LOG_FILE}.tmp" && mv "${LOG_FILE}.tmp" "$LOG_FILE"
fi

[[ "$HTTP" == "200" ]]
