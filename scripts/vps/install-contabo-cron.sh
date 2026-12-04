#!/usr/bin/env bash
# Run ONCE on the Contabo VPS as root after copying scripts into /root/algo-cron/
#   bash /root/algo-cron/install-contabo-cron.sh
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE="/root/algo-cron.env"
LOG_FILE="/var/log/algo-strategy-cron.log"
RUNNER="/root/algo-cron/run-strategy-cron.sh"
WATCHDOG="/root/algo-cron/watchdog-premarket.sh"
ALERT="/root/algo-cron/send-alert.sh"

mkdir -p /root/algo-cron

install_script() {
  local src="$1"
  local dest="$2"
  if [[ -f "$src" && "$src" != "$dest" ]]; then
    cp -f "$src" "$dest"
  fi
  if [[ -f "$dest" ]]; then
    chmod 700 "$dest"
  fi
}

install_script "$DIR/run-strategy-cron.sh" "$RUNNER"
install_script "$DIR/watchdog-premarket.sh" "$WATCHDOG"
install_script "$DIR/send-alert.sh" "$ALERT"

if [[ ! -f "$ENV_FILE" ]]; then
  if [[ -f "$DIR/algo-cron.env.example" ]]; then
    cp "$DIR/algo-cron.env.example" "$ENV_FILE"
  else
    cat >"$ENV_FILE" <<'EOF'
CRON_SECRET=paste-exact-secret-here
APP_URL=https://algo-trader-umber.vercel.app
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
EOF
  fi
  chmod 600 "$ENV_FILE"
  echo "Created $ENV_FILE — edit CRON_SECRET (+ Telegram) then re-run this script."
fi

chmod 600 "$ENV_FILE"
touch "$LOG_FILE"
chmod 644 "$LOG_FILE"

# Market hours: every 15 min Mon–Fri 04–10 UTC ≈ NSE session
CRON_SCAN="*/15 4-10 * * 1-5 /root/algo-cron/run-strategy-cron.sh"
# Pre-market smoke ~09:10 IST = 03:40 UTC Mon–Fri
CRON_WATCH="40 3 * * 1-5 /root/algo-cron/watchdog-premarket.sh"

TMP="$(mktemp)"
crontab -l 2>/dev/null | grep -v 'run-strategy-cron.sh' | grep -v 'watchdog-premarket.sh' >"$TMP" || true
echo "$CRON_SCAN" >>"$TMP"
echo "$CRON_WATCH" >>"$TMP"
crontab "$TMP"
rm -f "$TMP"

echo "Installed crontab:"
crontab -l | grep -E 'run-strategy-cron|watchdog-premarket' || true
echo ""
echo "Alerts: set TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID in $ENV_FILE"
echo "Test scan:     /root/algo-cron/run-strategy-cron.sh && tail -n 3 $LOG_FILE"
echo "Test watchdog: /root/algo-cron/watchdog-premarket.sh"
echo "Test alert:    /root/algo-cron/send-alert.sh 'Algo alert test' 'If you see this, Telegram/email works.'"
