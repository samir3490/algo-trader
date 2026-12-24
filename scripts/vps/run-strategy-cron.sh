#!/usr/bin/env bash
# Hits the Vercel strategy cron API. Intended for Contabo/Ubuntu crontab.
set -euo pipefail

ENV_FILE="${ALGO_CRON_ENV:-/root/algo-cron.env}"
LOG_FILE="${ALGO_CRON_LOG:-/var/log/algo-strategy-cron.log}"
DIR="$(cd "$(dirname "$0")" && pwd)"
ALERT="$DIR/send-alert.sh"
LATCH="/root/algo-cron/alert-latched"
# Don't spam: re-alert at most once per this many seconds while still failing
COOLDOWN_SEC="${ALERT_COOLDOWN_SEC:-3600}"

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
START_EPOCH="$(date +%s)"
BODY_FILE="/tmp/algo-cron-body.json"
ERR_FILE="/tmp/algo-cron-curl.err"
rm -f "$BODY_FILE" "$ERR_FILE"

# Vercel may run up to 300s. Wait past that so a timeout returns HTTP 504
# instead of curl aborting first and leaving the previous response body.
set +e
HTTP=$(curl -sS -m 320 -w "%{http_code}" -o "$BODY_FILE" \
  -H "Authorization: Bearer ${CRON_SECRET}" \
  -H "Accept: application/json" \
  "${URL}" 2>"$ERR_FILE")
CURL_EXIT=$?
set -e
if [[ -z "$HTTP" ]]; then
  HTTP="000"
fi
ELAPSED=$(( $(date +%s) - START_EPOCH ))
CURL_ERR=""
if [[ -f "$ERR_FILE" ]]; then
  CURL_ERR=$(tr '\n' ' ' <"$ERR_FILE" | cut -c1-240 || true)
fi

BODY_PREVIEW=$(head -c 500 "$BODY_FILE" 2>/dev/null | tr '\n' ' ' || true)
echo "${START} HTTP ${HTTP} curl ${CURL_EXIT} ${ELAPSED}s ${CURL_ERR} ${BODY_PREVIEW}" >>"$LOG_FILE"

# Keep log from growing forever (~last ~2000 lines)
if [[ -f "$LOG_FILE" ]] && [[ $(wc -l <"$LOG_FILE") -gt 2500 ]]; then
  tail -n 1500 "$LOG_FILE" >"${LOG_FILE}.tmp" && mv "${LOG_FILE}.tmp" "$LOG_FILE"
fi

if [[ "$HTTP" == "200" ]]; then
  if [[ -f "$LATCH" ]]; then
    rm -f "$LATCH"
    bash "$ALERT" \
      "Algo cron recovered" \
      "Time (UTC): ${START}
HTTP 200 again after earlier failures." \
      "ops_recovered" || true
  fi
  exit 0
fi

# Failure path — alert with cooldown
NOW=$(date +%s)
SHOULD_ALERT=1
if [[ -f "$LATCH" ]]; then
  LAST=$(cat "$LATCH" 2>/dev/null || echo 0)
  if [[ "$LAST" =~ ^[0-9]+$ ]] && (( NOW - LAST < COOLDOWN_SEC )); then
    SHOULD_ALERT=0
  fi
fi

if [[ "$SHOULD_ALERT" -eq 1 ]]; then
  echo "$NOW" >"$LATCH"
  bash "$ALERT" \
    "Algo cron FAILED" \
    "Time (UTC): ${START}
HTTP: ${HTTP}
URL: ${URL}
Body: ${BODY_PREVIEW}

Check Contabo: crontab -l, tail /var/log/algo-strategy-cron.log
Check Vercel CRON_SECRET + redeploy if 401." \
    "ops_alert" || true
fi

exit 1
