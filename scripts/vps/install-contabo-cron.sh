#!/usr/bin/env bash
# Run ONCE on the Contabo VPS as root after copying scripts into /root/algo-cron/
#   bash /root/algo-cron/install-contabo-cron.sh
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE="/root/algo-cron.env"
LOG_FILE="/var/log/algo-strategy-cron.log"
RUNNER="/root/algo-cron/run-strategy-cron.sh"
DHAN_RENEW="/root/algo-cron/run-dhan-renew.sh"
ZERODHA_LOGIN="/root/algo-cron/run-zerodha-login.sh"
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
install_script "$DIR/run-dhan-renew.sh" "$DHAN_RENEW"
install_script "$DIR/run-zerodha-login.sh" "$ZERODHA_LOGIN"
install_script "$DIR/run-private-markets-cron.sh" "/root/algo-cron/run-private-markets-cron.sh"
install_script "$DIR/send-alert.sh" "$ALERT"

if [[ ! -f "$ENV_FILE" ]]; then
  if [[ -f "$DIR/algo-cron.env.example" ]]; then
    cp "$DIR/algo-cron.env.example" "$ENV_FILE"
  else
    cat >"$ENV_FILE" <<'EOF'
CRON_SECRET=paste-exact-secret-here
APP_URL=https://algo-trader-umber.vercel.app
EOF
  fi
  chmod 600 "$ENV_FILE"
  echo "Created $ENV_FILE — edit CRON_SECRET then re-run this script."
fi

chmod 600 "$ENV_FILE"
touch "$LOG_FILE"
chmod 644 "$LOG_FILE"
touch /var/log/algo-dhan-renew.log
chmod 644 /var/log/algo-dhan-renew.log
touch /var/log/algo-zerodha-login.log
chmod 644 /var/log/algo-zerodha-login.log

# Market hours: every 30 min Mon–Fri 04–10 UTC ≈ NSE session
CRON_SCAN="*/30 4-10 * * 1-5 /root/algo-cron/run-strategy-cron.sh"
# Dhan token renew: twice daily EVERY day (incl. weekends) so 24h tokens stay alive.
# 02:00 and 14:00 UTC ≈ 07:30 and 19:30 IST
CRON_DHAN="0 2,14 * * * /root/algo-cron/run-dhan-renew.sh"
# Zerodha TOTP login: weekdays before the NSE open. 02:45 and 03:15 UTC = 08:15 and 08:45 IST.
CRON_ZERODHA="45 2 * * 1-5 /root/algo-cron/run-zerodha-login.sh"
CRON_ZERODHA_RETRY="15 3 * * 1-5 /root/algo-cron/run-zerodha-login.sh"
# Private markets (IPO / unlisted / INC42): once daily ~08:00 IST (02:30 UTC)
CRON_PM="30 2 * * * /root/algo-cron/run-private-markets-cron.sh"

TMP="$(mktemp)"
crontab -l 2>/dev/null \
  | grep -v 'run-strategy-cron.sh' \
  | grep -v 'run-dhan-renew.sh' \
  | grep -v 'run-zerodha-login.sh' \
  | grep -v 'run-private-markets-cron.sh' \
  | grep -v 'watchdog-premarket.sh' >"$TMP" || true
echo "$CRON_SCAN" >>"$TMP"
echo "$CRON_DHAN" >>"$TMP"
echo "$CRON_ZERODHA" >>"$TMP"
echo "$CRON_ZERODHA_RETRY" >>"$TMP"
echo "$CRON_PM" >>"$TMP"
crontab "$TMP"
rm -f "$TMP"

echo "Installed crontab:"
crontab -l | grep -E 'run-strategy-cron|run-dhan-renew|run-zerodha-login|run-private-markets|watchdog-premarket' || true
echo ""
echo "Strategy scan: Mon–Fri market hours only."
echo "Dhan renew: every day 02:00 + 14:00 UTC (keeps access token alive over weekends)."
echo "Zerodha login: weekdays 02:45 + 03:15 UTC (TOTP refresh before the NSE open)."
echo "Private markets: daily 02:30 UTC (NSE IPO + UnlistedZone + INC42)."
echo "Test scan:  /root/algo-cron/run-strategy-cron.sh && tail -n 3 $LOG_FILE"
echo "Test renew: /root/algo-cron/run-dhan-renew.sh && tail -n 3 /var/log/algo-dhan-renew.log"
echo "Test Zerodha: /root/algo-cron/run-zerodha-login.sh && tail -n 3 /var/log/algo-zerodha-login.log"
echo "Test PM:    /root/algo-cron/run-private-markets-cron.sh && tail -n 3 /var/log/algo-private-markets-cron.log"
echo "Test alert: /root/algo-cron/send-alert.sh 'Algo alert test' 'If you see this, email works.'"
