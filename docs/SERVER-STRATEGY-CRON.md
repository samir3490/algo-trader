# Server-side strategy runner (runs when logged out)

Paper strategies run via **`GET /api/cron/strategies`** with header:

`Authorization: Bearer YOUR_CRON_SECRET`

The job:

1. Refreshes paper holding prices (Yahoo)
2. Applies **stop-loss / take-profit** from Settings
3. Scans all **running** strategies and places **paper** BUY/SELL
4. Sends email alerts (if configured)

## Vercel Cron: Hobby vs Pro (important)

| Plan | Built-in Vercel Cron | Minimum interval |
|------|----------------------|------------------|
| **Hobby** | Yes, but **once per day only** | 1× per day (deploy **fails** if you use `*/15`) |
| **Pro** | Yes | **Once per minute** (e.g. every 15 min) |

Hobby and Pro are **not** the same for Vercel’s native cron. A `*/15` schedule in `vercel.json` will **reject deployment** on Hobby.

Official docs: [Vercel Cron pricing](https://vercel.com/docs/cron-jobs/usage-and-pricing)

## Every 30 minutes on Hobby (recommended)

Use the **Contabo VPS** cron (`scripts/vps/`) — see section below.

GitHub Actions **strategy-cron** is **manual-only** (no schedule). There is **no** Vercel Cron for `/api/cron/strategies`. Pre-market and post-market jobs (Contabo watchdog, MIS square-off, daily P&L) are **disabled**. Optional weekly shortlist / monthly live email crons may still run on Vercel/GitHub.

### One-time setup

1. **Vercel** → algo-trader → **Settings** → **Environment Variables**
   - Name: `CRON_SECRET` — paste the generated value (no quotes)
   - Enable **Production** (and Preview if you use preview URLs)
   - **Save**, then **Deployments** → latest → **⋯** → **Redeploy** (required — env vars are not applied to old builds)
2. Install Contabo cron (see below) with the **same** `CRON_SECRET`

**401 Unauthorized?** Usually one of:
- Vercel `CRON_SECRET` not checked for **Production**
- Forgot to **Redeploy** after adding the variable on Vercel
- Contabo `/root/algo-cron.env` secret differs from Vercel

**503 not configured?** `CRON_SECRET` is missing on the live Vercel deployment — add it and redeploy.

Emergency manual run: **Actions** → **Strategy scan (manual)** → **Run workflow** (needs GitHub `CRON_SECRET` secret)
## Every 15 minutes on Vercel Pro

Copy `vercel.pro.json` over `vercel.json` (or merge the `crons` block), then redeploy:

```json
"schedule": "*/30 4-10 * * 1-5"
```

If you enable both Contabo and Vercel Pro cron with the same schedule, scans run **twice** — disable one of them.
## Contabo / VPS cron (recommended for continuous market-hours scans)

Keep the app on **Vercel**. Use the VPS as a reliable **30‑minute** pinger during NSE hours.

**Scripts in repo:** `scripts/vps/`

1. SSH: `ssh root@YOUR_VPS_IP`
2. Copy files from `scripts/vps/` to `/root/algo-cron/` on the VPS
3. Put the same `CRON_SECRET` as Vercel into `/root/algo-cron.env`
4. Run: `bash /root/algo-cron/install-contabo-cron.sh`
5. Verify: `tail -f /var/log/algo-strategy-cron.log`

Crontab (UTC):

- `*/30 4-10 * * 1-5` — strategy scan ≈ NSE Mon–Fri session only
- Pre-market Contabo watchdog is **off**

### Failure alerts (email)

On non-200 cron responses (with 1h cooldown), the VPS emails you via **`POST /api/cron/ops-alert`** using the same Gmail settings already on Vercel:

- `EMAIL_USER`
- `EMAIL_APP_PASSWORD`
- `EMAIL_RECIPIENT`

No Telegram. No extra secrets on the VPS beyond `CRON_SECRET`.

Test after deploy:

```bash
/root/algo-cron/send-alert.sh 'Algo alert test' 'If you got this, Contabo email alerts work.'
```

Contabo is the only automatic strategy trigger (every **30 minutes**); GitHub Actions strategy scan is manual-only.
## Alternative: cron-job.org

Create a job:

- URL: `https://YOUR_APP.vercel.app/api/cron/strategies`
- Header: `Authorization: Bearer YOUR_CRON_SECRET`
- Every **30 minutes**, weekdays, IST morning–afternoon

## Required Vercel environment variables

1. **`CRON_SECRET`** — `openssl rand -base64 32` (paste output, not the command)
2. **`FIREBASE_SERVICE_ACCOUNT_JSON`**
3. **Email:** `EMAIL_USER`, `EMAIL_APP_PASSWORD`, `EMAIL_RECIPIENT`
4. **Live orders (optional):** `ZERODHA_PROXY_URL`, `ZERODHA_PROXY_SECRET`

## Paper vs live from cron

| Mode | Cron behaviour |
|------|----------------|
| **Paper** | Full auto BUY/SELL + risk exits |
| **Live** | **Signal email only** — Zerodha tokens are in browser cookies; cron cannot place live orders yet. Use Live Trading tab or we can add server-stored tokens later. |

## Dedupe (intraday)

At most **one BUY and one SELL per symbol per 15-minute window** (IST), so repeated cron runs do not spam duplicate orders.

## Verify

```bash
curl -H "Authorization: Bearer YOUR_CRON_SECRET" https://algo-trader-umber.vercel.app/api/cron/strategies
```

- `401` — wrong secret  
- `skipped: Market closed` — outside 9:15–15:30 IST  
- `usersProcessed` / `totalTrades` — success  

Strategies must be **Running** on the Strategies page (Paper mode for auto trades).
