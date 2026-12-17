const { Client } = require("ssh2");
const fs = require("fs");
const path = require("path");

const host = process.env.VPS_HOST || "77.216.190.158";
const password = process.env.VPS_PASS;
const keyPath = process.env.VPS_KEY_PATH;
if (!password && !keyPath) {
  console.error("VPS_PASS or VPS_KEY_PATH required");
  process.exit(1);
}
if (keyPath && !fs.existsSync(keyPath)) {
  console.error("VPS_KEY_PATH not found:", keyPath);
  process.exit(1);
}

const dir = __dirname;
const files = [
  "run-strategy-cron.sh",
  "run-dhan-renew.sh",
  "send-alert.sh",
  "install-contabo-cron.sh",
  "algo-cron.env.example",
];

const remoteCmd = `set -e
mkdir -p /root/algo-cron
chmod 700 /root/algo-cron/*.sh 2>/dev/null || true
ENV=/root/algo-cron.env
touch "$ENV"; chmod 600 "$ENV"
for f in /root/algo-cron/*.sh; do sed -i 's/\\r$//' "$f"; done
# Remove legacy pre-market watchdog from disk + crontab via installer
rm -f /root/algo-cron/watchdog-premarket.sh
bash /root/algo-cron/install-contabo-cron.sh
echo '--- crontab ---'
crontab -l
echo '--- smoke strategy ---'
/root/algo-cron/run-strategy-cron.sh || true
tail -n 2 /var/log/algo-strategy-cron.log
echo '--- smoke dhan renew ---'
/root/algo-cron/run-dhan-renew.sh || true
tail -n 2 /var/log/algo-dhan-renew.log
`;

const conn = new Client();
conn
  .on("ready", () => {
    conn.sftp((err, sftp) => {
      if (err) {
        console.error(err);
        process.exit(1);
      }
      let i = 0;
      const next = () => {
        if (i >= files.length) {
          conn.exec(remoteCmd, { pty: true }, (e, stream) => {
            if (e) {
              console.error(e);
              process.exit(1);
            }
            stream.on("data", (d) => process.stdout.write(d));
            stream.stderr.on("data", (d) => process.stderr.write(d));
            stream.on("close", (c) => {
              conn.end();
              process.exit(c || 0);
            });
          });
          return;
        }
        const name = files[i++];
        const local = path.join(dir, name);
        const remote = `/root/algo-cron/${name}`;
        console.log("upload", name);
        sftp.fastPut(local, remote, (e2) => {
          if (e2) {
            console.error(e2);
            process.exit(1);
          }
          next();
        });
      };
      next();
    });
  })
  .on("error", (e) => {
    console.error(e);
    process.exit(1);
  })
  .connect({
    host,
    username: "root",
    password: password || undefined,
    privateKey: keyPath ? fs.readFileSync(keyPath) : undefined,
    tryKeyboard: Boolean(password),
    readyTimeout: 30000,
  });
