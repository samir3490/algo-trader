#!/usr/bin/env bash
# Run ONCE on the Contabo VPS as root after copying scripts into /root/algo-cron/
#   bash /root/algo-cron/install-contabo-cron.sh
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE="/root/algo-cron.env"
LOG_FILE="/var/log/algo-strategy-cron.log"
RUNNER="/root/algo-cron/run-strategy-cron.sh"

mkdir -p /root/algo-cron
if [[ "$DIR/run-strategy-cron.sh" != "$RUNNER" ]]; then
  cp -f "$DIR/run-strategy-cron.sh" "$RUNNER"
fi
chmod 700 "$RUNNER"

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
  echo "Created $ENV_FILE — edit CRON_SECRET then re-run this script or install crontab manually."
fi

chmod 600 "$ENV_FILE"
touch "$LOG_FILE"
chmod 644 "$LOG_FILE"

# Market hours approx: 09:15–15:30 IST = 03:45–10:00 UTC
# Contabo EU cron uses system UTC. Every 15 min Mon–Fri 04–10 UTC covers the session.
CRON_LINE="*/15 4-10 * * 1-5 /root/algo-cron/run-strategy-cron.sh"

# Remove old algo cron lines, then add ours
TMP="$(mktemp)"
crontab -l 2>/dev/null | grep -v 'run-strategy-cron.sh' >"$TMP" || true
echo "$CRON_LINE" >>"$TMP"
crontab "$TMP"
rm -f "$TMP"

echo "Installed crontab:"
crontab -l | grep run-strategy-cron || true
echo ""
echo "Test now (may return market closed outside NSE hours):"
echo "  /root/algo-cron/run-strategy-cron.sh && tail -n 3 $LOG_FILE"
echo ""
echo "Edit secret if needed:  nano $ENV_FILE"
