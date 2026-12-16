"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";
import {
  getPaperTradingState,
  getOrders,
  getSettings,
} from "@/lib/firebase";
import { normalizePaperTrades } from "@/lib/paper-trades/normalize";
import { resolvePaperStartingBalance } from "@/lib/paper-trading/balance";
import { computePnlBreakdown } from "@/lib/portfolio/compute-portfolio";
import {
  computeTradePeriodTotals,
  resolveTradeDateRange,
  type TradePeriodPreset,
} from "@/lib/portfolio/trade-period";
import { loadLiveFillsClient } from "@/lib/live-trading/load-live-fills";
import { reconstructOpenHoldings } from "@/lib/analytics/paper-analytics";

type Book = "paper" | "live";

const PERIODS: { key: TradePeriodPreset; label: string }[] = [
  { key: "week", label: "1W" },
  { key: "month", label: "1M" },
  { key: "year", label: "1Y" },
  { key: "all", label: "All" },
];

export default function UnifiedPnlPanel() {
  const { user } = useAuth();
  const [book, setBook] = useState<Book>("paper");
  const [period, setPeriod] = useState<TradePeriodPreset>("week");
  const [loading, setLoading] = useState(true);
  const [paper, setPaper] = useState<{
    realized: number;
    unrealized: number;
    allTime: number;
    periodPnl: number;
    periodFees: number;
    trades: number;
  } | null>(null);
  const [live, setLive] = useState<{
    dayPnl: number;
    holdingsPnl: number;
    available: number;
    periodPnl: number;
    periodFees: number;
    trades: number;
    realized: number;
    unrealized: number;
    openNames: number;
    connected: boolean;
    kiteOrders: number;
    savedLive: number;
  } | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const [state, orders, settings, liveBundle] = await Promise.all([
          getPaperTradingState(),
          getOrders(1000),
          getSettings(),
          loadLiveFillsClient(1000, {
            getIdToken: () => user!.getIdToken().catch(() => null),
          }),
        ]);
        if (cancelled) return;

        const trades = normalizePaperTrades(state.trades ?? [], orders);
        const starting = resolvePaperStartingBalance(settings);
        const breakdown = computePnlBreakdown(
          trades,
          state.holdings ?? [],
          state.balance ?? starting,
          starting
        );
        const range = resolveTradeDateRange(period);
        const totals = computeTradePeriodTotals(trades, range, {
          bookRealizedPnl: breakdown.realizedPnl,
          unmatchedFallback: false,
        });
        setPaper({
          realized: breakdown.realizedPnl,
          unrealized: breakdown.unrealizedPnl,
          allTime: breakdown.allTimePnl,
          periodPnl: totals.realizedPnl,
          periodFees: totals.fees,
          trades: totals.tradeCount,
        });

        const liveTrades = liveBundle.trades;
        const liveTotals = computeTradePeriodTotals(liveTrades, range, {
          unmatchedFallback: true,
        });
        const liveHoldings = reconstructOpenHoldings(liveTrades);
        const liveInvested = liveHoldings.reduce(
          (s, h) => s + h.qty * h.avgPrice,
          0
        );
        const liveBreakdown = computePnlBreakdown(
          liveTrades,
          liveHoldings,
          liveBundle.broker.available,
          Math.max(1, liveBundle.broker.available + liveInvested)
        );

        setLive({
          dayPnl: liveBundle.broker.dayPnl,
          holdingsPnl: liveBundle.broker.holdingsPnl,
          available: liveBundle.broker.available,
          periodPnl: liveTotals.realizedPnl,
          periodFees: liveTotals.fees,
          trades: liveTotals.tradeCount,
          realized: liveBreakdown.realizedPnl,
          unrealized:
            liveBundle.broker.connected && liveBundle.broker.holdingsPnl !== 0
              ? liveBundle.broker.holdingsPnl
              : liveBreakdown.unrealizedPnl,
          openNames:
            liveBundle.broker.holdingsCount || liveHoldings.length,
          connected: liveBundle.broker.connected,
          kiteOrders: liveBundle.kiteOrderCount,
          savedLive: liveBundle.firestoreLiveCount,
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [user, period]);

  const rows = useMemo(() => {
    if (book === "paper" && paper) {
      return [
        { label: "Period realized", value: paper.periodPnl },
        { label: "Period fees", value: -paper.periodFees },
        { label: "All-time P&L", value: paper.allTime },
        { label: "Unrealized", value: paper.unrealized },
      ];
    }
    if (book === "live" && live) {
      return [
        { label: "Period realized", value: live.periodPnl },
        { label: "Period fees", value: -live.periodFees },
        { label: "Day P&L (positions)", value: live.dayPnl },
        { label: "Holdings P&L", value: live.holdingsPnl },
        { label: "Cash available", value: live.available },
        { label: "Open names", value: live.openNames, plain: true },
      ];
    }
    return [];
  }, [book, paper, live]);

  return (
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-lg font-semibold text-text-primary">Unified P&amp;L</h2>
        <div className="flex items-center gap-1 rounded-lg bg-bg-tertiary p-1">
          {(["paper", "live"] as Book[]).map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setBook(b)}
              className={cn(
                "px-3 py-1.5 rounded-md text-xs font-semibold capitalize",
                book === b
                  ? b === "paper"
                    ? "bg-sky-100 text-sky-900"
                    : "bg-emerald-100 text-emerald-900"
                  : "text-text-tertiary hover:bg-bg-hover"
              )}
            >
              {b}
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-1 mb-2 overflow-x-auto">
        {PERIODS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => setPeriod(p.key)}
            className={cn(
              "px-2 py-1 rounded text-[11px] font-medium min-h-7",
              period === p.key
                ? "bg-accent text-brand"
                : "bg-bg-tertiary text-text-secondary"
            )}
          >
            {p.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-3 text-xs text-text-tertiary">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
        </div>
      ) : rows.length === 0 ? (
        <p className="text-xs text-text-tertiary py-2">
          {book === "live"
            ? "Connect Zerodha or place live trades to see live P&L."
            : "No paper data yet."}
        </p>
      ) : (
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {rows.map((r) => (
            <div key={r.label} className="min-w-0 shrink-0">
              <p className="text-xs text-text-tertiary">{r.label}</p>
              <p
                className={cn(
                  "text-base font-bold tabular-nums leading-tight whitespace-nowrap",
                  "plain" in r && r.plain
                    ? "text-text-primary"
                    : r.value >= 0
                      ? "text-profit"
                      : "text-loss"
                )}
              >
                {"plain" in r && r.plain ? r.value : formatCurrency(r.value)}
              </p>
            </div>
          ))}
        </div>
      )}
      {book === "paper" && paper && (
        <p className="text-[10px] text-text-tertiary mt-1.5">
          {paper.trades} trade(s) in period · realized{" "}
          {formatCurrency(paper.realized)} all-time closed
        </p>
      )}
      {book === "live" && live && (
        <p className="text-[10px] text-text-tertiary mt-1.5">
          {live.trades} fill(s) in period · {live.kiteOrders} Kite today ·{" "}
          {live.savedLive} saved LIVE
          {!live.connected ? " · Zerodha not connected" : ""}
        </p>
      )}
    </section>
  );
}
