#!/usr/bin/env bash
# Send ops alert via Telegram and/or Gmail. Sourced env from /root/algo-cron.env.
# Usage: send-alert.sh "subject" "body"
set -euo pipefail

SUBJECT="${1:-Algo cron alert}"
BODY="${2:-}"
ENV_FILE="${ALGO_CRON_ENV:-/root/algo-cron.env}"

if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  source "$ENV_FILE"
fi

SENT=0
TEXT="${SUBJECT}"$'\n'"${BODY}"

if [[ -n "${TELEGRAM_BOT_TOKEN:-}" && -n "${TELEGRAM_CHAT_ID:-}" ]]; then
  if curl -sS -m 20 -X POST \
    "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" \
    -d "chat_id=${TELEGRAM_CHAT_ID}" \
    --data-urlencode "text=${TEXT}" \
    -o /tmp/algo-alert-tg.json; then
    SENT=1
  fi
fi

if [[ -n "${EMAIL_USER:-}" && -n "${EMAIL_APP_PASSWORD:-}" ]]; then
  TO="${EMAIL_RECIPIENT:-$EMAIL_USER}"
  RAW=$(mktemp)
  {
    echo "From: AlgoTrader VPS <${EMAIL_USER}>"
    echo "To: ${TO}"
    echo "Subject: ${SUBJECT}"
    echo "MIME-Version: 1.0"
    echo "Content-Type: text/plain; charset=UTF-8"
    echo
    echo "$BODY"
  } >"$RAW"
  if curl -sS -m 30 --url "smtps://smtp.gmail.com:465" --ssl-reqd \
    --mail-from "$EMAIL_USER" --mail-rcpt "$TO" \
    --user "${EMAIL_USER}:${EMAIL_APP_PASSWORD}" -T "$RAW" \
    -o /tmp/algo-alert-mail.log; then
    SENT=1
  fi
  rm -f "$RAW"
fi

if [[ "$SENT" -eq 0 ]]; then
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) alert not sent (configure TELEGRAM_* or EMAIL_* in $ENV_FILE)" >&2
  exit 0
fi
