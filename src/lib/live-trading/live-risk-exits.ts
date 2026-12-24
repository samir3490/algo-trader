import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import type { AppSettings } from "@/lib/firebase";
import {
  evaluatePositionRiskExit,
  holdingPnlPercent,
  type RiskExitMarketContext,
  type RiskExitSignal,
} from "@/lib/risk/paper-risk-guard";
import type { PaperPosition } from "@/lib/portfolio/types";
import {
  findSellLot,
  lotsFromKiteHoldings,
  lotsFromKitePositions,
  type BrokerLot,
} from "@/lib/live-trading/broker-lots";
import { loadLiveBook } from "@/lib/live-trading/live-book";
import { placeLiveAlgoOrder } from "@/lib/live-trading/place-live-algo-order";
import { isLiveRuleOn } from "@/lib/settings/live-rules";
import type { DhanCredentials } from "@/lib/brokers/dhan/client";
import { loadDhanQuoteCreds } from "@/lib/market-data/dhan-quote-creds";
import { prefetchDhanQuotes } from "@/lib/market-data/dhan-quotes";
import { resolveLiveQuote, type KiteCreds } from "@/lib/market-data/resolve-live-quote";
import { isExecutableQuoteSource } from "@/lib/market-data/resolve-execution-price";
import { fetchYahooHistory } from "@/lib/market-data/history";
import { syncCorporateActions } from "@/lib/corporate-actions/sync";
import { dayChangePercent } from "@/lib/corporate-actions/detect";
import { isPeakStuckAtEntry } from "@/lib/risk/paper-risk-guard";

export interface LiveRiskExitResult {
  exits: (RiskExitSignal & { qty?: number; price?: number; orderId?: string })[];
  skips: { symbol: string; message: string }[];
  peaksUpdated: number;
}

function asPosition(
  lot: BrokerLot,
  peakPrice: number,
  entryTime?: string
): PaperPosition {
  return {
    id: `live:${lot.symbol}:${lot.product}`,
    symbol: lot.symbol,
    exchange: lot.exchange,
    quantity: lot.qty,
    entryPrice: lot.avgPrice,
    ltp: lot.ltp,
    peakPrice: Math.max(peakPrice, lot.ltp, lot.avgPrice),
    entryTime: entryTime || new Date(0).toISOString(),
    product: lot.product,
    ownerStrategyId: "live_risk",
    ownerStrategyName: "Live risk exit",
    state: "OPEN",
  };
}

async function loadAlgoPeaks(
  db: Firestore,
  userId: string
): Promise<Record<string, number>> {
  const snap = await db.doc(`users/${userId}/data/liveTrading`).get();
  const raw = snap.exists
    ? (snap.data() as { algoPeakPrices?: Record<string, number> }).algoPeakPrices
    : undefined;
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) out[k.toUpperCase()] = n;
  }
  return out;
}

