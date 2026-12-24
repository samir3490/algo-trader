# Security and Risk Report

No credentials are included. Live order placement was not attempted.

## Production probes, 24 December 2026, commit `f96cc9c`

| Request | Result |
| --- | --- |
| GET `/api/version` | 200, commit `f96cc9c` |
| GET `/api/cron/status` | 200, public schedule text, `marketOpen: true` |
| GET `/api/cron/strategies` without secret | 401 |
| GET `/api/system/logs` without token | 200, memory logs, empty list in this probe |
| GET `/api/paper/portfolio` | 200, in-memory balance 1000000 |
| GET `/api/market/quote?symbol=RELIANCE&exchange=NSE` | 200, Yahoo delayed price |
| GET `/api/market/history?...` | 200, daily bars returned |
| GET `/login` and app pages | 200 HTML shell |

Signed-in page behavior was not tested. HTML 200 does not mean the dashboard data was visible.

## Authorization

Cron strategy execution rejected a missing secret. That control passed.

The following are not protected, based on source and, where noted, an executed GET:

- `POST /api/strategies/scan` — no auth. Not posted, to avoid a large market-data scan.
- `POST /api/backtest/run` — no auth; may persist a Prisma row and fetch history. Not posted.
- `GET` and `POST /api/paper/portfolio` — no auth. GET executed. POST not sent, because it mutates server memory.
- `GET /api/system/logs` without a token returns process memory logs. Executed; the list was empty.

Zerodha order routes depend on request cookies and `ENABLE_LIVE_TRADING`. Those routes were not called.

Firebase web configuration is present in client source. That is normal for a Firebase web app, and it is not by itself a secret. Server service-account material was not printed. No `.env` values were copied into this report.

## Risk controls executed

| Control | Result |
| --- | --- |
| 4% default stop | PASS at −4%, does not fire at −3% |
| Explicit 2% stop | PASS |
| Auto stop disabled | PASS, position remains open |
| Max order value | PASS |
| Max positions | PASS |
| Insufficient paper cash | PASS |
| Daily loss default | FAIL, cap inactive at 0 |
| Kill switch default | Live auto trading default is off. Runtime kill-switch behavior on a signed-in account was not executed. |
| Holiday block | FAIL, weekdays only |
| Stale/delayed price block | FAIL, delayed Yahoo quote returned and labeled delayed, but execution treats quotes as live |
| Partial exit | FAIL |
| Foreign strategy exit | FAIL when sells are queued |

## Paper versus live isolation

Live auto trading defaults to off. Paper order engine writes paper state only. This audit did not prove that a paper scan cannot place a live order when live automation is enabled. That path was not executed.

## Risk verdict

Risk management: **FAIL**.  
Security: **FAIL**, because unauthenticated scan, backtest, and paper-portfolio routes remain, and delayed prices can be used for execution.

## Zerodha

Token login, expiry, rate limits, partial broker fills, and timeout reconciliation were not executed. Quote fallback to Yahoo was observed without a broker session. Zerodha integration verdict: **NOT VERIFIED**.
