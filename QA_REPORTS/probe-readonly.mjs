const base = "https://algo-trader-umber.vercel.app";
const paths = [
  "/api/version",
  "/api/cron/status",
  "/api/system/logs",
  "/api/paper/portfolio",
  "/api/cron/strategies",
  "/api/market/quote?symbol=RELIANCE&exchange=NSE",
  "/api/market/history?symbol=RELIANCE&exchange=NSE&timeframe=Day",
  "/login",
  "/dashboard",
  "/paper-trading",
  "/live-trading",
  "/settings",
  "/strategies",
  "/orders",
  "/analytics",
  "/ipo",
];

for (const p of paths) {
  try {
    const res = await fetch(base + p, { redirect: "manual" });
    const text = await res.text();
    const snippet = text.replace(/\s+/g, " ").slice(0, 180);
    console.log(`${res.status} ${p} :: ${snippet}`);
  } catch (err) {
    console.log(`ERR ${p} :: ${err instanceof Error ? err.message : String(err)}`);
  }
}