async function saveAlgoPeaks(
  db: Firestore,
  userId: string,
  peaks: Record<string, number>
): Promise<void> {
  await db.doc(`users/${userId}/data/liveTrading`).set(
    {
      algoPeakPrices: peaks,
      algoPeaksUpdatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

async function refreshLotLtp(
  lot: BrokerLot,
  dhan?: DhanCredentials | null,
  kite?: KiteCreds | null
): Promise<BrokerLot> {
  try {
    const q = await resolveLiveQuote(lot.symbol, lot.exchange, kite, dhan);
    if (q?.lastPrice && q.lastPrice > 0 && isExecutableQuoteSource(q.source)) {
      return { ...lot, ltp: q.lastPrice };
    }
  } catch {
    /* keep broker or average price */
  }
  if (lot.ltp > 0) return lot;
  return { ...lot, ltp: lot.avgPrice };
}

/**
 * Independently evaluate stop / trail / take-profit on live algo open symbols
 * using Zerodha holdings (incl. T1) and positions — does not depend on paper.
 */
export async function applyLiveRiskExits(
  db: Firestore,
  userId: string,
  settings: AppSettings,
  options?: {
    /** Symbols already sold live this run (skip duplicate). */
    alreadySold?: Set<string>;
    now?: Date;
    /** Day change % from prior corporate-action sync (shared with paper). */
    dayChangeBySymbol?: Record<string, number>;
    /** Pre-adjusted peaks from corporate-action sync. */
    algoPeaks?: Record<string, number>;
  }
): Promise<LiveRiskExitResult> {
  const exits: LiveRiskExitResult["exits"] = [];
  const skips: LiveRiskExitResult["skips"] = [];

  if (!isLiveRuleOn(settings, "liveAutoTradingEnabled")) {
    return { exits, skips, peaksUpdated: 0 };
  }

  const dhanQuotes = await loadDhanQuoteCreds(userId);
  const book = await loadLiveBook(db, userId);
  if (!book.ok) {
    skips.push({
      symbol: "*",
      message: book.message || "Live book unavailable for risk exits",
    });
    return { exits, skips, peaksUpdated: 0 };
  }
  if (book.broker !== "dhan" && !book.kite) {
    skips.push({
      symbol: "*",
      message: book.message || "Zerodha session unavailable for risk exits",
    });
    return { exits, skips, peaksUpdated: 0 };
  }

  const openSymbols = book.openSymbols;
  if (openSymbols.size === 0) {
    return { exits, skips, peaksUpdated: 0 };
  }

  let lots: BrokerLot[] = [];
  if (book.broker === "dhan" && book.dhanClientId && book.dhanAccessToken) {
    try {
      const { dhanGetHoldings, dhanGetPositions } = await import(
        "@/lib/brokers/dhan/client"
      );
      const creds = {
        clientId: book.dhanClientId,
        accessToken: book.dhanAccessToken,
      };
      lots = [
        ...(await dhanGetPositions(creds)),
        ...(await dhanGetHoldings(creds)),
      ];
    } catch (e) {
      skips.push({
        symbol: "*",
        message:
          e instanceof Error
            ? `Dhan lots failed: ${e.message}`
            : "Dhan lots failed",
      });
      return { exits, skips, peaksUpdated: 0 };
    }
  } else {
    let holdingsRaw: unknown = [];
    let positionsRaw: unknown = { net: [] };
    try {
      holdingsRaw = await book.kite!.getHoldings();
    } catch {
      /* positions may still work */
    }
    try {
      positionsRaw = await book.kite!.getPositions();
    } catch {
      /* ignore */
    }
    lots = [
      ...lotsFromKitePositions(positionsRaw),
      ...lotsFromKiteHoldings(holdingsRaw),
    ];
  }

  let peaks =
    options?.algoPeaks ?? (await loadAlgoPeaks(db, userId));
  let peaksDirty = false;
  const dayChangeBySymbol: Record<string, number> = {
    ...(options?.dayChangeBySymbol ?? {}),
  };
  const already = options?.alreadySold ?? new Set<string>();
  const product = settings.defaultProduct || "CNC";
  const now = options?.now ?? new Date();

  // Adjust live peaks + persist CA events (also reusable by paper on next sync).
  if (!options?.algoPeaks) {
    try {
      const ca = await syncCorporateActions({
        db,
        userId,
        paperState: { balance: 0, holdings: [], positions: [], trades: [] },
        brokerLots: lots,
        livePeaks: peaks,
        now,
      });
      peaks = ca.livePeaks;
      if (ca.livePeaksChanged) peaksDirty = true;
      for (const [sym, pct] of Object.entries(ca.dayChangeBySymbol)) {
        dayChangeBySymbol[sym] = pct;
      }
    } catch (e) {
      console.error("Live corporate-action sync failed:", e);
    }
  }

  await prefetchDhanQuotes(
    dhanQuotes,
    [...openSymbols].map((symbol) => ({ symbol, exchange: "NSE" }))
  );

  for (const sym of openSymbols) {
    if (already.has(sym)) continue;

    const lot = findSellLot(lots, sym, product);
    if (!lot) {
      skips.push({
        symbol: sym,
        message: `Live risk: no broker lot for ${sym} (check T1/holdings)`,
      });
      continue;
    }

    const kiteCreds =
      book.apiKey && book.accessToken
        ? { apiKey: book.apiKey, accessToken: book.accessToken }
        : null;
    let priced = await refreshLotLtp(lot, dhanQuotes, kiteCreds);
    let prevPeak = peaks[sym] ?? priced.avgPrice;
    // Recover missed highs when peak never left avg (same bug class as paper).
    if (
      isPeakStuckAtEntry({
        entryPrice: priced.avgPrice,
        ltp: priced.ltp,
        peakPrice: prevPeak,
      })
    ) {
      try {
        const bars = await fetchYahooHistory(
          priced.symbol,
          priced.exchange,
          "Day"
        );
        // No reliable live entry date — only look at ~90 recent sessions.
        const recent = bars.slice(-90);
        let histHigh = prevPeak;
        for (const b of recent) {
          if (b.high > histHigh) histHigh = b.high;
        }
        if (histHigh > prevPeak + 0.01) {
          prevPeak = histHigh;
          peaksDirty = true;
        }
      } catch {
        /* keep prevPeak */
      }
    }
    const nextPeak = Math.max(prevPeak, priced.ltp, priced.avgPrice);
    if (nextPeak > (peaks[sym] ?? 0)) {
      peaks[sym] = nextPeak;
      peaksDirty = true;
    }

    if (dayChangeBySymbol[sym] == null && priced.ltp > 0) {
      try {
        const q = await resolveLiveQuote(
          priced.symbol,
          priced.exchange,
          kiteCreds,
          dhanQuotes
        );
        if (q?.close && q.lastPrice && isExecutableQuoteSource(q.source)) {
          dayChangeBySymbol[sym] = dayChangePercent(q.close, q.lastPrice);
        }
      } catch {
        /* keep undefined */
      }
    }

    const market: RiskExitMarketContext | undefined =
      dayChangeBySymbol[sym] != null
        ? { dayChangePercent: dayChangeBySymbol[sym], caGapGuard: true }
        : undefined;

    const position = asPosition(priced, peaks[sym] ?? nextPeak);
    const signal = evaluatePositionRiskExit(position, settings, now, market);
    if (!signal) continue;

    const liveSell = await placeLiveAlgoOrder(db, userId, {
      side: "SELL",
      symbol: priced.symbol,
      exchange: priced.exchange,
      price: priced.ltp,
      qty: priced.qty,
      product: priced.product || product,
      settings: {
        liveOrderNotional: settings.liveOrderNotional,
        liveCapitalLimit: settings.liveCapitalLimit,
        liveAutoTradingEnabled: true,
        liveRuleEnforceCapitalLimits: isLiveRuleOn(
          settings,
          "liveRuleEnforceCapitalLimits"
        ),
      },
      strategyName: "Live risk exit",
      reason: signal.message,
    });

    if (liveSell.ok) {
      already.add(sym);
      delete peaks[sym];
      peaksDirty = true;
      exits.push({
        ...signal,
        qty: liveSell.qty ?? priced.qty,
        price: priced.ltp,
        orderId: liveSell.orderId,
      });
    } else {
      skips.push({
        symbol: sym,
        message:
          liveSell.message ||
          `Live risk sell failed (${holdingPnlPercent(priced.avgPrice, priced.ltp).toFixed(2)}%)`,
      });
    }
  }

  if (peaksDirty) {
    await saveAlgoPeaks(db, userId, peaks);
  }

  return { exits, skips, peaksUpdated: peaksDirty ? 1 : 0 };
}
